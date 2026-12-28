import { div, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, spaces, run, layoutOptions, props, window } from "herdr";
import { C, mincho, MONO, line, fill, cut, unzoom } from "./eva.js";
import { machine, formatBytes, countdown, powerSource } from "./machine.js";
import { arrange, enabledFields, thermalLabel } from "./fields.js";
import { updateLabel } from "./update.js";

// Hundredths for the 活動限界 clock: one lap a second, run natively by frames().
const CENTI = Array.from({ length: 50 }, (_, i) => `:${String(98 - i * 2).padStart(2, "0")}`);

// Host readouts. Green while healthy, red past a threshold; "--" until the first poll lands.
function gauge(percent, tone) {
  const lit = percent == null ? 0 : Math.round(percent / 10);
  return h_flex().gap(2).flex_1().min_w(0).children(Array.from({ length: 10 }, (_, i) =>
    div().flex_1().h(9).when(i < lit, el => el.bg(tone)).when(i >= lit, el => el.border(1).border_color(C.dim))));
}

const digits = (text, tone) => div().font_family("Digital-7 Mono").text_size(17).line_height(1).text_color(tone).child(text);
const unit = (text, tone = C.muted) => div().font_family(MONO).text_size(9).text_color(tone).child(text);
const pct = (value) => (value == null ? "--" : String(Math.round(value)).padStart(2, "0"));

// Each field has one representation shared by the full and compact decks.
function readings(m) {
  const meter = (code, kanji, value, alarm = value >= 90) => ({
    code, kanji, value, text: pct(value) + "%", alarm,
  });
  const speed = v => v == null ? "--" : formatBytes(v);
  const { source, low } = powerSource(m);
  const supply = source ? (source === "external" ? "AC" : "BAT") : "--";
  const level = m?.battery?.percent;
  return {
    cpu: meter("CPU", "演算", m?.cpu),
    memory: meter("MEM", "記憶", m?.memory?.used, m?.memory?.pressure !== "normal"),
    network: { code: "NET", kanji: "通信", text: `↓${speed(m?.rate?.rx)} ↑${speed(m?.rate?.tx)}` },
    thermal: { code: "THERM", kanji: "冷却", text: thermalLabel(m?.thermal), short: thermalLabel(m?.thermal, true),
      alarm: m?.thermal?.throttled || m?.thermal?.hot },
    disk: meter("DISK", "", m?.disk),
    swap: m?.swapOff ? { code: "SWAP", text: "OFF" } : meter("SWAP", "", m?.swap),
    load: { code: "LOAD", text: m?.load?.toFixed(2) ?? "--" },
    power: { code: "PWR", text: level == null ? supply : `${supply} ${level}%`, alarm: low },
  };
}

function reading(r, { jp, width, compact = false, dense = false }) {
  const tone = r.text.includes("--") || r.text === "OFF" ? C.dim : r.alarm ? C.red : C.green;
  const showBar = r.value != null && width >= (compact ? 145 : 168);
  const small = compact || dense || width < 165;
  return h_flex().flex_1().min_w(0).items_center().gap(small ? 4 : 7)
    .when(jp && !compact && width >= 216, el => el.child(div().w(28).flex_none()
      .font_family(mincho()).font_weight(700).text_size(dense ? 10 : 12).text_color(C.white).child(r.kanji || "")))
    .child(div().w(compact ? 29 : 32).flex_none().font_family(MONO).text_size(9).text_color(C.muted).child(r.code))
    .when(showBar, el => el.child(gauge(r.value, tone)))
    .when(!showBar && !compact, el => el.child(div().flex_1()))
    .when(!small && r.value != null, el => el.child(digits(pct(r.value), tone)).child(unit("%")))
    .when(small || r.value == null, el => el.child(div().font_family(MONO).text_size(width < 112 ? 8 : small ? 10 : 11)
      .line_height(1).text_color(tone).truncate().child(small && r.short ? r.short : r.text)));
}

