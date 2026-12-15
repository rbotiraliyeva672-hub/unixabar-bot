// Ma'lumotlar qatlami: sxema migratsiyalari va barcha SQL so'rovlar.
// `sql` — Durable Object SqlStorage (yoki testda unga mos adapter): exec(query, ...args).toArray()
import { audienceWhere } from "./utils.js";

const MIGRATIONS = [
  // v1 — birinchi Cloudflare versiyasi sxemasi
  [
    `CREATE TABLE IF NOT EXISTS users (
      user_id INTEGER PRIMARY KEY, username TEXT, full_name TEXT,
      faculty TEXT, specialty TEXT, is_active INTEGER NOT NULL DEFAULT 1, registered_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS admins (user_id INTEGER PRIMARY KEY, role TEXT, faculty TEXT)`,
    `CREATE TABLE IF NOT EXISTS fsm (user_id INTEGER PRIMARY KEY, state TEXT, data TEXT)`,
    `CREATE TABLE IF NOT EXISTS broadcasts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id INTEGER, target TEXT,
      total INTEGER, success INTEGER DEFAULT 0, blocked INTEGER DEFAULT 0, failed INTEGER DEFAULT 0,
      status TEXT, src_chat_id INTEGER, src_message_ids TEXT,
      status_chat_id INTEGER, status_message_id INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE IF NOT EXISTS broadcast_queue (job_id INTEGER, user_id INTEGER, PRIMARY KEY (job_id, user_id))`,
    `CREATE TABLE IF NOT EXISTS album_parts (
      group_id TEXT, chat_id INTEGER, admin_id INTEGER, message_id INTEGER, received_at INTEGER)`,
  ],
  // v2 — kurslar, rejalashtirish, "Tanishdim", qaytarib olish, savollar, dublikat himoyasi
  [
    `ALTER TABLE users ADD COLUMN course TEXT`,
    `ALTER TABLE broadcasts ADD COLUMN aud_type TEXT`,
    `ALTER TABLE broadcasts ADD COLUMN aud_faculty TEXT`,
    `ALTER TABLE broadcasts ADD COLUMN aud_specialty TEXT`,
    `ALTER TABLE broadcasts ADD COLUMN aud_course TEXT`,
    `ALTER TABLE broadcasts ADD COLUMN silent INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE broadcasts ADD COLUMN ack INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE broadcasts ADD COLUMN created_ms INTEGER`,
    `ALTER TABLE broadcasts ADD COLUMN scheduled_at INTEGER`,
    `ALTER TABLE broadcasts ADD COLUMN started_at INTEGER`,
    `ALTER TABLE broadcasts ADD COLUMN finished_at INTEGER`,
    `ALTER TABLE broadcasts ADD COLUMN recalled_at INTEGER`,
    `ALTER TABLE broadcasts ADD COLUMN recalled_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE broadcasts ADD COLUMN recall_chat_id INTEGER`,
    `ALTER TABLE broadcasts ADD COLUMN recall_message_id INTEGER`,
    `CREATE TABLE IF NOT EXISTS deliveries (
      job_id INTEGER, user_id INTEGER, message_ids TEXT, PRIMARY KEY (job_id, user_id))`,
    `CREATE TABLE IF NOT EXISTS acks (job_id INTEGER, user_id INTEGER, at INTEGER, PRIMARY KEY (job_id, user_id))`,
    `CREATE TABLE IF NOT EXISTS recall_queue (job_id INTEGER, user_id INTEGER, PRIMARY KEY (job_id, user_id))`,
    `CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, faculty TEXT, text TEXT,
      created_at INTEGER, answered_at INTEGER, answered_by INTEGER)`,
    `CREATE TABLE IF NOT EXISTS question_links (
      chat_id INTEGER, message_id INTEGER, question_id INTEGER, PRIMARY KEY (chat_id, message_id))`,
    `CREATE TABLE IF NOT EXISTS processed_updates (update_id INTEGER PRIMARY KEY, at INTEGER)`,
    `CREATE INDEX IF NOT EXISTS idx_users_audience ON users (is_active, faculty, specialty, course)`,
    `CREATE INDEX IF NOT EXISTS idx_broadcasts_status ON broadcasts (status, scheduled_at)`,
    `CREATE INDEX IF NOT EXISTS idx_questions_user ON questions (user_id, created_at)`,
    // v1 dialog holatlari yangi formatga mos emas — tozalaymiz
    `DELETE FROM fsm`,
  ],
  // v3 — foydalanuvchi tili (ro'yxatdan o'tishdan oldin ham tanlanadi)
  [
    `CREATE TABLE IF NOT EXISTS prefs (user_id INTEGER PRIMARY KEY, lang TEXT)`,
  ],
  // v4 — bildirishnoma mavzulari: e'lon mavzusi va talabaning o'chirgan mavzulari
  [
    `ALTER TABLE broadcasts ADD COLUMN aud_topic TEXT`,
    `CREATE TABLE IF NOT EXISTS topic_mutes (user_id INTEGER, topic TEXT, PRIMARY KEY (user_id, topic))`,
  ],
];

