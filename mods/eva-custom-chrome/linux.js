// Pure parsers for host.sh. A missing measurement stays unknown, including
// the first sample of a cumulative counter.
const sum = values => values.reduce((total, x) => total + x, 0);
const valid = n => Number.isFinite(n) && n >= 0;
const percent = n => Math.max(0, Math.min(100, n));
const positive = value => Number(value) > 0 && Number.isFinite(Number(value)) ? Number(value) : null;

function cpuTimes(fields) {
  // guest and guest_nice are already included in user and nice.
  const ticks = fields.slice(0, 8).map(Number);
  if (ticks.length < 4 || !ticks.every(valid)) return null;
  return { total: sum(ticks), idle: ticks[3] + (ticks[4] ?? 0) };
}

function cpuPercent(times, prev) {
  if (!times || !prev) return null;
  const total = times.total - prev.total;
  const idle = times.idle - prev.idle;
  return total > 0 && idle >= 0 && idle <= total ? 100 * (total - idle) / total : null;
}

function availableMemory(mem) {
  if (valid(mem.MemAvailable)) return mem.MemAvailable;
  if (!valid(mem.MemFree)) return null;
  return mem.MemFree + (mem.Buffers ?? 0) + (mem.Cached ?? 0)
    + (mem.SReclaimable ?? 0) - (mem.Shmem ?? 0);
}

function network(routes, devices) {
  // Prefer an up, non-reject IPv4 default route, then IPv6. A machine
  // with only a local network can still have one unambiguous interface.
  const route = routes.filter(r => devices.has(r.nic) && (r.flags & 1) && !(r.flags & 0x200))
    .sort((a, b) => a.family - b.family || a.metric - b.metric)[0];
  return route ? devices.get(route.nic) : devices.size === 1 ? devices.values().next().value : null;
}

// Sysfs reports µWh, µW, µAh, µA and µV. Convert charge-based batteries to
// energy before combining packs of different voltages.
function pack(s) {
  const voltage = positive(s.voltage_now) / 1e6;
  const current = positive(s.current_now) ?? positive(s.current_avg);
  const power = positive(s.power_now) ?? positive(s.power_avg) ?? (voltage && current ? current * voltage : null);
  const charge = valid(+s.charge_now) ? +s.charge_now : null;
  const energy = valid(+s.energy_now) ? +s.energy_now : voltage && charge != null ? charge * voltage : null;
  const full = positive(s.energy_full) ?? positive(voltage * s.charge_full);
  const ratio = full && energy != null ? energy / full
    : positive(s.charge_full) && charge != null ? charge / s.charge_full : null;
  const capacity = valid(+s.capacity) && +s.capacity <= 100 ? +s.capacity : ratio == null ? null : percent(ratio * 100);
  const seconds = positive(s.time_to_empty_now) ?? positive(s.time_to_empty_avg);
  const hours = seconds ? seconds / 3600 : power && energy != null ? energy / power
    : current && charge != null ? charge / current : null;
  return { status: s.status, capacity, full, energy, power, hours };
}

export function linuxPower(supplies) {
  const system = supplies.filter(s => s.scope !== "Device" && s.present !== "0");
  const packs = system.filter(s => s.type === "Battery").map(pack);
  const ac = system.filter(s => s.type !== "Battery" && s.online != null);
  const draining = packs.filter(p => p.status === "Discharging");
  const charging = packs.filter(p => p.status === "Charging");
  const external = !packs.length || !!charging.length || ac.some(s => s.online === "1")
    || (!draining.length && !ac.length && packs.some(p => p.status === "Full" || p.status === "Not charging"));
  const known = packs.filter(p => p.capacity != null);
  const weighted = known.every(p => p.full);
  const weight = p => weighted ? p.full : 1;
  const capacity = known.length ? Math.round(sum(known.map(p => p.capacity * weight(p))) / sum(known.map(weight))) : null;
  let remaining = null;
  if (!external && draining.length) {
    if (packs.length === 1 && draining[0].hours != null) remaining = draining[0].hours * 60;
    else if (packs.every(p => p.energy != null) && draining.every(p => p.power))
      remaining = 60 * sum(packs.map(p => p.energy)) / sum(draining.map(p => p.power));
  }
  const charge = charging.length && charging.every(p => p.power) ? sum(charging.map(p => p.power)) / 1e6 : null;
  const unknown = packs.length && !ac.length && !external && !draining.length;
  return { battery: unknown ? null : { external, percent: capacity, remaining }, charge };
}

function temperature(sensors, throttle, previous) {
  // Tctl can include a control offset. Prefer an actual die or package
  // reading. Ignore invalid, disconnected and unrelated (GPU/NVMe) sensors.
  const best = sensors.filter(s => s.temp > 0 && s.temp <= 150000)
    .sort((a, b) => b.priority - a.priority || b.temp - a.temp)[0];
  const counters = Object.keys(throttle);
  const comparable = counters.filter(k => previous?.[k] != null);
  if (!best && !comparable.length) return null;
  return {
    celsius: best ? Math.round(best.temp / 1000) : null,
    hot: !!best && best.crit > 0 && best.temp >= best.crit,
    throttled: comparable.some(k => throttle[k] > previous[k]),
  };
}

export function linuxSample(stdout, prev, now) {
  const mem = {}, devices = new Map(), routes = [], sensors = [], throttle = {}, supplies = [];
  let times = null, load = null, disk = null, power = false;
  for (const line of stdout.trim().split("\n")) {
    const [key, ...fields] = line.trim().split(/\s+/);
    const [a, b, c] = fields;
    switch (key) {
      case "cpu": times = cpuTimes(fields); break;
      case "net":
        if (a !== "lo" && valid(+b) && valid(+c)) devices.set(a, { nic: a, rx: +b, tx: +c, at: now });
        break;
      case "route4": case "route6":
        routes.push({ nic: a, family: +key.at(-1), metric: parseInt(b, key === "route4" ? 10 : 16), flags: parseInt(c, 16) });
        break;
      case "temp": sensors.push({ temp: +a, priority: 1 }); break;
      case "sensor":
        sensors.push({ temp: +a, crit: +b, priority: c === "Package" || c === "Tdie" ? 3 : c === "Tctl" ? 2 : 0 });
        break;
      case "throttle": if (valid(+b)) throttle[a] = +b; break;
      case "power": power = true; break;
      case "supply": supplies.push({}); break;
      case "attr": if (supplies.length) supplies.at(-1)[a] = fields.slice(1).join(" "); break;
      case "load": if (valid(+a)) load = +a; break;
      case "disk": if (valid(+a)) disk = percent(+a); break;
      default: if (key.endsWith(":") && valid(+a)) mem[key.slice(0, -1)] = +a;
    }
  }
  const swap = mem.SwapTotal > 0 && valid(mem.SwapFree) ? percent(100 * (1 - mem.SwapFree / mem.SwapTotal)) : null;
  return {
    times, cpu: cpuPercent(times, prev?.times), memTotal: mem.MemTotal, memAvail: availableMemory(mem),
    net: network(routes, devices), throttle, thermal: temperature(sensors, throttle, prev?.throttle),
    ...(power ? linuxPower(supplies) : { battery: null, charge: null }),
    load, disk, swap, swapOff: mem.SwapTotal === 0,
  };
}
