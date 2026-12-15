import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBot, SUPER, FAC_ADMIN, readXlsxRows } from "./helpers.js";
import { FACULTY_NAMES } from "../src/config.js";

async function sendWithAck(h, admin = SUPER, path = ["bc_target_all"]) {
  await h.msg(admin, "/broadcast");
  for (const p of path) await h.cb(admin, p);
  await h.cb(admin, "bc_course_all");
  await h.cb(admin, "bc_topic_muhim");
  await h.msg(admin, "Ertaga imtihon");
  await h.cb(admin, "bc_send");
  await h.runAlarms();
}

test("admin panelda «O'qilganlik statistikasi»: foiz, 1 va 24 soatlik kesim", async () => {
  const h = makeBot();
  for (const uid of [101, 102, 103, 104]) await h.register(uid);
  await sendWithAck(h);
  const started = h.bot.db.getJob(1).started_at;

  h.clock.now = started + 10 * 60000; // 10 daqiqada
  await h.cb(101, "ack_1");
  h.clock.now = started + 5 * 3600000; // 5 soatda
  await h.cb(102, "ack_1");
  h.clock.now = started + 30 * 3600000; // 30 soatda
  await h.cb(103, "ack_1");

  await h.msg(SUPER, "/admin");
  const panelButtons = h.api.to(SUPER).at(-1).reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.ok(panelButtons.includes("pnl_reads"), "panelda tugma bor");

  await h.cb(SUPER, "pnl_reads");
  const text = h.api.lastText(SUPER);
  assert.match(text, /O'qilganlik statistikasi/);
  assert.match(text, /yetib bordi <b>4<\/b>, «Tanishdim» bosdi <b>3<\/b> — <b>75%<\/b>/);
  assert.match(text, /75%<\/b> — 3\/4 · 1 soatda 1 · 24 soatda 2/);

  await h.cb(SUPER, "bh_1");
  assert.match(h.api.lastText(SUPER), /1 soat ichida: <b>1<\/b> · 24 soat ichida: <b>2<\/b>/);
});

test("«Kim tanishdi» CSV: har bir talaba, vaqt va necha daqiqada", async () => {
  const h = makeBot();
  for (const uid of [101, 102]) await h.register(uid);
  await sendWithAck(h);
  const started = h.bot.db.getJob(1).started_at;
  h.clock.now = started + 7 * 60000;
  await h.cb(102, "ack_1");

  await h.cb(SUPER, "rdcsv_1");
  const doc = h.api.of("sendDocument").at(-1);
  assert.match(doc.filename, /\.xlsx$/);
  const rows = readXlsxRows(doc.content);
  assert.equal(rows.length, 3, "sarlavha + 2 talaba");
  assert.deepEqual(rows[0], ["№", "F.I.Sh", "Username", "Fakultet", "Yo'nalish", "Kurs", "Tanishdi", "Qachon (Toshkent)", "Necha daqiqada", "Telegram ID"]);
  assert.equal(rows[1][6], "ha", "tanishgan birinchi");
  assert.equal(rows[1][8], 7, "7 daqiqada");
  assert.equal(rows[1][9], "102", "Telegram ID matn sifatida");
  assert.equal(rows[2][6], "yo'q");
  assert.match(doc.caption, /2 ta talabadan 1 tasi tanishdi \(50%\)/);
});

test("fakultet admini boshqa fakultet e'lonining statistikasini ko'ra olmaydi", async () => {
  const h = makeBot();
  h.bot.db.addAdmin(FAC_ADMIN, "faculty_admin", FACULTY_NAMES[1]);
  await h.register(101);
  await sendWithAck(h); // super admin — hammaga
  await h.msg(FAC_ADMIN, "/admin");
  await h.cb(FAC_ADMIN, "pnl_reads");
  assert.match(h.api.lastText(FAC_ADMIN), /Hali «Tanishdim» tugmali e'lonlar yo'q/);
  await h.cb(FAC_ADMIN, "rdcsv_1");
  assert.equal(h.api.of("answerCallbackQuery").at(-1).text, "Ruxsat yo'q");
});
