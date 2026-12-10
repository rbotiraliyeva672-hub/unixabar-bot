import { test } from "node:test";
import assert from "node:assert/strict";
import { colorize, STYLES } from "../src/colors.js";
import { t } from "../src/i18n.js";
import { makeBot, SUPER, FAC_ADMIN } from "./helpers.js";

function allButtons(calls) {
  const out = [];
  for (const c of calls) {
    const m = c.params?.reply_markup;
    if (!m) continue;
    for (const row of m.inline_keyboard ?? m.keyboard ?? []) for (const b of row) out.push({ method: c.method, b });
  }
  return out;
}

test("colorize: ma'noga qarab rang, mavjud style saqlanadi", () => {
  const m = colorize({
    inline_keyboard: [
      [{ text: "Yuborish", callback_data: "bc_send" }],
      [{ text: "Bekor", callback_data: "bc_cancel" }],
      [{ text: "Orqaga", callback_data: "bc_back_main" }],
      [{ text: "O'chirish", callback_data: "br_5" }],
      [{ text: "A", callback_data: "reg_fac_0" }, { text: "B", callback_data: "reg_fac_1" }],
      [{ text: "X", callback_data: "zzz", style: "danger" }],
    ],
  });
  const s = m.inline_keyboard.flat().map((b) => b.style);
  assert.deepEqual(s, ["success", "danger", "primary", "danger", "primary", "success", "danger"]);
  const kb = colorize({ keyboard: [[{ text: t("ru", "menu.support") }, { text: t("uz", "menu.ask") }]] });
  assert.deepEqual(kb.keyboard[0].map((b) => b.style), ["danger", "success"]);
});

test("botning BARCHA tugmalari rangli (to'liq ssenariylar bo'ylab)", async () => {
  const h = makeBot();
  h.bot.db.addAdmin(FAC_ADMIN, "faculty_admin", "Aniq fanlar fakulteti");
  await h.register(101, 0, 0, 0, "uz");
  await h.register(102, 0, 1, 1, "ru");
  // talaba menyulari
  for (const k of ["archive", "ask", "profile", "help", "support"]) await h.msg(101, t("uz", `menu.${k}`));
  await h.cb(101, "set_lang");
  await h.cb(101, "lang_uz");
  // admin: panel, e'lon, rejalashtirish, tarix, qaytarib olish, adminlar
  await h.msg(SUPER, "/admin");
  for (const p of ["pnl_sched", "pnl_hist", "pnl_stats", "pnl_admins", "pnl_new"]) await h.cb(SUPER, p);
  await h.cb(SUPER, "bc_target_specialty");
  await h.cb(SUPER, "bc_fac_0");
  await h.cb(SUPER, "bc_spec_0");
  await h.cb(SUPER, "bc_course_all");
  await h.cb(SUPER, "bc_topic_muhim");
  await h.msg(SUPER, "E'lon");
  await h.cb(SUPER, "bc_t_silent");
  await h.cb(SUPER, "bc_send");
  await h.runAlarms();
  await h.cb(SUPER, "bh_1");
  await h.cb(SUPER, "br_1");
  await h.msg(SUPER, "/addadmin 102");
  await h.msg(SUPER, "/admins");

  const buttons = allButtons(h.api.calls);
  assert.ok(buttons.length > 60, `tugmalar soni: ${buttons.length}`);
  for (const { method, b } of buttons) {
    assert.ok(STYLES.includes(b.style), `${method}: "${b.text}" rangsiz`);
  }
  const used = new Set(buttons.map((x) => x.b.style));
  assert.deepEqual([...used].sort(), ["danger", "primary", "success"], "uchala rang ishlatiladi");
  // e'lon ostidagi «Tanishdim» ham rangli
  assert.equal(h.api.of("copyMessage")[0].reply_markup.inline_keyboard[0][0].style, "success");
});
