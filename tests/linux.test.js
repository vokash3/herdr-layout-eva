import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { linuxPower } from "../mods/eva-custom-chrome/linux.js";
import { snapshotLinux } from "../mods/eva-custom-chrome/machine.js";
import { thermalLabel } from "../mods/eva-custom-chrome/fields.js";

const sample = (text, prev = null, now = 0) => snapshotLinux(text, prev, now);

describe("Linux host readings", () => {
  it("uses CPU deltas, counts iowait as idle and does not double-count guest time", () => {
    const first = sample("cpu 100 0 50 850 0 0 0 0 40 0");
    expect(first.cpu).toBeNull();
    const next = sample("cpu 115 0 55 910 20 0 0 0 50 0", first);
    expect(next.cpu).toBe(20);
    expect(sample("cpu 100 0 50 850", next).cpu).toBeNull();
    expect(sample("cpu broken 1 1 1", next).cpu).toBeNull();
  });

  it("prefers MemAvailable, handles older kernels and distinguishes swap disabled from unused", () => {
    const old = "MemTotal: 1000\nMemFree: 20\nBuffers: 10\nCached: 50\nSReclaimable: 25\nShmem: 5";
    expect(sample(old).memory.pressure).toBe("warn");
    const a = sample(old + "\nMemAvailable: 600\nSwapTotal: 0\nSwapFree: 0");
    expect(a.memory.used).toBe(40);
    expect(a.swapOff).toBe(true);
    expect(a.swap).toBeNull();
    expect(sample("SwapTotal: 100\nSwapFree: 100")).toMatchObject({ swap: 0, swapOff: false });
    expect(sample("MemTotal: 1000").memory).toBeNull();
  });

  it("uses a live default route with the lowest metric, and restarts the baseline after a network change", () => {
    const routes = "route4 docker0 1 0201\nroute4 wlan0 600 0003\nroute4 eth0 100 0003\n";
    const devices = "net lo 300 500\nnet docker0 100 100\nnet wlan0 7000 11000\n";
    const first = sample(routes + devices + "net eth0 100 200");
    expect(first.net.nic).toBe("eth0");
    expect(first.rate).toBeNull();
    const next = sample(routes + devices + "net eth0 5100 2200", first, 5000);
    expect(next.rate).toEqual({ rx: 1000, tx: 400 });
    const changed = sample("route6 wlan0 000000c8 00000001\n" + devices, next, 10000);
    expect(changed.net.nic).toBe("wlan0");
    expect(changed.rate).toBeNull();
    expect(sample("net wlan0 4 3", changed, 15000).rate).toBeNull();
    expect(sample(devices).net).toBeNull();
  });

  it("prefers die temperature, and flags only new throttling events", () => {
    const readings = "temp 61000\nsensor 90000 95000 Tctl\nsensor 70500 95000 Tdie\nthrottle cpu0.";
    const first = sample(readings + "core 400");
    expect(first.thermal).toEqual({ celsius: 71, hot: false, throttled: false });
    expect(thermalLabel(first.thermal)).toBe("71°C");
    const next = sample(readings + "core 401", first);
    expect(thermalLabel(next.thermal, true)).toBe("LIMIT 71°C");
    expect(sample(readings + "core 401", next).thermal.throttled).toBe(false);
    expect(sample("sensor 99000 99000 Package id 0").thermal.hot).toBe(true);
    expect(thermalLabel(sample("temp -1").thermal)).toBe("--");
    expect(thermalLabel({ throttled: true, limit: 87 })).toBe("THROTTLED 87%");
  });

  it("leaves missing sources unknown and never reuses a disabled reading", () => {
    const old = sample("power\nload 3.14\ndisk 60\ntemp 48000");
    expect(sample("", old)).toMatchObject({
      cpu: null, memory: null, thermal: null, rate: null, battery: null, load: null, disk: null, swap: null, swapOff: false,
    });
  });
});

