import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBot, SqlAdapter, tgError, SUPER, FAC_ADMIN, readXlsxRows } from "./helpers.js";
import { Db } from "../src/db.js";
import { FACULTY_NAMES, FACULTIES } from "../src/config.js";
import { t } from "../src/i18n.js";

const MENU = { archive: t("uz", "menu.archive"), ask: t("uz", "menu.ask"), admin: t("uz", "menu.admin") };

const F0 = FACULTY_NAMES[0];

test("migratsiya: v1 bazasi ma'lumotlarni yo'qotmasdan v2 ga ko'tariladi", () => {
  const sql = new SqlAdapter();
  sql.exec(`CREATE TABLE users (user_id INTEGER PRIMARY KEY, username TEXT, full_name TEXT,
    faculty TEXT, specialty TEXT, is_active INTEGER NOT NULL DEFAULT 1, registered_at TEXT)`);
  sql.exec(`CREATE TABLE fsm (user_id INTEGER PRIMARY KEY, state TEXT, data TEXT)`);
  sql.exec("INSERT INTO users (user_id, faculty, specialty) VALUES (5, 'A', 'B')");
  sql.exec("INSERT INTO fsm (user_id, state, data) VALUES (5, 'bc_confirm', '{}')");
  const db = new Db(sql);
  assert.equal(db.migrate(), 4);
  assert.equal(db.migrate(), 4); // idempotent
  const u = db.getUser(5);
  assert.equal(u.faculty, "A");
  assert.equal(u.course, null);
  assert.equal(db.getState(5).state, null, "eski dialog holatlari tozalanadi");
});

test("ro'yxatdan o'tish: fakultet → yo'nalish → kurs", async () => {
  const h = makeBot();
  await h.register(101, 0, 1, 2);
  const u = h.bot.db.getUser(101);
  assert.equal(u.faculty, F0);
  assert.equal(u.specialty, FACULTIES[F0][1]);
  assert.equal(u.course, "3-kurs");
  const menu = h.api.to(101).at(-1);
  assert.ok(menu.reply_markup.keyboard, "asosiy menyu klaviaturasi yuboriladi");
  assert.equal(h.bot.db.getState(101).state, null);
});

test("eski foydalanuvchi kurssiz bo'lsa /start kursni so'raydi", async () => {
  const h = makeBot();
  h.bot.db.q("INSERT INTO users (user_id, faculty, specialty, is_active) VALUES (101, ?, ?, 1)", F0, FACULTIES[F0][0]);
  await h.msg(101, "/start");
  assert.equal(h.bot.db.getState(101).state, "lang_pick", "avval til so'raladi");
  await h.cb(101, "lang_uz");
  assert.equal(h.bot.db.getState(101).state, "reg_course");
  await h.cb(101, "reg_course_4");
  assert.equal(h.bot.db.getUser(101).course, "Magistratura");
});

async function setupStudents(h) {
  await h.register(101, 0, 0, 0); // F0, 1-kurs
  await h.register(102, 0, 1, 1); // F0, 2-kurs
  await h.register(103, 1, 0, 1); // F1, 2-kurs
  h.api.reset();
}

async function prepareBroadcast(h, admin, path) {
  await h.msg(admin, "/broadcast");
  for (const step of path) await h.cb(admin, step);
  await h.msg(admin, "Ertaga dars yo'q");
}

