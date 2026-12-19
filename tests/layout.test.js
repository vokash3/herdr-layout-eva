import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { statusLabel } from "../mods/eva-custom-agents/eva.js";
import { arrange, enabledFields, hostFields } from "../mods/eva-custom-chrome/fields.js";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const layout = JSON.parse(read("layouts/eva-custom.json"));
const mods = readdirSync(new URL("../mods/", import.meta.url)).filter((name) => name.startsWith("eva-custom-"));

function flatten(node) {
  return [node, ...(node.children ?? []).flatMap(flatten)];
}

describe("Eva Custom", () => {
  const nodes = flatten(layout);

  it("uses its own theme, assets and mods, including the pane header and overlays", () => {
    const referenced = new Set([layout.toast, "eva-custom-launch"]);
    for (const { content } of nodes) {
      if (content?.mod) referenced.add(content.mod);
      if (content?.pane) referenced.add(content.pane.header.content.mod);
    }
    expect(layout.theme).toBe("eva-custom");
    expect(referenced).toEqual(new Set(mods));
    expect(mods).toHaveLength(11);
    const files = read("SHA256SUMS").trimEnd().split("\n").map(line => line.split("  ")[1]);
    for (const path of [layout.preview, layout.background.image, `themes/${layout.theme}.json`]) {
      expect(files).toContain(path);
    }
    const shared = read("mods/eva-custom-agents/eva.js");
    for (const name of mods) {
      expect(files).toContain(`mods/${name}/main.js`);
      expect(files).toContain(`mods/${name}/mod.json`);
      expect(read(`mods/${name}/eva.js`)).toEqual(shared);
    }
  });

  it("targets existing nodes in Look and skips the upstream release check", () => {
    const ids = nodes.map(node => node.id);
    for (const option of Object.values(layout.options)) {
      for (const patch of Object.values(option.set ?? {})) {
        for (const id of Object.keys(patch)) expect(ids).toContain(id);
      }
    }
    expect(nodes.find(node => node.id === "command").content.props.updates).toBe(false);
  });

  it("switches status labels between Japanese and English", () => {
    const states = ["working", "blocked", "done", "idle", "unknown"];
    expect(states.map(state => statusLabel(state))).toEqual(["稼働", "警告", "完了", "待機", "待機"]);
    expect(states.map(state => statusLabel(state, false))).toEqual(["ACTIVE", "HOLD", "DONE", "IDLE", "IDLE"]);
  });

  it("keeps the HOST dialog and Look switches in sync", () => {
    const keys = Object.keys(layout.options).filter(k => k.startsWith("host_"));
    expect(keys).toEqual(["host_stats", ...hostFields("linux").map(f => "host_" + f)]);
    const defaults = {};
    for (const key of keys) {
      expect(layout.options[key].kind).toBe("switch");
      defaults[key] = layout.options[key].default;
    }
    expect(enabledFields(defaults, "linux")).toEqual(["cpu", "memory", "network", "thermal", "power"]);
    expect(enabledFields({}, "linux")).toEqual(enabledFields(defaults, "linux"));
    const options = { ...defaults, host_disk: true, host_cpu: false, host_power: false };
    expect(enabledFields(options, "linux")).toEqual(["memory", "network", "thermal", "disk"]);
    expect(enabledFields(options, "windows")).toEqual(["memory", "network", "thermal"]);
    expect(enabledFields({ ...options, host_stats: false }, "linux")).toEqual([]);
    expect(enabledFields({ ...options, command_panel: "hidden" }, "linux")).toEqual([]);
  });

  it("keeps the selected fields in order without empty rows in either panel size", () => {
    const fields = hostFields("linux");
    for (let mask = 0; mask < 2 ** fields.length; mask++) {
      const selected = fields.filter((_, i) => mask & (1 << i));
      for (const count of [2, 3, Math.ceil(selected.length / 2)]) {
        const rows = arrange(selected, count);
        expect(rows.flat()).toEqual(selected);
        expect(rows.length).toBe(Math.min(count, selected.length));
        expect(rows.every(row => row.length > 0 && rows[0].length - row.length <= 1)).toBe(true);
      }
    }
  });
});
