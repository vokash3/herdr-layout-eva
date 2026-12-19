// Herdr's Look card has a flat option list. This dialog edits just its HOST
// switches, using the same per-layout settings and compare-and-write API.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, closeOverlay, layout, layoutOptions, openOverlay, props, readTextFile, window, writeTextFile } from "herdr";
import { C, MONO } from "./eva.js";
import { hostFields } from "./fields.js";

export function openHostSettings() {
  openOverlay({ mod: "eva-custom-chrome", kind: "dialog", width: 376, props: { hostSettings: true } });
}

async function toggle(key, initial) {
  const file = `${appHome()}/settings.json`;
  const raw = await readTextFile(file);
  const settings = JSON.parse(raw ?? "{}");
  const object = v => v && typeof v === "object" && !Array.isArray(v);
  if (!object(settings) || !object(settings.layouts ??= {}) || !object(settings.layouts["eva-custom"] ??= {}))
    throw new Error("Invalid layout settings");
  const custom = settings.layouts["eva-custom"];
  custom[key] = typeof custom[key] === "boolean" ? !custom[key] : !initial;
  await writeTextFile(file, JSON.stringify(settings, null, 2) + "\n", raw);
}

export function hostSettings(view) {
  const definitions = layout()?.options ?? {};
  const values = layoutOptions();
  const keys = ["host_stats", ...hostFields(window()?.platform).map(f => `host_${f}`)];
  const row = key => {
    const option = definitions[key];
    const on = values[key] ?? option.default;
    const master = key === "host_stats";
    const tone = on ? C.green : C.dim;
    return h_flex().id("edit-" + key).h(master ? 42 : 34).px(12).gap(10).items_center().cursor_pointer()
      .bg(master ? C.slab : C.deep).hover(el => el.bg("#271b39"))
      .on_click((_e, cx) => {
        if (view.saving) return;
        view.saving = true;
        cx.spawn(async cx => {
          try {
            await toggle(key, option.default);
            view.saveError = false;
          } catch {
            view.saveError = true;
          } finally {
            view.saving = false;
            cx.notify();
          }
        });
      })
      .child(div().size(6).bg(tone))
      .child(div().flex_1().text_size(13).font_weight(master ? 700 : 500)
        .text_color(master ? C.white : C.text).child(master ? "Show host statistics" : option.label.replace(/^HOST · /, "").replace(/ · Linux$/, "")))
      .child(div().font_family(MONO).text_size(11).text_color(tone).child(on ? "ON" : "OFF"));
  };
  return v_flex().w_full().p(14).gap(2).bg(C.ink).border_1().border_color(C.purple)
    .child(h_flex().items_center().pb(10).px(6)
      .child(div().flex_1().text_size(14).font_weight(700).text_color(C.orange).child("HOST STATISTICS"))
      .child(div().id("close-host-settings").px(6).text_size(18).text_color(C.muted).cursor_pointer()
        .on_click(() => closeOverlay(props().overlay)).child("×")))
    .children(keys.filter(k => definitions[k]?.kind === "switch").map(row))
    .child(div().pt(9).px(6).text_size(11).text_color(view.saveError ? C.red : C.muted)
      .child(view.saveError ? "Could not save settings.json. Check the file and retry."
        : values.command_panel === "hidden" ? "The top panel is hidden. Enable it in Settings → Look."
        : "Changes are also saved in Settings → Look."));
}