test("e'lon: barcha talabalar · 2-kurs — faqat mos talabalarga, 'Tanishdim' bilan", async () => {
  const h = makeBot();
  await setupStudents(h);
  await prepareBroadcast(h, SUPER, ["bc_target_all", "bc_course_1", "bc_topic_muhim"]);
  assert.match(h.api.lastText(SUPER), /Qabul qiluvchilar: <b>2<\/b>/);

  await h.cb(SUPER, "bc_send");
  await h.runAlarms();

  const copies = h.api.of("copyMessage");
  assert.deepEqual(copies.map((c) => c.chat_id).sort(), [102, 103]);
  assert.equal(copies[0].reply_markup.inline_keyboard[0][0].callback_data, "ack_1");
  const job = h.bot.db.getJob(1);
  assert.equal(job.status, "done");
  assert.equal(job.success, 2);
  assert.match(h.api.lastText(SUPER), /E'lon #1 yuborildi/);

  await h.cb(102, "ack_1");
  await h.cb(102, "ack_1"); // takror — hisoblanmaydi
  assert.equal(h.bot.db.ackCount(1), 1);
  assert.ok(h.api.of("editMessageReplyMarkup").length >= 1);
});

test("e'lon: ovozsiz rejim va 'Tanishdim'ni o'chirish", async () => {
  const h = makeBot();
  await setupStudents(h);
  await prepareBroadcast(h, SUPER, ["bc_target_all", "bc_course_all", "bc_topic_muhim"]);
  await h.cb(SUPER, "bc_t_silent");
  await h.cb(SUPER, "bc_t_ack");
  await h.cb(SUPER, "bc_send");
  await h.runAlarms();
  const copies = h.api.of("copyMessage");
  assert.equal(copies.length, 3);
  assert.ok(copies.every((c) => c.disable_notification === true && !c.reply_markup));
});

test("xavfsizlik: fakultet admini soxta tugma bilan hammaga yubora olmaydi", async () => {
  const h = makeBot();
  h.bot.db.addAdmin(FAC_ADMIN, "faculty_admin", F0);
  await setupStudents(h);
  await h.msg(FAC_ADMIN, "/broadcast");
  await h.cb(FAC_ADMIN, "bc_target_all");
  assert.equal(h.api.of("answerCallbackQuery").at(-1).text, "Ruxsat yo'q");
  assert.equal(h.bot.db.getState(FAC_ADMIN).state, "bc_type");

  // O'z fakulteti — ishlaydi
  await h.cb(FAC_ADMIN, "bc_own_fac");
  await h.cb(FAC_ADMIN, "bc_course_all");
  await h.cb(FAC_ADMIN, "bc_topic_muhim");
  await h.msg(FAC_ADMIN, "Fakultet yig'ilishi");
  await h.cb(FAC_ADMIN, "bc_send");
  await h.runAlarms();
  assert.deepEqual(h.api.of("copyMessage").map((c) => c.chat_id).sort(), [101, 102]);
});

test("e'lon: bloklagan talaba faol emas deb belgilanadi, 429 da qayta urinadi", async () => {
  const h = makeBot();
  await setupStudents(h);
  let first429 = true;
  h.api.handlers.copyMessage = (p) => {
    if (p.chat_id === 101) return tgError(403, "Forbidden: bot was blocked by the user");
    if (p.chat_id === 102 && first429) {
      first429 = false;
      return tgError(429, "Too Many Requests", 2);
    }
    return undefined;
  };
  await prepareBroadcast(h, SUPER, ["bc_target_all", "bc_course_all", "bc_topic_muhim"]);
  await h.cb(SUPER, "bc_send");
  await h.runAlarms();
  const job = h.bot.db.getJob(1);
  assert.equal(job.status, "done");
  assert.equal(job.success, 2);
  assert.equal(job.blocked, 1);
  assert.equal(h.bot.db.getUser(101).is_active, 0);
  assert.equal(h.api.to(102, "copyMessage").length, 2, "429 dan keyin qayta yuborildi");
});

test("rejalashtirish: vaqti kelganda yuboriladi, bekor qilish mumkin", async () => {
  const h = makeBot();
  await setupStudents(h);
  await prepareBroadcast(h, SUPER, ["bc_target_all", "bc_course_all", "bc_topic_muhim"]);
  await h.cb(SUPER, "bc_schedule");
  await h.msg(SUPER, "kechqurun");
  assert.match(h.api.lastText(SUPER), /Formatni tushunmadim/);
  await h.msg(SUPER, "14:30");
  const job = h.bot.db.getJob(1);
  assert.equal(job.status, "scheduled");

  await h.bot.tick(); // vaqti kelmagan
  assert.equal(h.api.of("copyMessage").length, 0);

  h.clock.now = job.scheduled_at + 1;
  h.alarm.at = h.clock.now;
  await h.runAlarms();
  assert.equal(h.bot.db.getJob(1).status, "done");
  assert.equal(h.api.of("copyMessage").length, 3);

  // ikkinchi reja — bekor qilinadi
  await prepareBroadcast(h, SUPER, ["bc_target_all", "bc_course_all", "bc_topic_muhim"]);
  await h.cb(SUPER, "bc_schedule");
  await h.msg(SUPER, "23:00");
  await h.cb(SUPER, "sc_cancel_2");
  assert.equal(h.bot.db.getJob(2).status, "cancelled");
});

test("qaytarib olish: barcha talabalardan o'chiriladi", async () => {
  const h = makeBot();
  await setupStudents(h);
  await prepareBroadcast(h, SUPER, ["bc_target_all", "bc_course_all", "bc_topic_muhim"]);
  await h.cb(SUPER, "bc_send");
  await h.runAlarms();
  await h.cb(SUPER, "br_1");
  await h.cb(SUPER, "bry_1");
  await h.runAlarms();
  const deletes = h.api.of("deleteMessages");
  assert.equal(deletes.length, 3);
  const job = h.bot.db.getJob(1);
  assert.equal(job.status, "recalled");
  assert.equal(job.recalled_count, 3);
  // Arxivda endi ko'rinmaydi
  h.api.reset();
  await h.msg(101, MENU.archive);
  assert.match(h.api.lastText(101), /e'lonlar yo'q/);
});

test("albom: qismlar yig'iladi va copyMessages bilan yuboriladi", async () => {
  const h = makeBot();
  await setupStudents(h);
  await h.msg(SUPER, "/broadcast");
  await h.cb(SUPER, "bc_target_all");
  await h.cb(SUPER, "bc_course_all");
  await h.cb(SUPER, "bc_topic_muhim");
  await h.msg(SUPER, null, { media_group_id: "g1", photo: [{}] });
  await h.msg(SUPER, null, { media_group_id: "g1", photo: [{}] });
  h.clock.now += 2000;
  await h.runAlarms(3);
  assert.equal(h.bot.db.getState(SUPER).state, "bc_confirm");
  assert.equal(h.bot.db.getState(SUPER).data.src_message_ids.length, 2);
  await h.cb(SUPER, "bc_send");
  await h.runAlarms();
  const copies = h.api.of("copyMessages");
  assert.equal(copies.length, 3);
  assert.equal(copies[0].message_ids.length, 2);
});

test("savol-javob: talaba → fakultet admini → reply → talaba", async () => {
  const h = makeBot();
  h.bot.db.addAdmin(FAC_ADMIN, "faculty_admin", F0);
  await setupStudents(h);
  await h.msg(101, MENU.ask);
  await h.msg(101, "Imtihon qachon?");
  const card = h.api.to(FAC_ADMIN).at(-1);
  assert.match(card.text, /Yangi savol #1/);
  assert.equal(h.api.to(SUPER).length, 0, "fakultet admini bor — super adminga bormaydi");

  const link = h.bot.db.q1("SELECT chat_id, message_id FROM question_links WHERE question_id = 1");
  assert.equal(link.chat_id, FAC_ADMIN);
  await h.msg(FAC_ADMIN, "Dushanba kuni", { reply_to_message: { message_id: link.message_id } });
  assert.match(h.api.to(101).at(-1).text, /Savolingizga javob/);
  assert.equal(h.api.to(101, "copyMessage").length, 1);
  assert.equal(h.bot.db.unansweredCount(), 0);

  // cooldown
  await h.msg(101, "/ask");
  assert.match(h.api.lastText(101), /soniyadan keyin/);
});

test("arxiv: keyin ro'yxatdan o'tgan talaba oldingi e'lonni ko'radi", async () => {
  const h = makeBot();
  await setupStudents(h);
  await prepareBroadcast(h, SUPER, ["bc_target_all", "bc_course_all", "bc_topic_muhim"]);
  await h.cb(SUPER, "bc_send");
  await h.runAlarms();
  await h.register(104, 0, 0, 0);
  h.api.reset();
  await h.msg(104, MENU.archive);
  assert.equal(h.api.to(104, "copyMessage").length, 1);
});

test("dublikat update ikki marta qayta ishlanmaydi", async () => {
  const h = makeBot();
  const update = { update_id: 555, message: { message_id: 1, from: { id: 9, first_name: "A" }, chat: { id: 9, type: "private" }, text: "/start" } };
  await h.bot.handleUpdate(update);
  await h.bot.handleUpdate(update);
  assert.equal(h.api.to(9).length, 1);
});

test("admin panel, statistika, tarix va CSV eksport", async () => {
  const h = makeBot();
  await setupStudents(h);
  await h.msg(SUPER, "/admin");
  assert.match(h.api.lastText(SUPER), /Faol talabalar: <b>3<\/b>/);
  await h.cb(SUPER, "pnl_stats");
  assert.match(h.api.lastText(SUPER), /2-kurs: <b>2<\/b>/);
  await h.cb(SUPER, "pnl_export");
  const doc = h.api.of("sendDocument")[0];
  assert.match(doc.filename, /^unixabar_talabalar_\d{8}\.xlsx$/);
  const rows = readXlsxRows(doc.content);
  assert.equal(rows.length, 4); // sarlavha + 3
  assert.equal(rows[0][8], "Qo'shilgan vaqti (Toshkent)");
  assert.deepEqual(rows.slice(1).map((r) => r[0]), [1, 2, 3], "tartib raqami");
  for (const r of rows.slice(1)) {
    assert.match(r[8], /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/, "qo'shilgan vaqt o'qiladigan formatda");
    assert.match(r[9], /^\d+$/, "Telegram ID matn");
    assert.equal(r[7], "Faol");
  }
  await h.cb(SUPER, "pnl_hist");
  assert.match(h.api.lastText(SUPER), /Hali e'lonlar yo'q/);

  // Talaba admin panelni ocha olmaydi
  await h.cb(101, "pnl_stats");
  assert.equal(h.api.of("answerCallbackQuery").at(-1).text, "Ruxsat yo'q");
});

test("buyruq e'lon sifatida yuborilmaydi va menyu tugmasi holatni tozalaydi", async () => {
  const h = makeBot();
  await setupStudents(h);
  await h.msg(SUPER, "/broadcast");
  await h.cb(SUPER, "bc_target_all");
  await h.cb(SUPER, "bc_course_all");
  await h.cb(SUPER, "bc_topic_muhim");
  await h.msg(SUPER, "/notacommand");
  assert.match(h.api.lastText(SUPER), /Buyruqlar e'lon sifatida yuborilmaydi/);
  await h.msg(SUPER, MENU.admin);
  assert.equal(h.bot.db.getState(SUPER).state, null);
});