function host(m, deckWidth, summary, jp, fields) {
  const wide = deckWidth >= 900 && !(fields.length === 1 && fields[0] === "power");
  const small = deckWidth < 240;
  const heading = text => div().font_family(MONO).text_size(wide ? 11 : 9).text_color(C.orange).child(text);
  const label = kanji => div().w(28).flex_none().font_family(mincho()).font_weight(700).text_size(12).text_color(C.white).child(kanji);
  const hasPower = fields.includes("power");
  const stats = fields.filter(f => f !== "power");
  // Allow for padding, agent counters, the Japanese title, and the power column.
  const available = deckWidth - (deckWidth < 560 ? 0 : deckWidth < 800 ? 316 : 420)
    - (jp && deckWidth >= 1150 ? 279 : 0) - (wide && hasPower ? 206 : 0) - (small ? 12 : 28);
  const columns = stats.length > 4 && available >= 370 ? 2 : 1;
  const rows = arrange(stats, Math.ceil(stats.length / columns));
  const rowHeight = Math.min(wide ? 24 : 20, Math.floor((wide ? 102 : hasPower ? 78 : 110) / Math.max(1, rows.length)));
  const data = readings(m);
  const battery = m?.battery;
  // We light the active 外部 / 内部 plate in orange and switch to red below 20% on battery.
  const { source, low } = powerSource(m);
  const plate = (kanji, english, on) => {
    const tone = !on ? C.dim : low ? C.red : C.orange;
    return h_flex().w(36).h(15).flex_none().border(1).border_color(on ? tone : C.dim + "88")
      .child(div().flex_1().flex().items_center().justify_center().font_family(jp ? mincho() : MONO).font_weight(700).text_size(10).line_height(1).text_color(tone).child(jp ? kanji : english))
      .when(on && kanji === "内部", el => el.child(div().relative().w(7).h(13).flex_none().child(fill(cut(7, 13), Background.pattern_slash(tone, 2, 5)))));
  };
  const tone = low ? C.red : C.green;
  const clock = m?.deadline == null
    ? div().font_family(jp ? mincho() : MONO).text_size(12).text_color(C.muted).child(jp ? "計測中" : "ESTIMATING")
    : h_flex().items_end().gap(1)
      .child(div().font_family("Digital-7 Mono").text_size(wide ? 34 : 23).line_height(1).text_color(tone).child(countdown(m.deadline, Date.now())))
      // Seconds from render, hundredths native.
      .child(div().id("countdown-centi").font_family("Digital-7 Mono").text_size(13).line_height(1).text_color(tone).frames(CENTI, 20));
  const title = (kanji, ...rest) => h_flex().gap(6).items_center()
    .when(jp, el => el.child(div().font_family(mincho()).font_weight(700).text_size(10).text_color(source === "internal" ? tone : C.white).child(kanji)))
    .children(rest);
  const supply = source === "internal"
    ? [title("活動限界", unit(`BATT ${battery.percent ?? "--"}%`, tone)), clock]
    : [
      m?.charge == null ? title("主電源", unit(source ? "MAIN SUPPLY" : "--")) : title("主電源", unit("CHARGING"), digits(String(Math.round(m.charge)), C.green), unit("W")),
      ...(battery?.percent == null ? [] : [h_flex().gap(6).items_center().child(gauge(battery.percent, C.green)).child(digits(pct(battery.percent), C.green)).child(unit("%"))]),
    ];
  const plates = (wide ? h_flex() : v_flex()).flex_none().gap(3)
    .child(plate("外部", "AC", source === "external")).child(plate("内部", "BAT", source === "internal"));
  const power = wide
    ? v_flex().w(188).flex_none().justify_between().border_l(1).border_color(C.dim).pl(18)
      .child(heading(jp ? "電源 / POWER" : "POWER")).child(plates).children(supply)
    : h_flex().h(33).gap(8).items_center()
      .when(!small && jp, el => el.child(label("電源")))
      .when(!small, el => el.child(plates))
      .child(v_flex().flex_1().min_w(0).gap(1).justify_center().children(supply));
  const body = v_flex().flex_1().min_w(0).justify_center()
    .child(h_flex().items_center().justify_between()
      .child(heading(small || !jp ? "HOST" : "機体状態 / HOST"))
      .when(!!summary, el => el.child(summary)))
    .children(rows.map(row => h_flex().h(rowHeight).gap(16).items_center()
      .children(row.map(f => reading(data[f], { jp, width: available / row.length, dense: rowHeight < 18 })))))
    .when(hasPower && !wide, el => el.child(power));
  return h_flex().flex_1().min_w(0).h_full().items_center().gap(18).px(small ? 6 : 14)
    .when(wide, el => el.items_stretch().py(8))
    .bg("#0f0a18").border_x(1).border_color(C.dim)
    .child(body)
    .when(wide && hasPower, el => el.child(power));
}

