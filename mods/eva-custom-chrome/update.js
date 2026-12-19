// Once a day, asks GitHub for this layout's latest release and posts one 通報 toast
// per newer version. It stays up until closed; click opens the releases page. Silent offline, rate-limited or
// on bad JSON. Off with `"updates": false` in the command deck block's props.
import { exec, notify, nextCommand, window } from "herdr";
import { VERSION } from "./version.js";

const REPO = "Dylan0203/herdr-layout-eva";
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES = `https://github.com/${REPO}/releases`;
async function openUrl(url) {
  const platform = window()?.platform;
  if (platform === "windows") return exec("cmd", ["/c", "start", "", url]);
  if (platform === "linux") return exec("xdg-open", [url]).catch(() => exec("gio", ["open", url]));
  return exec("open", [url]);
}
export const DAY = 24 * 3600000;
const HOUR = 3600000;
const SETTLE = 60000;

// Herdr closes every toast after its timeout (5 s for info) and reads the number as
// u64 milliseconds, so "until closed" is a long finite timeout, not Infinity.
const STAY = 30 * DAY;

export const updateNotice = (latest) => ({
  title: `EVA LAYOUT v${latest} OUT`,
  body: "Ask your agent to update it.",
  level: "info",
  timeout: STAY,
  action: { name: "eva-custom-chrome.releases" },
});

// The command deck's strip: the installed version, plus the newer one once a check found it.
export function versionLabel(current, latest) {
  const newer = isNewer(latest, current);
  return {
    text: newer ? `v${current} → v${latest}` : `v${current}`,
    newer,
  };
}

export const releaseVersion = (release) =>
  /^v?(\d+\.\d+\.\d+)$/.exec(release?.tag_name ?? "")?.[1] ?? null;

// Numeric per segment; an unknown side is never newer.
export function isNewer(latest, current) {
  if (!latest || !current) return false;
  const a = latest.split(".").map(Number);
  const b = current.split(".").map(Number);
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

export const due = (checkedAt, now) =>
  typeof checkedAt !== "number" || now - checkedAt >= DAY;

const load = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));

// Read on every render: the last checked release survives restarts in localStorage.
export const updateLabel = () =>
  versionLabel(VERSION, load("eva-custom.update.latest"));

async function check() {
  if (!due(load("eva-custom.update.checkedAt"), Date.now())) return;
  save("eva-custom.update.checkedAt", Date.now());
  const res = await fetch(LATEST, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "herdr-layout-eva" },
  });
  if (!res.ok) return;
  const latest = releaseVersion(await res.json());
  if (latest) save("eva-custom.update.latest", latest);
  if (!isNewer(latest, VERSION) || load("eva-custom.update.notified") === latest) return;
  save("eva-custom.update.notified", latest);
  notify(updateNotice(latest));
}

export function startUpdates(cx) {
  cx.spawn(async (cx) => {
    await cx.sleep(SETTLE); // nothing pops up while the window opens
    for (;;) {
      await check().catch(() => {});
      await cx.sleep(HOUR);
    }
  });
  cx.spawn(async () => {
    for (;;) {
      if ((await nextCommand()) === "releases")
        await openUrl(RELEASES).catch(() => {});
    }
  });
}
