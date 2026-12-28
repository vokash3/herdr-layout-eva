import { afterEach, describe, it, expect, vi } from "vitest";
import {
  releaseVersion,
  isNewer,
  due,
  DAY,
  updateNotice,
  startUpdates,
  updateLabel,
  versionLabel,
} from "../mods/eva-custom-chrome/update.js";
import { VERSION } from "../mods/eva-custom-chrome/version.js";

const herdr = vi.hoisted(() => ({
  exec: vi.fn(async () => ({ code: 0 })),
  notify: vi.fn(),
  window: () => ({ platform: "linux" }),
  nextCommand: vi.fn(),
}));
vi.mock("herdr", () => herdr);

describe("Eva Custom release source", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("ignores the original repository's cache and checks the custom release once per day", async () => {
    const data = new Map([
      ["eva-custom.update.checkedAt", JSON.stringify(Date.now())],
      ["eva-custom.update.latest", JSON.stringify("90.0.0")],
      ["eva-custom.update.notified", JSON.stringify("99.0.0")],
    ]);
    vi.stubGlobal("localStorage", {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
    });
    const fetchRelease = vi.fn(async () => ({ ok: true, json: async () => ({ tag_name: "v99.0.0" }) }));
    vi.stubGlobal("fetch", fetchRelease);
    expect(updateLabel()).toEqual({ text: `v${VERSION}`, newer: false });
    const jobs = [];
    startUpdates({ spawn: job => jobs.push(job) });
    let hours = 0;
    await expect(jobs[0]({
      async sleep(ms) {
        if (ms === 3600000 && ++hours === 2) throw new Error("stop");
      },
    })).rejects.toThrow("stop");
    expect(fetchRelease).toHaveBeenCalledTimes(1);
    expect(fetchRelease.mock.calls[0][0]).toBe("https://api.github.com/repos/vokash3/herdr-layout-eva/releases/latest");
    expect(herdr.notify).toHaveBeenCalledExactlyOnceWith(updateNotice("99.0.0"));
    expect(updateLabel()).toEqual({ text: `v${VERSION} → v99.0.0`, newer: true });
    expect(updateLabel(false)).toEqual({ text: `v${VERSION}`, newer: false });
  });

  it("opens the custom release page from the shared notification and version command", async () => {
    const jobs = [];
    startUpdates({ spawn: job => jobs.push(job) });
    herdr.nextCommand.mockResolvedValueOnce("releases").mockImplementationOnce(() => { throw new Error("stop"); });
    await expect(jobs[1]()).rejects.toThrow("stop");
    expect(herdr.exec).toHaveBeenCalledExactlyOnceWith("xdg-open", ["https://github.com/vokash3/herdr-layout-eva/releases/latest"]);
  });
});

describe("releaseVersion", () => {
  it("從 GitHub /releases/latest 的 tag_name 去掉 v", () => {
    const release = {
      tag_name: "v0.7.0",
      name: "v0.7.0",
      html_url: "https://github.com/x/y/releases/tag/v0.7.0",
      draft: false,
      prerelease: false,
    };
    expect(releaseVersion(release)).toBe("0.7.0");
  });

  it("沒有 tag 或格式不對就回 null（rate limit 的錯誤回應也是）", () => {
    expect(releaseVersion({ message: "API rate limit exceeded" })).toBeNull();
    expect(releaseVersion({ tag_name: "nightly" })).toBeNull();
    expect(releaseVersion(null)).toBeNull();
  });
});

describe("isNewer", () => {
  it("逐段用數字比", () => {
    expect(isNewer("0.10.0", "0.9.0")).toBe(true);
    expect(isNewer("1.0.0", "0.9.9")).toBe(true);
    expect(isNewer("0.6.0", "0.6.0")).toBe(false);
    expect(isNewer("0.5.9", "0.6.0")).toBe(false);
  });

  it("任一邊不知道就不算新", () => {
    expect(isNewer(null, "0.6.0")).toBe(false);
    expect(isNewer("0.7.0", undefined)).toBe(false);
  });
});

describe("due", () => {
  it("從沒檢查過就該檢查", () => {
    expect(due(null, 1000)).toBe(true);
    expect(due("garbage", 1000)).toBe(true);
  });

  it("一天內不重複檢查", () => {
    expect(due(0, DAY - 1)).toBe(false);
    expect(due(0, DAY)).toBe(true);
  });
});

describe("updateNotice", () => {
  it("通報新版本，點了開 releases 頁", () => {
    const n = updateNotice("0.11.0");
    expect(n.title).toBe("EVA CUSTOM v0.11.0 OUT");
    expect(n.level).toBe("info");
    expect(n.action).toEqual({ name: "eva-custom-chrome.releases" });
  });

  it("一直留著，直到使用者關掉（timeout 要是有限的數字，Herdr 會把它轉成 u64 毫秒）", () => {
    const { timeout } = updateNotice("0.11.0");
    expect(Number.isFinite(timeout)).toBe(true);
    expect(timeout).toBeGreaterThanOrEqual(30 * DAY);
  });
});

describe("versionLabel", () => {
  it("平常只顯示目前版本", () => {
    expect(versionLabel("0.11.0", null)).toEqual({
      text: "v0.11.0",
      newer: false,
    });
    expect(versionLabel("0.11.0", "0.11.0")).toEqual({
      text: "v0.11.0",
      newer: false,
    });
  });

  it("GitHub 上有比較新的版本時顯示箭頭和新版", () => {
    expect(versionLabel("0.11.0", "0.12.0")).toEqual({
      text: "v0.11.0 → v0.12.0",
      newer: true,
    });
  });

  it("本機比 GitHub 新（還沒發 release）時不算", () => {
    expect(versionLabel("0.12.0", "0.11.0").newer).toBe(false);
  });
});

describe("VERSION", () => {
  it("是 x.y.z 格式，不帶 v", () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe("VERSION vs git tags", () => {
  it("不比最新的 release tag 舊（忘了 bump 會讓每個人永遠收到更新通知）", async () => {
    const { execSync } = await import("node:child_process");
    const tag = execSync("git tag -l 'v*' --sort=-v:refname", { encoding: "utf8" }).split("\n")[0];
    if (!tag) return;
    expect(isNewer(tag.replace(/^v/, ""), VERSION)).toBe(false);
  });
});