function triad(working, blocked, standby, compact) {
  const width = compact ? 248 : 316;
  const cellWidth = compact ? 110 : 132;
  const cellHeight = compact ? 46 : 52;
  const bottom = cellHeight + 8;
  const right = width - cellWidth;
  const center = (width - cellWidth) / 2;
  const cell = (name, count, x, y, tone) => div().absolute().left(x).top(y).w(cellWidth).h(cellHeight)
    .border(1.5).border_color(tone).bg("#0f0a18").px(9)
    .child(h_flex().h_full().gap(9).items_center()
      .child(div().font_family("Digital-7 Mono").text_size(compact ? 36 : 50).line_height(1).text_color(tone).child(String(count).padStart(2, "0")))
      .child(div().text_size(compact ? 9 : 11).font_weight(700).text_color(tone).child(name)));
  return div().relative().w(width).h(bottom + cellHeight).flex_none()
    .child(line([[cellWidth / 2, cellHeight / 2], [right + cellWidth / 2, cellHeight / 2], [width / 2, bottom + cellHeight / 2], [cellWidth / 2, cellHeight / 2]], C.green, 5))
    .child(cell("ACTIVE", working, 0, 0, C.green))
    .child(cell("HOLD", blocked, right, 0, blocked ? C.red : C.dim))
    .child(cell(compact ? "IDLE" : "STANDBY", standby, center, bottom, C.orange));
}

function compactDeck(width, fields, jp, counts) {
  const showHost = fields.length > 0;
  const stacked = width < (fields.length > 6 ? 800 : 660);
  const tiny = width < 340;
  const data = readings(machine());
  const title = width >= 940 || (stacked && width >= 550);
  const space = width - (tiny ? 12 : 32) - (stacked ? 0 : 242) - (title ? (jp ? 105 : 50) : 0);
  const rows = arrange(fields, space < 420 && fields.length > 4 ? 3 : 2);
  const stats = h_flex().flex_1().min_w(0).items_center().gap(12)
    .when(title, el => el.child(unit(jp ? "機体状態 / HOST" : "HOST", C.orange)))
    .child(v_flex().flex_1().min_w(0).gap(stacked ? 2 : 6)
      .children(rows.map(row => h_flex().items_center().gap(tiny ? 4 : 12)
        .children(row.map(f => reading(data[f], { compact: true, width: space / row.length }))))));
  const small = stacked && showHost;
  const counters = h_flex().items_center().justify_center().gap(tiny ? 6 : 14)
    .children(counts.map(([name, count, tone]) => h_flex().items_center().gap(4)
      .child(unit(name, tone))
      .child(div().font_family("Digital-7 Mono").text_size(small ? 16 : 27).line_height(1).text_color(tone).child(String(count)))));
  return (stacked ? v_flex() : h_flex()).flex_1().min_h(0).px(tiny ? 6 : 16).py(5)
    .gap(stacked ? 2 : 32).justify_center().when(showHost, el => el.child(stats)).child(counters);
}