describe("Linux power supplies", () => {
  const battery = { type: "Battery", status: "Discharging", energy_now: "15000000", energy_full: "60000000", power_now: "10000000" };

  it("reports mains on desktops and excludes peripherals and absent packs", () => {
    expect(linuxPower([{ ...battery, scope: "Device" }, { ...battery, present: "0" }])).toEqual({
      battery: { external: true, percent: null, remaining: null }, charge: null,
    });
    expect(linuxPower([{ type: "Battery", status: "Unknown" }]).battery).toBeNull();
  });

  it("converts energy and power to remaining minutes, preferring a kernel estimate", () => {
    expect(linuxPower([battery])).toMatchObject({ battery: { external: false, percent: 25, remaining: 90 }, charge: null });
    expect(linuxPower([{ ...battery, time_to_empty_now: "900" }]).battery.remaining).toBe(15);
    expect(linuxPower([{ ...battery, status: "Charging" }])).toMatchObject({
      battery: { external: true, remaining: null }, charge: 10,
    });
  });

  it("handles charge-based packs, idle AC power and a zero-percent capacity", () => {
    const pack = { type: "Battery", charge_now: "1000000", charge_full: "2000000", current_now: "500000", voltage_now: "11000000" };
    expect(linuxPower([{ ...pack, status: "Charging" }]).charge).toBe(5.5);
    expect(linuxPower([{ ...pack, status: "Discharging" }]).battery).toEqual({ external: false, percent: 50, remaining: 120 });
    expect(linuxPower([{ ...pack, status: "Not charging", capacity: "0" }, { type: "Mains", online: "1" }]))
      .toEqual({ battery: { external: true, percent: 0, remaining: null }, charge: null });
  });

  it("weights batteries by full energy and adds their power draw", () => {
    const extra = { ...battery, energy_full: "30000000", power_now: "5000000" };
    expect(linuxPower([battery, extra]).battery).toEqual({ external: false, percent: 33, remaining: 120 });
  });
});

describe.runIf(process.platform === "linux")("host.sh", () => {
  const script = fileURLToPath(new URL("../mods/eva-custom-chrome/host.sh", import.meta.url));

  it("reads just the selected procfs and sysfs sources under a path with spaces", () => {
    const root = mkdtempSync(join(tmpdir(), "eva linux "));
    const collect = fields => execFileSync("sh", [script, fields, root], { encoding: "utf8" });
    try {
      const fixture = {
        "proc/stat": "cpu  50 0 10 40\ncpu0 12 0 3 6",
        "proc/meminfo": "MemTotal:  2000 kB\nMemAvailable:  500 kB\nSwapTotal: 200 kB\nSwapFree: 150 kB",
        "proc/loadavg": "1.25 1.50 1.60 1/300 400",
        "proc/net/dev": "    lo: 900 0 0 0 0 0 0 0 900 0\n  wlan0:   1234 1 0 0 0 0 0 0 4567 3\n  eth0: 345 1 0 0 0 0 0 0 123 3",
        "proc/net/route": "wlan0 00000000 12345678 0003 0 0 600 00000000 0 0 0",
        "proc/net/ipv6_route": "00000000000000000000000000000000 00 0 00 0 00000001 0 0 00000001 eth0",
        "sys/class/hwmon/hwmon0/name": "nvme",
        "sys/class/hwmon/hwmon0/temp1_input": "99000",
        "sys/class/thermal/thermal_zone0/type": "cpu-thermal",
        "sys/class/thermal/thermal_zone0/temp": "52000",
        "sys/devices/system/cpu/cpu0/thermal_throttle/core_throttle_count": "17",
        "sys/class/power_supply/BAT0/type": "Battery",
        "sys/class/power_supply/BAT0/status": "Discharging",
        "sys/class/power_supply/BAT0/capacity": "42",
        "sys/class/power_supply/BAT0/time_to_empty_now": "3600",
      };
      for (const [file, contents] of Object.entries(fixture)) {
        const path = join(root, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, contents + "\n");
      }
      const result = sample(collect("cpu memory network thermal power swap load"), null, 1234);
      expect(result).toMatchObject({
        times: { total: 100, idle: 40 }, memory: { used: 75 }, swap: 25, load: 1.25,
        net: { nic: "wlan0", rx: 1234, tx: 4567 }, thermal: { celsius: 52 },
        throttle: { "cpu0.core_throttle_count": 17 },
        battery: { external: false, percent: 42, remaining: 60 }, deadline: 3601234,
      });
      expect(collect("memory")).toBe("MemTotal: 2000\nMemAvailable: 500\n");
      expect(collect("swap")).toBe("SwapTotal: 200\nSwapFree: 150\n");
      expect(collect("")).toBe("");
      expect(sample(collect("disk")).disk).toBeGreaterThanOrEqual(0);
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});
