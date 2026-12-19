// SYNC RATE history for the 偏差履歴 strip on agent cards.
// A rate only moves when the agent finishes a turn, so keep change points as
// [at, rate] and stretch the last one to "now" when drawing: a handful of points per card.

export const SPAN = 30 * 60000;

/** The history with `rate` recorded at `now`, trimmed to the last `span` ms. */
export function remember(history, rate, now, span = SPAN) {
  const next = history.at(-1)?.[1] === rate ? [...history] : [...history, [now, rate]];
  // Keep the newest point before the window: it is the line's left edge.
  let start = -1;
  for (let i = 0; i < next.length; i++) if (next[i][0] <= now - span) start = i;
  return start > 0 ? next.slice(start) : next;
}

/** A step polyline for the history in a w×h box: x is time, y is 100% at the top. */
export function trace(history, now, span, w, h) {
  if (!history.length) return [];
  const x = (at) => Math.max(0, (at - (now - span)) / span) * w;
  const y = (rate) => h - (rate / 100) * h;
  const points = [[x(history[0][0]), y(history[0][1])]];
  for (let i = 1; i < history.length; i++) {
    points.push([x(history[i][0]), y(history[i - 1][1])], [x(history[i][0]), y(history[i][1])]);
  }
  points.push([w, y(history.at(-1)[1])]);
  return points;
}