export function commandDeck(view) {
  const list = agents();
  const working = list.filter(a => a.status === "working").length;
  const blocked = list.filter(a => a.status === "blocked").length;
  const standby = list.filter(a => a.status !== "working" && a.status !== "blocked").length;
  const spaceName = spaces().find(s => s.active)?.name?.toUpperCase() ?? "NO ACTIVE SPACE";
  const version = updateLabel(props()?.updates !== false);
  const options = layoutOptions();
  const jp = options.japanese_labels !== false;
  const fields = enabledFields(options, window()?.platform);
  const showHost = fields.length > 0;
  const slim = options.command_panel === "compact";
  const compact = view.deckWidth < 800;
  const narrow = view.deckWidth < 560;
  const shortStatus = view.deckWidth < 300;
  const operation = blocked ? "人間の判断が必要 / ACTION REQUIRED" : "自律運転 / AUTONOMOUS OPERATION";
  const counts = [["ACTIVE", working, C.green], ["HOLD", blocked, blocked ? C.red : C.dim], ["IDLE", standby, C.orange]];
  const summary = narrow && h_flex().gap(shortStatus ? 4 : 8)
    .children(counts.map(([name, count, tone]) => unit(`${name} ${count}`, tone)));
  return v_flex().id("command-deck").size_full().bg("#0f0a189e").overflow_hidden().border_b(2).border_color(C.purple)
    .on_size_change((size, cx) => {
      const width = unzoom(size.width);
      if (Math.abs(width - view.deckWidth) < 1) return;
      view.deckWidth = width;
      cx.notify();
    })
    // The strip is a warning light: a red rule while agents run on their own, solid red when one needs you.
    .child(h_flex().h(18).flex_none().bg(blocked ? C.red : C.deep).border_b(1).border_color(C.red).px(12).items_center().gap(12).text_size(10).font_weight(700).text_color(blocked ? C.ink : C.red)
      .when(view.deckWidth >= 460, el => el.child(div().child("HERDR / COMMAND INTERFACE")))
      .child(div().flex_1().truncate().child(shortStatus || !jp ? spaceName : `作戦区域  ${spaceName}`))
      // Then the layout version, one space after, in the strip's color; orange and a link to the releases once a newer one is out.
      .child(h_flex().flex_none().gap(3)
        .child(div().child(shortStatus || !jp ? (blocked ? "ACTION REQUIRED" : "AUTONOMOUS") : operation))
        .child(div().id("deck-version").flex_none().when(version.newer && !blocked, el => el.text_color(C.orange).cursor_pointer().on_click(() => run("eva-custom-chrome.releases", {})))
          .child(version.text))))
    .child(slim ? compactDeck(view.deckWidth, fields, jp, counts) : h_flex().flex_1().min_h(0).px(narrow ? 0 : 16).gap(compact ? 12 : 24).items_center().justify_center()
      .when(jp && view.deckWidth >= 1150, el => el.child(v_flex().w(255).h_full().flex_none().items_center().justify_center().gap(0)
        .child(div().font_family(MONO).text_size(9).text_color(C.orange).child("汎用作業支援システム / CONTROL 01"))
        .child(div().font_family(mincho()).font_weight(900).text_size(43).line_height(1.2).text_color(C.white).child("中央管制"))
        .child(h_flex().gap(8).items_center()
          .child(div().h(5).w(33).bg(C.green))
          .child(div().text_size(11).font_weight(700).text_color(C.green).child("MULTI-AGENT OPERATIONS")))))
      .when(showHost, el => el.child(host(machine(), view.deckWidth, summary, jp, fields)))
      .when(!showHost && narrow, el => el.child(summary))
      .when(!narrow, el => el.child(v_flex().flex_none().px(compact ? 12 : 24).gap(4)
        .child(div().font_family(MONO).text_size(9).text_color(C.orange).child(`DISTRIBUTED CONTROL · ${String(list.length).padStart(2, "0")} AGENTS`))
        .child(triad(working, blocked, standby, compact)))))
    .child(div().relative().h(5).flex_none().child(fill(cut(view.deckWidth, 5), Background.pattern_slash(C.purple + "88", 6, 14))));
}
