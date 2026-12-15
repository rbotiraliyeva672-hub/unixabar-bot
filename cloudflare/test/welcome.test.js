import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBot, SUPER } from "./helpers.js";
import { t } from "../src/i18n.js";
import { FACULTY_NAMES } from "../src/config.js";

async function announce(h, path, topic, text) {
  await h.msg(SUPER, "/broadcast");
  for (const p of path) await h.cb(SUPER, p);
  await h.cb(SUPER, "bc_course_all");
  await h.cb(SUPER, `bc_topic_${topic}`);
  await h.msg(SUPER, text);
  await h.cb(SUPER, "bc_send");
  await h.runAlarms();
}

const welcomeHeader = (h, uid) => h.api.to(uid).filter((m) => m.text.includes("ro‘yxatdan o‘tgunga qadar"));

test("yangi talaba ro'yxatdan o'tgach mos so'nggi e'lonlarni oladi (mavzu va fakultet hisobga olinadi)", async () => {
  const h = makeBot();
  await h.register(101); // kamida bitta qabul qiluvchi bo'lishi uchun
  await announce(h, ["bc_target_all"], "muhim", "Muhim: imtihon jadvali");
  await announce(h, ["bc_target_all"], "contests", "Zakovat o'yini");
  await announce(h, ["bc_target_faculty", "bc_fac_1"], "muhim", "Boshqa fakultet e'loni");
  h.api.reset();

  // Yangi talaba: Aniq fanlar (0-fakultet), ro'yxat paytida «Tanlovlar»ni o'chiradi
  await h.msg(201, "/start");
  await h.cb(201, "lang_uz");
  await h.cb(201, "reg_fac_0");
  await h.cb(201, "reg_spec_0");
  await h.cb(201, "reg_course_0");
  await h.cb(201, "tp_t_contests");
  await h.cb(201, "tp_done");

  assert.equal(welcomeHeader(h, 201).length, 1, "xush kelibsiz sarlavhasi bir marta");
  assert.match(welcomeHeader(h, 201)[0].text, /\(1 ta\)/);
  const copies = h.api.to(201, "copyMessage");
  assert.equal(copies.length, 1, "faqat «muhim» e'lon: tanlovlar o'chirilgan, boshqa fakultetniki mos emas");
  assert.equal(copies[0].from_chat_id, SUPER);
  assert.ok(!copies[0].reply_markup, "arxivdan — «Tanishdim» tugmasisiz, statistika buzilmaydi");
  // Asosiy menyu e'lonlardan oldin keladi
  const order = h.api.calls.filter((c) => c.params?.chat_id === 201).map((c) => c.params.text ?? c.method);
  assert.ok(order.indexOf(t("uz", "main_menu") + "\n\n<i>🛠 Texnik yordam: @btrlvxlll12 · @whiiyh</i>") <
    order.indexOf("copyMessage"), "menyu — avval, e'lonlar — keyin");
});

test("mavjud talaba profilini o'zgartirsa, e'lonlar qayta yuborilmaydi", async () => {
  const h = makeBot();
  await h.register(101);
  await announce(h, ["bc_target_all"], "muhim", "Muhim e'lon");
  h.api.reset();
  await h.msg(101, "/me");
  await h.cb(101, "reg_change");
  await h.cb(101, "reg_fac_1");
  await h.cb(101, "reg_spec_0");
  await h.cb(101, "reg_course_1");
  await h.cb(101, "tp_done");
  assert.equal(h.bot.db.getUser(101).faculty, FACULTY_NAMES[1]);
  assert.equal(welcomeHeader(h, 101).length, 0);
  assert.equal(h.api.to(101, "copyMessage").length, 0);
});

test("e'lonlar bo'lmasa, yangi talabaga ortiqcha xabar yuborilmaydi", async () => {
  const h = makeBot();
  await h.register(301);
  assert.equal(welcomeHeader(h, 301).length, 0);
  assert.ok(!h.api.to(301).some((m) => m.text.includes("e’lonlar yo‘q") || m.text.includes("e'lonlar yo'q")));
});