export class Db {
  constructor(sql) {
    this.sql = sql;
  }

  q(query, ...args) {
    return this.sql.exec(query, ...args.map((a) => (a === undefined ? null : a))).toArray();
  }

  q1(query, ...args) {
    return this.q(query, ...args)[0] ?? null;
  }

  lastId() {
    return this.q1("SELECT last_insert_rowid() AS id").id;
  }

  // ----------------------------- migratsiya ---------------------------------

  migrate() {
    this.q("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
    const row = this.q1("SELECT value FROM meta WHERE key = 'schema_version'");
    let version = row ? Number(row.value) : 0;
    for (let v = version; v < MIGRATIONS.length; v++) {
      for (const stmt of MIGRATIONS[v]) {
        try {
          this.q(stmt);
        } catch (e) {
          // ALTER ... ADD COLUMN qayta bajarilganda "duplicate column" — e'tiborsiz qoldiramiz
          if (!/duplicate column/i.test(String(e.message))) throw e;
        }
      }
      version = v + 1;
      this.q(`INSERT INTO meta (key, value) VALUES ('schema_version', ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value`, String(version));
    }
    return version;
  }

  // ----------------------------- adminlar -----------------------------------

  addAdmin(userId, role, faculty = null) {
    this.q(`INSERT INTO admins (user_id, role, faculty) VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET role = excluded.role, faculty = excluded.faculty`,
    userId, role, faculty);
  }

  removeAdmin(userId) {
    this.q("DELETE FROM admins WHERE user_id = ?", userId);
  }

  getAdmin(userId) {
    return this.q1("SELECT role, faculty FROM admins WHERE user_id = ?", userId);
  }

  listAdmins() {
    return this.q(`SELECT a.user_id, a.role, a.faculty, u.full_name, u.username
                   FROM admins a LEFT JOIN users u ON u.user_id = a.user_id
                   ORDER BY a.role DESC, a.faculty`);
  }

  /** Savol qabul qiluvchilar: fakultet adminlari, ular bo'lmasa — super adminlar. */
  questionRecipients(faculty) {
    const fac = this.q("SELECT user_id FROM admins WHERE role = 'faculty_admin' AND faculty = ?", faculty);
    if (fac.length) return fac.map((r) => r.user_id);
    return this.q("SELECT user_id FROM admins WHERE role = 'super_admin'").map((r) => r.user_id);
  }

  // ----------------------------- til ----------------------------------------

  getLang(userId) {
    return this.q1("SELECT lang FROM prefs WHERE user_id = ?", userId)?.lang ?? null;
  }

  setLang(userId, lang) {
    this.q(`INSERT INTO prefs (user_id, lang) VALUES (?, ?)
            ON CONFLICT(user_id) DO UPDATE SET lang = excluded.lang`, userId, lang);
  }

  /** {userId: lang} — ommaviy yuborishda har bir talabaga o'z tilida tugma. */
  langsOf(userIds) {
    if (!userIds.length) return {};
    const rows = this.q(`SELECT user_id, lang FROM prefs WHERE user_id IN (${userIds.map(() => "?").join(",")})`,
      ...userIds);
    return Object.fromEntries(rows.map((r) => [r.user_id, r.lang]));
  }

  // ----------------------------- mavzular -----------------------------------

  mutedTopics(userId) {
    return this.q("SELECT topic FROM topic_mutes WHERE user_id = ?", userId).map((r) => r.topic);
  }

  setTopicMuted(userId, topic, muted) {
    if (muted) this.q("INSERT OR IGNORE INTO topic_mutes (user_id, topic) VALUES (?, ?)", userId, topic);
    else this.q("DELETE FROM topic_mutes WHERE user_id = ? AND topic = ?", userId, topic);
  }

  /** {topic: o'chirganlar soni} — faol talabalar orasida. */
  topicMuteCounts(faculty = null) {
    const rows = faculty
      ? this.q(`SELECT m.topic, COUNT(*) AS n FROM topic_mutes m JOIN users u ON u.user_id = m.user_id
                WHERE u.is_active = 1 AND u.faculty = ? GROUP BY m.topic`, faculty)
      : this.q(`SELECT m.topic, COUNT(*) AS n FROM topic_mutes m JOIN users u ON u.user_id = m.user_id
                WHERE u.is_active = 1 GROUP BY m.topic`);
    return Object.fromEntries(rows.map((r) => [r.topic, r.n]));
  }

  // ----------------------------- talabalar ----------------------------------

  getUser(userId) {
    return this.q1("SELECT * FROM users WHERE user_id = ?", userId);
  }

  saveUser(from, fullName, faculty, specialty, course) {
    this.q(`INSERT INTO users (user_id, username, full_name, faculty, specialty, course, is_active, registered_at)
            VALUES (?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET username = excluded.username, full_name = excluded.full_name,
              faculty = excluded.faculty, specialty = excluded.specialty, course = excluded.course, is_active = 1`,
    from.id, from.username || "", fullName, faculty, specialty, course);
  }

  touchUser(userId, username, fullName) {
    this.q("UPDATE users SET username = ?, full_name = ?, is_active = 1 WHERE user_id = ?",
      username || "", fullName, userId);
  }

  /**
   * Talaba botdan chiqdi: u haqidagi barcha ma'lumotlar o'chiriladi — bot uni eslab qolmaydi.
   * Admin roli (admins) saqlanadi: uni super admin boshqaradi.
   * E'lonlarning umumiy hisoblagichlari (broadcasts.success/total) o'zgarmaydi.
   */
  deleteUserData(userId) {
    this.q(`DELETE FROM question_links WHERE question_id IN (SELECT id FROM questions WHERE user_id = ?)`, userId);
    for (const table of ["questions", "acks", "deliveries", "broadcast_queue", "recall_queue", "topic_mutes", "fsm", "prefs", "users"]) {
      this.q(`DELETE FROM ${table} WHERE user_id = ?`, userId);
    }
  }

  setUserActive(userId, active) {
    this.q("UPDATE users SET is_active = ? WHERE user_id = ?", active ? 1 : 0, userId);
  }

  findUserId(text) {
    const t = String(text).trim();
    if (/^\d+$/.test(t)) return Number(t);
    const row = this.q1("SELECT user_id FROM users WHERE LOWER(username) = LOWER(?)", t.replace(/^@/, ""));
    return row ? row.user_id : null;
  }

  countAudience(audience) {
    const { clause, args } = audienceWhere(audience);
    return this.q1(`SELECT COUNT(*) AS n FROM users WHERE ${clause}`, ...args).n;
  }

  /** Faol talabalar soni bo'yicha guruhlash (statistika uchun). */
  activeBreakdown(faculty = null) {
    return faculty
      ? this.q(`SELECT faculty, specialty, course, COUNT(*) AS n FROM users
                WHERE is_active = 1 AND faculty = ? GROUP BY faculty, specialty, course`, faculty)
      : this.q(`SELECT faculty, specialty, course, COUNT(*) AS n FROM users
                WHERE is_active = 1 GROUP BY faculty, specialty, course`);
  }

  inactiveCount(faculty = null) {
    return faculty
      ? this.q1("SELECT COUNT(*) AS n FROM users WHERE is_active = 0 AND faculty = ?", faculty).n
      : this.q1("SELECT COUNT(*) AS n FROM users WHERE is_active = 0").n;
  }

  exportUsers(faculty = null) {
    const cols = `u.user_id, u.full_name, u.username, u.faculty, u.specialty, u.course, p.lang,
                  u.is_active, u.registered_at`;
    const from = "FROM users u LEFT JOIN prefs p ON p.user_id = u.user_id";
    // Eng yangi qo'shilganlar yuqorida
    return faculty
      ? this.q(`SELECT ${cols} ${from} WHERE u.faculty = ? ORDER BY u.registered_at DESC, u.full_name`, faculty)
      : this.q(`SELECT ${cols} ${from} ORDER BY u.registered_at DESC, u.full_name`);
  }

  // ----------------------------- holat (FSM) --------------------------------

  getState(userId) {
    const row = this.q1("SELECT state, data FROM fsm WHERE user_id = ?", userId);
    return row ? { state: row.state, data: JSON.parse(row.data || "{}") } : { state: null, data: {} };
  }

  setState(userId, state, data = {}) {
    this.q(`INSERT INTO fsm (user_id, state, data) VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET state = excluded.state, data = excluded.data`,
    userId, state, JSON.stringify(data));
  }

  patchState(userId, state, patch) {
    const cur = this.getState(userId);
    this.setState(userId, state ?? cur.state, { ...cur.data, ...patch });
  }

  clearState(userId) {
    this.q("DELETE FROM fsm WHERE user_id = ?", userId);
  }

  // ----------------------------- e'lonlar (jobs) ----------------------------

  createJob({ adminId, audience, target, srcChatId, srcMessageIds, silent, ack, scheduledAt, status, now }) {
    this.q(`INSERT INTO broadcasts (admin_id, target, total, status, src_chat_id, src_message_ids,
              aud_type, aud_faculty, aud_specialty, aud_course, aud_topic, silent, ack, created_ms, scheduled_at)
            VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    adminId, target, status, srcChatId, JSON.stringify(srcMessageIds),
    audience.type, audience.faculty ?? null, audience.specialty ?? null, audience.course ?? null, audience.topic ?? null,
    silent ? 1 : 0, ack ? 1 : 0, now, scheduledAt ?? null);
    return this.lastId();
  }

  getJob(id) {
    return this.q1("SELECT * FROM broadcasts WHERE id = ?", id);
  }

  /** Navbatni to'ldirib, ishni "running" holatiga o'tkazadi. Qabul qiluvchilar sonini qaytaradi. */
  startJob(job, statusChatId, statusMessageId, now) {
    const { clause, args } = audienceWhere(jobAudience(job));
    this.q(`INSERT OR IGNORE INTO broadcast_queue (job_id, user_id) SELECT ?, user_id FROM users WHERE ${clause}`,
      job.id, ...args);
    const total = this.queueLeft(job.id);
    this.q(`UPDATE broadcasts SET status = 'running', total = ?, started_at = ?,
              status_chat_id = ?, status_message_id = ? WHERE id = ?`,
    total, now, statusChatId, statusMessageId, job.id);
    return total;
  }

  setJobStatus(id, status, extra = {}) {
    const sets = ["status = ?"];
    const args = [status];
    for (const [k, v] of Object.entries(extra)) {
      sets.push(`${k} = ?`);
      args.push(v);
    }
    this.q(`UPDATE broadcasts SET ${sets.join(", ")} WHERE id = ?`, ...args, id);
  }

  runningJob() {
    return this.q1("SELECT * FROM broadcasts WHERE status = 'running' ORDER BY id LIMIT 1");
  }

  recallingJob() {
    return this.q1("SELECT * FROM broadcasts WHERE status = 'recalling' ORDER BY id LIMIT 1");
  }

  dueScheduled(now, limit = 2) {
    return this.q(`SELECT * FROM broadcasts WHERE status = 'scheduled' AND scheduled_at <= ?
                   ORDER BY scheduled_at LIMIT ?`, now, limit);
  }

  nextScheduledAt() {
    return this.q1("SELECT MIN(scheduled_at) AS t FROM broadcasts WHERE status = 'scheduled'")?.t ?? null;
  }

  queueChunk(jobId, n) {
    return this.q("SELECT user_id FROM broadcast_queue WHERE job_id = ? LIMIT ?", jobId, n).map((r) => r.user_id);
  }

  dequeue(jobId, userId) {
    this.q("DELETE FROM broadcast_queue WHERE job_id = ? AND user_id = ?", jobId, userId);
  }

  queueLeft(jobId) {
    return this.q1("SELECT COUNT(*) AS n FROM broadcast_queue WHERE job_id = ?", jobId).n;
  }

  addDelivery(jobId, userId, messageIds) {
    this.q("INSERT OR REPLACE INTO deliveries (job_id, user_id, message_ids) VALUES (?, ?, ?)",
      jobId, userId, JSON.stringify(messageIds));
  }

  addCounts(jobId, c) {
    this.q("UPDATE broadcasts SET success = success + ?, blocked = blocked + ?, failed = failed + ? WHERE id = ?",
      c.ok, c.blocked, c.failed, jobId);
  }

  /** Tarix: admin ko'rishi mumkin bo'lgan e'lonlar. faculty = null — hammasi (super admin). */
  history(faculty, limit) {
    return faculty
      ? this.q(`SELECT * FROM broadcasts WHERE aud_faculty = ? AND aud_type != 'all' ORDER BY id DESC LIMIT ?`,
        faculty, limit)
      : this.q("SELECT * FROM broadcasts ORDER BY id DESC LIMIT ?", limit);
  }

  scheduledList(faculty) {
    return faculty
      ? this.q(`SELECT * FROM broadcasts WHERE status = 'scheduled' AND aud_faculty = ? AND aud_type != 'all'
                ORDER BY scheduled_at`, faculty)
      : this.q("SELECT * FROM broadcasts WHERE status = 'scheduled' ORDER BY scheduled_at");
  }

  countJobs(status = null) {
    return status
      ? this.q1("SELECT COUNT(*) AS n FROM broadcasts WHERE status = ?", status).n
      : this.q1("SELECT COUNT(*) AS n FROM broadcasts").n;
  }

  archive(since, limit) {
    return this.q(`SELECT * FROM broadcasts WHERE status = 'done' AND recalled_at IS NULL
                     AND aud_type IS NOT NULL AND started_at >= ?
                   ORDER BY started_at DESC LIMIT ?`, since, limit);
  }

  // ----------------------------- "Tanishdim" --------------------------------

  addAck(jobId, userId, now) {
    const before = this.q1("SELECT 1 AS x FROM acks WHERE job_id = ? AND user_id = ?", jobId, userId);
    if (before) return false;
    this.q("INSERT INTO acks (job_id, user_id, at) VALUES (?, ?, ?)", jobId, userId, now);
    return true;
  }

  ackCount(jobId) {
    return this.q1("SELECT COUNT(*) AS n FROM acks WHERE job_id = ?", jobId).n;
  }

  // ----------------------------- qaytarib olish -----------------------------

  startRecall(jobId, chatId, messageId) {
    this.q("INSERT OR IGNORE INTO recall_queue (job_id, user_id) SELECT job_id, user_id FROM deliveries WHERE job_id = ?",
      jobId);
    this.setJobStatus(jobId, "recalling", { recall_chat_id: chatId, recall_message_id: messageId });
    return this.q1("SELECT COUNT(*) AS n FROM recall_queue WHERE job_id = ?", jobId).n;
  }

  recallChunk(jobId, n) {
    return this.q(`SELECT r.user_id, d.message_ids FROM recall_queue r
                   JOIN deliveries d ON d.job_id = r.job_id AND d.user_id = r.user_id
                   WHERE r.job_id = ? LIMIT ?`, jobId, n)
      .map((r) => ({ userId: r.user_id, messageIds: JSON.parse(r.message_ids) }));
  }

  recallDone(jobId, userId, deleted) {
    this.q("DELETE FROM recall_queue WHERE job_id = ? AND user_id = ?", jobId, userId);
    if (deleted) this.q("UPDATE broadcasts SET recalled_count = recalled_count + 1 WHERE id = ?", jobId);
  }

  recallLeft(jobId) {
    return this.q1("SELECT COUNT(*) AS n FROM recall_queue WHERE job_id = ?", jobId).n;
  }

  // ----------------------------- albomlar -----------------------------------

  addAlbumPart(groupId, chatId, adminId, messageId, now) {
    this.q("INSERT INTO album_parts (group_id, chat_id, admin_id, message_id, received_at) VALUES (?, ?, ?, ?, ?)",
      groupId, chatId, adminId, messageId, now);
  }

  albumGroups() {
    return this.q("SELECT group_id, chat_id, admin_id, MAX(received_at) AS last FROM album_parts GROUP BY group_id");
  }

  takeAlbum(groupId) {
    const ids = this.q("SELECT message_id FROM album_parts WHERE group_id = ? ORDER BY message_id", groupId)
      .map((r) => r.message_id);
    this.q("DELETE FROM album_parts WHERE group_id = ?", groupId);
    return ids;
  }

  // ----------------------------- savollar -----------------------------------

  lastQuestionAt(userId) {
    return this.q1("SELECT MAX(created_at) AS t FROM questions WHERE user_id = ?", userId)?.t ?? null;
  }

  createQuestion(userId, faculty, text, now) {
    this.q("INSERT INTO questions (user_id, faculty, text, created_at) VALUES (?, ?, ?, ?)",
      userId, faculty, text, now);
    return this.lastId();
  }

  linkQuestion(chatId, messageId, questionId) {
    this.q("INSERT OR REPLACE INTO question_links (chat_id, message_id, question_id) VALUES (?, ?, ?)",
      chatId, messageId, questionId);
  }

  questionByLink(chatId, messageId) {
    return this.q1(`SELECT q.* FROM question_links l JOIN questions q ON q.id = l.question_id
                    WHERE l.chat_id = ? AND l.message_id = ?`, chatId, messageId);
  }

  markAnswered(questionId, adminId, now) {
    this.q("UPDATE questions SET answered_at = ?, answered_by = ? WHERE id = ? AND answered_at IS NULL",
      now, adminId, questionId);
  }

  // ----------------------------- o'qilganlik -------------------------------

  /**
   * «Tanishdim» yoqilgan e'lonlar va ularning o'qilganligi: jami, 1 soat va 24 soat ichida.
   * faculty = null — hammasi (super admin).
   */
  readStats(faculty, limit) {
    const scope = faculty ? "AND b.aud_faculty = ? AND b.aud_type != 'all'" : "";
    const args = faculty ? [faculty, limit] : [limit];
    return this.q(`SELECT b.*,
        (SELECT COUNT(*) FROM acks a WHERE a.job_id = b.id) AS acks,
        (SELECT COUNT(*) FROM acks a WHERE a.job_id = b.id AND a.at - b.started_at <= 3600000) AS acks_1h,
        (SELECT COUNT(*) FROM acks a WHERE a.job_id = b.id AND a.at - b.started_at <= 86400000) AS acks_24h
      FROM broadcasts b
      WHERE b.ack = 1 AND b.status IN ('running', 'done', 'recalling', 'recalled') ${scope}
      ORDER BY b.id DESC LIMIT ?`, ...args);
  }

  /** Bitta e'lon: yuborilgandan 1 va 24 soat ichida nechta «Tanishdim». */
  ackTiming(jobId, startedAt) {
    const r = this.q1(`SELECT
        SUM(CASE WHEN at - ? <= 3600000 THEN 1 ELSE 0 END) AS h1,
        SUM(CASE WHEN at - ? <= 86400000 THEN 1 ELSE 0 END) AS h24
      FROM acks WHERE job_id = ?`, startedAt, startedAt, jobId);
    return { h1: r?.h1 ?? 0, h24: r?.h24 ?? 0 };
  }

  /** E'lon yetib borgan har bir talaba: kim, qachon «Tanishdim» bosgan (yoki bosmagan). */
  ackExport(jobId) {
    return this.q(`SELECT u.user_id, u.full_name, u.username, u.faculty, u.specialty, u.course, a.at
                   FROM deliveries d
                   JOIN users u ON u.user_id = d.user_id
                   LEFT JOIN acks a ON a.job_id = d.job_id AND a.user_id = d.user_id
                   WHERE d.job_id = ?
                   ORDER BY a.at IS NULL, a.at, u.full_name`, jobId);
  }

  unansweredCount(faculty = null) {
    return faculty
      ? this.q1("SELECT COUNT(*) AS n FROM questions WHERE answered_at IS NULL AND faculty = ?", faculty).n
      : this.q1("SELECT COUNT(*) AS n FROM questions WHERE answered_at IS NULL").n;
  }

  // ----------------------------- dublikatlar --------------------------------

  /** true — bu update avval qayta ishlangan (Telegram qayta yuborgan). */
  seenUpdate(updateId, now) {
    if (this.q1("SELECT 1 AS x FROM processed_updates WHERE update_id = ?", updateId)) return true;
    this.q("INSERT INTO processed_updates (update_id, at) VALUES (?, ?)", updateId, now);
    if (updateId % 200 === 0) this.q("DELETE FROM processed_updates WHERE at < ?", now - 2 * 24 * 3600 * 1000);
    return false;
  }
}

export function jobAudience(job) {
  return {
    type: job.aud_type,
    faculty: job.aud_faculty,
    specialty: job.aud_specialty,
    course: job.aud_course,
    topic: job.aud_topic ?? null,
  };
}
