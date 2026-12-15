import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBot, SUPER } from "./helpers.js";
import { t } from "../src/i18n.js";

async function announce(h, text) {
  await h.msg(SUPER, "/broadcast");
  await h.cb(SUPER, "bc_target_all");
  await h.cb(SUPER, "bc_course_all");
  await h.cb(SUPER, "bc_topic_muhim");
  await h.msg(SUPER, text);
  await h.cb(SUPER, "bc_send");
  await h.runAlarms();
}

test("botdan chiqish: tasdiqlashdan keyin talaba haqidagi hamma ma'lumot o'chadi", async () => {
  const h = makeBot();
  await h.register(101, 0, 0, 0, "ru");
  await h.register(102);
  h.bot.db.setTopicMuted(101, "contests", true);
  await announce(h, "Birinchi e'lon");
  await h.cb(101, "ack_1");
  await h.msg(101, "/ask");
  await h.msg(101, "Savolim bor");

  // Profildagi tugma → tasdiqlash so'raladi
  await h.msg(101, "/me");
  const profileButtons = h.api.to(101).at(-1).reply_markup.inline_keyboard.flat();
  const leaveBtn = profileButtons.find((b) => b.callback_data === "leave_ask");
  assert.ok(leaveBtn, "profilda «Botdan chiqish» tugmasi bor");
  assert.equal(leaveBtn.style, "danger", "qizil tugma");
  await h.cb(101, "leave_ask");
  assert.match(h.api.lastText(101), /Выйти из бота\?/);
  assert.ok(h.bot.db.getUser(101), "tasdiqlashsiz hech narsa o'chmaydi");

  await h.cb(101, "leave_yes");
  const db = h.bot.db;
  assert.equal(db.getUser(101), null);
  assert.equal(db.getLang(101), null);
  assert.deepEqual(db.mutedTopics(101), []);
  assert.equal(db.getState(101).state, null);
  for (const table of ["questions", "acks", "deliveries"]) {
    assert.equal(db.q1(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = 101`).n, 0, table);
  }
  assert.equal(db.q1("SELECT COUNT(*) AS n FROM question_links").n, 0, "savol kartochkasi bog'lanishi ham o'chdi");
  assert.ok(db.getUser(102), "boshqa talaba tegilmagan");

  const bye = h.api.to(101).at(-1);
  assert.match(bye.text, /Вы вышли из бота/);
  assert.deepEqual(bye.reply_markup, { remove_keyboard: true }, "pastki menyu olib tashlandi");
  assert.ok(h.api.of("deleteMyCommands").some((p) => p.scope.chat_id === 101), "buyruqlar menyusi tozalandi");

  // Endi e'lonlar kelmaydi
  h.api.reset();
  await announce(h, "Ikkinchi e'lon");
  assert.equal(h.api.to(101, "copyMessage").length, 0);
  assert.equal(h.api.to(102, "copyMessage").length, 1);

  // Qaytsa — yangi foydalanuvchi sifatida: til so'raladi, keyin so'nggi e'lonlar keladi
  h.api.reset();
  await h.msg(101, "/start");
  assert.equal(db.getState(101).state, "lang_pick");
  await h.cb(101, "lang_uz");
  await h.cb(101, "reg_fac_0");
  await h.cb(101, "reg_spec_0");
  await h.cb(101, "reg_course_0");
  await h.cb(101, "tp_done");
  assert.ok(h.api.to(101).some((m) => m.text.includes("ro‘yxatdan o‘tgunga qadar")), "yangi talaba sifatida kutib olindi");
});

test("«Yo'q, qolaman» — hech narsa o'chmaydi", async () => {
  const h = makeBot();
  await h.register(101);
  await h.msg(101, "/leave");
  assert.match(h.api.lastText(101), /Botdan chiqmoqchimisiz\?/);
  await h.cb(101, "leave_no");
  assert.ok(h.bot.db.getUser(101));
  assert.equal(h.api.lastText(101).split("\n")[0], t("uz", "leave.cancelled"));
});

test("admin chiqsa — talaba ma'lumotlari o'chadi, admin roli qoladi", async () => {
  const h = makeBot();
  await h.register(SUPER);
  await h.msg(SUPER, "/leave");
  await h.cb(SUPER, "leave_yes");
  assert.equal(h.bot.db.getUser(SUPER), null);
  assert.equal(h.bot.db.getAdmin(SUPER).role, "super_admin");
  assert.match(h.api.lastText(SUPER), /Admin huquqingiz saqlanib qoldi/);
});

test("ro'yxatdan o'tmagan foydalanuvchi /leave bossa — ro'yxatdan o'tmagan deyiladi", async () => {
  const h = makeBot();
  await h.msg(999, "/leave");
  assert.match(h.api.lastText(999), /ro'yxatdan o'tmagansiz/);
});
