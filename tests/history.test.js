import { describe, it, expect } from "vitest";
import { remember, trace, SPAN } from "../mods/eva-custom-agents/history.js";

const MIN = 60000;

describe("remember", () => {
  it("只記下變化點，同一個值不重複存", () => {
    let h = remember([], 80, 0);
    h = remember(h, 80, MIN);
    h = remember(h, 72.5, 2 * MIN);
    expect(h).toEqual([[0, 80], [2 * MIN, 72.5]]);
  });

  it("丟掉視窗外的舊點，但留下最後一個舊點當左邊起點", () => {
    const h = [[0, 90], [10 * MIN, 80], [20 * MIN, 70]];
    const next = remember(h, 60, 45 * MIN, 30 * MIN);
    expect(next).toEqual([[10 * MIN, 80], [20 * MIN, 70], [45 * MIN, 60]]);
  });

  it("不改動傳進來的陣列", () => {
    const h = [[0, 90]];
    remember(h, 50, MIN);
    expect(h).toEqual([[0, 90]]);
  });

  it("預設視窗是 30 分鐘", () => {
    expect(SPAN).toBe(30 * MIN);
  });
});

describe("trace", () => {
  it("沒有紀錄就沒有線", () => {
    expect(trace([], 0, SPAN, 100, 20)).toEqual([]);
  });

  it("只有一個點時畫一條平線到右邊", () => {
    expect(trace([[0, 50]], 30 * MIN, 30 * MIN, 100, 20)).toEqual([[0, 10], [100, 10]]);
  });

  it("畫成階梯線：值在變化點才跳", () => {
    const h = [[0, 100], [15 * MIN, 50]];
    expect(trace(h, 30 * MIN, 30 * MIN, 100, 20)).toEqual([
      [0, 0],
      [50, 0],
      [50, 10],
      [100, 10],
    ]);
  });

  it("比視窗還舊的點貼齊左邊", () => {
    const h = [[0, 100], [40 * MIN, 0]];
    expect(trace(h, 60 * MIN, 30 * MIN, 90, 10)).toEqual([
      [0, 0],
      [30, 0],
      [30, 10],
      [90, 10],
    ]);
  });
});
