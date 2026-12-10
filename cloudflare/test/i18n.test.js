import { test } from "node:test";
import assert from "node:assert/strict";
import { DICT, LANGS, t, commandsFor, MENU_ACTIONS } from "../src/i18n.js";
import { makeBot, SUPER } from "./helpers.js";

const placeholders = (s) => (typeof s === "string" ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort() : []);

test("lug'at: har bir kalit 3 tilda bor va o'rinbosarlar bir xil", () => {
  const keys = Object.keys(DICT.uz);
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(DICT[lang]).sort(), [...keys].sort(), `${lang}: kalitlar to'plami farq qiladi`);
    for (const k of keys) {
      assert.deepEqual(placeholders(DICT[lang][k]), placeholders(DICT.uz[k]), `${lang}.${k}: {o'rinbosarlar}`);
      if (Array.isArray(DICT.uz[k])) assert.equal(DICT[lang][k].length, DICT.uz[k].length, `${lang}.${k}: massiv`);
    }
  }
});

test("menyu tugmalari: har bir tildagi matn to'g'ri amalga olib boradi", () => {
  for (const lang of LANGS) {
    for (const a of ["archive", "ask", "profile", "help", "admin", "support"]) {
      assert.equal(MENU_ACTIONS[t(lang, `menu.${a}`)], a, `${lang}/${a}`);
    }
  }
});

test("bot tavsifi Telegram limitlariga sig'adi (512 / 120)", () => {
  for (const lang of LANGS) {
    assert.ok(t(lang, "bot.description").length <= 512, lang);
    assert.ok(t(lang, "bot.short").length <= 120, lang);
  }
});

test("Telegram buyruqlari tavsifi 3–256 belgi", () => {
  for (const lang of LANGS) {
    for (const c of commandsFor(lang, "super_admin")) {
      assert.ok(c.description.length >= 3 && c.description.length <= 256, `${lang}/${c.command}`);
      assert.match(c.command, /^[a-z]{1,32}$/);
    }
  }
});

test("rus tilida ro'yxatdan o'tish: matnlar, menyu va kurs nomlari ruscha", async () => {
  const h = makeBot();
  await h.msg(201, "/start");
  assert.match(h.api.lastText(201), /Tilni tanlang · Выберите язык · Choose language/);
  await h.cb(201, "lang_ru");
  assert.match(h.api.lastText(201), /Добро пожаловать/);
  await h.cb(201, "reg_fac_0");
  await h.cb(201, "reg_spec_0");
  const courseKb = h.api.of("editMessageText").at(-1).reply_markup.inline_keyboard.flat().map((b) => b.text);
  assert.ok(courseKb.includes("2 курс"));
  await h.cb(201, "reg_course_1");
  await h.cb(201, "tp_done");
  assert.equal(h.bot.db.getUser(201).course, "2-kurs", "bazada kanonik qiymat saqlanadi");
  const menu = h.api.to(201).at(-1).reply_markup.keyboard.flat().map((b) => b.text);
  assert.ok(menu.includes(t("ru", "menu.archive")));

  await h.msg(201, t("ru", "menu.profile"));
  assert.match(h.api.lastText(201), /Ваши данные[\s\S]*2 курс/);
});

test("'Tanishdim' tugmasi har bir talabaga o'z tilida", async () => {
  const h = makeBot();
  await h.register(301, 0, 0, 0, "uz");
  await h.register(302, 0, 0, 0, "ru");
  await h.register(303, 0, 0, 0, "en");
  await h.msg(SUPER, "/broadcast");
  await h.cb(SUPER, "bc_target_all");
  await h.cb(SUPER, "bc_course_all");
  await h.cb(SUPER, "bc_topic_muhim");
  await h.msg(SUPER, "Hello");
  await h.cb(SUPER, "bc_send");
  await h.runAlarms();
  const label = (uid) => h.api.to(uid, "copyMessage")[0].reply_markup.inline_keyboard[0][0].text;
  assert.equal(label(301), "✅ Tanishdim");
  assert.equal(label(302), "✅ Ознакомлен");
  assert.equal(label(303), "✅ Got it");

  await h.cb(303, "ack_1");
  assert.equal(h.api.of("answerCallbackQuery").at(-1).text, "Thanks! ✅ Noted");
});

test("tilni o'zgartirish: /lang va profil tugmasi", async () => {
  const h = makeBot();
  await h.register(401);
  await h.msg(401, "/lang");
  await h.cb(401, "lang_en");
  assert.match(h.api.lastText(401), /Main menu/);
  const cmds = h.api.of("setMyCommands").at(-1);
  assert.equal(cmds.scope.chat_id, 401);
  assert.equal(cmds.commands[0].description, t("en", "cmd.start"));
  await h.msg(401, "/me");
  assert.match(h.api.lastText(401), /Your details/);
  await h.cb(401, "set_lang");
  await h.cb(401, "lang_uz");
  await h.msg(401, "/me");
  assert.match(h.api.lastText(401), /Sizning ma'lumotlaringiz/);
});

test("admin paneli admin tilida", async () => {
  const h = makeBot();
  h.bot.db.setLang(SUPER, "ru");
  await h.msg(SUPER, "/admin");
  assert.match(h.api.lastText(SUPER), /Админ-панель[\s\S]*Активных студентов/);
});

test("texnik yordam: batafsil bo'lim, ikkala administrator va havola tugmalari", async () => {
  const h = makeBot();
  await h.register(501, 0, 0, 0, "ru");
  await h.msg(501, t("ru", "menu.support"));
  const m = h.api.to(501).at(-1);
  assert.match(m.text, /Техподдержка[\s\S]*Частые вопросы[\s\S]*• @btrlvxlll12\n• @whiiyh/);
  const urls = m.reply_markup.inline_keyboard.flat().map((b) => b.url);
  assert.deepEqual(urls, ["https://t.me/btrlvxlll12", "https://t.me/whiiyh"]);
  await h.msg(501, "/support");
  assert.match(h.api.lastText(501), /Администраторы/);
});

test("har bir bot xabari ostida texnik yordam kontaktlari (foydalanuvchi tilida)", async () => {
  const h = makeBot();
  await h.register(601, 0, 0, 0, "en");
  await h.register(602, 0, 0, 0, "uz");
  const texts = h.api.calls
    .filter((c) => ["sendMessage", "editMessageText"].includes(c.method))
    .map((c) => c.params);
  assert.ok(texts.length > 6);
  for (const p of texts) assert.match(p.text, /@btrlvxlll12 · @whiiyh<\/i>$/);
  assert.match(h.api.lastText(601), /🛠 Support: @btrlvxlll12/);
  assert.match(h.api.lastText(602), /🛠 Texnik yordam: @btrlvxlll12/);
});
