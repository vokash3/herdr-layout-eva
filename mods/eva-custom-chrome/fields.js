// Field order is shared by the collector, both deck sizes and the HOST dialog.
const standard = ["cpu", "memory", "network", "thermal", "power"];
const linux = ["disk", "swap", "load"];

export const hostFields = platform => platform === "linux" ? [...standard, ...linux] : standard;

export function enabledFields(options, platform) {
  if (options.host_stats === false || options.command_panel === "hidden") return [];
  return hostFields(platform).filter(name => options[`host_${name}`] ?? standard.includes(name));
}

// Fill a fixed number of rows evenly. The last row uses the whole width too.
export function arrange(items, rows) {
  const result = [];
  for (let i = 0; i < items.length; rows--) {
    const n = Math.ceil((items.length - i) / rows);
    result.push(items.slice(i, i + n));
    i += n;
  }
  return result;
}

export function thermalLabel(thermal, compact = false) {
  if (!thermal) return "--";
  const temp = thermal.celsius == null ? "" : `${thermal.celsius}°C`;
  if (!thermal.throttled) return temp || "NOMINAL";
  const limit = thermal.limit == null ? temp : `${thermal.limit}%`;
  return [compact ? "LIMIT" : "THROTTLED", limit].filter(Boolean).join(" ");
}
