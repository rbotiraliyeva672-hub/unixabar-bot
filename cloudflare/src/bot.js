// Bot mantig'i. Platformadan mustaqil: db, Telegram API va alarm tashqaridan beriladi,
// shuning uchun to'liq oqimlarni Node'da testlash mumkin (test/ papkasiga qarang).
import {
  FACULTIES, FACULTY_NAMES, COURSES, CHUNK_SIZE, ALBUM_WAIT_MS, TICK_MS, RECALL_WINDOW_MS,
  QUESTION_COOLDOWN_MS, QUESTION_MAX_LEN, ARCHIVE_LIMIT, ARCHIVE_DAYS, HISTORY_LIMIT,
  ALLOWED_UPDATES, MENU, USER_COMMANDS, FACULTY_ADMIN_COMMANDS, SUPER_ADMIN_COMMANDS,
} from "./config.js";
import {
  esc, fullName, btn, column, single, pick, idFrom, parseCommand, describeAudience, audienceMatches,
  canTarget, formatTime, formatShort, parseScheduleTime, toCsv, percent,
} from "./utils.js";
import { jobAudience } from "./db.js";

const SUPER_TARGETS = new Set(["bc_target_all", "bc_target_faculty", "bc_target_specialty"]);
const OWN_TARGETS = new Set(["bc_own_fac", "bc_own_spec"]);

const STATUS_ICON = {
  scheduled: "⏰", running: "⏳", done: "✅", recalling: "🗑", recalled: "🗑", cancelled: "❌",
};

const ADD_ADMIN_PROMPT =
  "👤 Yangi adminning <b>Telegram ID raqamini</b> yoki <b>@username</b> ini yuboring.\n\n" +
  "<i>Tezroq usul: <code>/addadmin 123456789</code>\n" +
  "Username bo'yicha faqat botda ro'yxatdan o'tgan foydalanuvchilar topiladi. " +
  "ID raqamni @userinfobot orqali bilish mumkin.</i>";

const SCHEDULE_PROMPT =
  "⏰ <b>Yuborish vaqtini kiriting</b> (Toshkent vaqti):\n\n" +
  "• <code>14:30</code> — bugun (o'tib ketgan bo'lsa, ertaga)\n" +
  "• <code>25.12 09:00</code> — aniq sana\n\n" +
  "<i>Muhim: asl xabarni yuborilguncha o'chirmang.</i>";

// ----------------------------- klaviaturalar --------------------------------

function facultiesKb(prefix, backData = null, backText = "⬅️ Orqaga") {
  const rows = FACULTY_NAMES.map((f, i) => [btn(f, prefix + i)]);
  if (backData) rows.push([btn(backText, backData)]);
  return { inline_keyboard: rows };
}

function specialtiesKb(faculty, prefix, backData) {
  const rows = FACULTIES[faculty].map((s, i) => [btn(s, prefix + i)]);
  rows.push([btn("⬅️ Orqaga", backData)]);
  return { inline_keyboard: rows };
}

function coursesKb(prefix, backData, withAll = false) {
  const rows = [];
  if (withAll) rows.push([btn("🎓 Barcha kurslar", prefix + "all")]);
  const items = COURSES.map((c, i) => btn(c, prefix + i));
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  rows.push([btn("⬅️ Orqaga", backData)]);
  return { inline_keyboard: rows };
}

function mainKeyboard(isAdmin) {
  const rows = [[{ text: MENU.archive }, { text: MENU.ask }], [{ text: MENU.profile }, { text: MENU.help }]];
  if (isAdmin) rows.push([{ text: MENU.admin }]);
  return { keyboard: rows, resize_keyboard: true, is_persistent: true };
}

const profileText = (u) =>
  `🏛 <b>Fakultet:</b> ${esc(u.faculty || "—")}\n` +
  `📚 <b>Yo'nalish:</b> ${esc(u.specialty || "—")}\n` +
  `🎓 <b>Kurs:</b> ${esc(u.course || "—")}`;

function userLabel(name, username, id) {
  const parts = [];
  if (name) parts.push(esc(name));
  if (username) parts.push("@" + esc(username));
  if (id != null) parts.push(`<code>${id}</code>`);
  return parts.join(" ") || "—";
}

// ============================================================================

export class Bot {
  /**
   * @param {object} deps
   * @param {import("./db.js").Db} deps.db
   * @param {import("./telegram.js").TelegramApi} deps.api
   * @param {{get(): Promise<number|null>, set(t: number): Promise<void>}} deps.alarms
   * @param {object} deps.env
   * @param {() => number} [deps.now]
   */
  constructor({ db, api, alarms, env, now = () => Date.now() }) {
    this.db = db;
    this.api = api;
    this.alarms = alarms;
    this.env = env;
    this.now = now;
    this.retryAt = 0;
  }

  get superId() {
    return Number(this.env.SUPER_ADMIN_ID) || null;
  }

  init() {
    this.db.migrate();
    if (this.superId) this.db.addAdmin(this.superId, "super_admin", null);
  }

  // ----------------------------- yordamchilar -------------------------------

  send(chatId, text, markup) {
    return this.api.safe("sendMessage", {
      chat_id: chatId, text, parse_mode: "HTML", reply_markup: markup,
      link_preview_options: { is_disabled: true },
    });
  }

  edit(chatId, messageId, text, markup) {
    return this.api.safe("editMessageText", {
      chat_id: chatId, message_id: messageId, text, parse_mode: "HTML", reply_markup: markup,
      link_preview_options: { is_disabled: true },
    });
  }

  answer(cb, text, alert = false) {
    return this.api.safe("answerCallbackQuery", { callback_query_id: cb.id, text, show_alert: alert });
  }

  isSuper(uid) {
    return this.db.getAdmin(uid)?.role === "super_admin";
  }

  /** Admin ko'radigan doira: null — hammasi (super), aks holda fakultet nomi. */
  scopeOf(admin) {
    return admin.role === "super_admin" ? null : admin.faculty;
  }

  jobVisible(admin, job) {
    if (!admin || !job) return false;
    if (admin.role === "super_admin") return true;
    return job.aud_type !== "all" && job.aud_faculty === admin.faculty;
  }

  async ensureAlarm(time) {
    const current = await this.alarms.get();
    if (current === null || current === undefined || current > time) await this.alarms.set(time);
  }

  async refreshCommands(userId) {
    const admin = this.db.getAdmin(userId);
    const scope = { type: "chat", chat_id: userId };
    if (!admin) return this.api.safe("deleteMyCommands", { scope });
    const commands = admin.role === "super_admin" ? SUPER_ADMIN_COMMANDS : FACULTY_ADMIN_COMMANDS;
    return this.api.safe("setMyCommands", { commands, scope });
  }

  async setup(origin) {
    await this.api.call("setWebhook", {
      url: `${origin}/webhook`,
      secret_token: this.env.WEBHOOK_SECRET,
      allowed_updates: ALLOWED_UPDATES,
    });
    await this.api.call("setMyCommands", { commands: USER_COMMANDS });
    for (const a of this.db.listAdmins()) await this.refreshCommands(a.user_id);
    const info = await this.api.call("getWebhookInfo", {});
    const me = await this.api.call("getMe", {});
    return {
      bot: me.username, webhook: info.url, pending: info.pending_update_count,
      last_error: info.last_error_message ?? null,
    };
  }

  // ----------------------------- kirish nuqtasi -----------------------------

  async handleUpdate(update) {
    if (update.update_id != null && this.db.seenUpdate(update.update_id, this.now())) return;
    try {
      if (update.message) await this.onMessage(update.message);
      else if (update.callback_query) await this.onCallback(update.callback_query);
      else if (update.my_chat_member) this.onChatMember(update.my_chat_member);
    } catch (e) {
      console.error("[bot] update xato:", e?.stack || e);
      const chatId = update.message?.chat?.id ?? update.callback_query?.from?.id;
      if (update.callback_query) await this.answer(update.callback_query, "Xatolik yuz berdi, qayta urinib ko'ring.", true);
      else if (chatId) await this.send(chatId, "⚠️ Xatolik yuz berdi. Iltimos, qayta urinib ko'ring yoki /start bosing.");
    }
  }

  onChatMember(m) {
    if (m.chat.type !== "private") return;
    const status = m.new_chat_member?.status;
    if (status === "kicked") this.db.setUserActive(m.chat.id, false);
    else if (status === "member") this.db.setUserActive(m.chat.id, true);
  }

  async onMessage(msg) {
    if (msg.chat.type !== "private" || !msg.from) return;
    const uid = msg.from.id;

    const cmd = parseCommand(msg.text);
    if (cmd) {
      const h = this.commands[cmd.name];
      if (h) return h.call(this, msg, cmd.args);
    }

    const menu = {
      [MENU.archive]: this.cmdNews, [MENU.ask]: this.cmdAsk, [MENU.profile]: this.cmdMe,
      [MENU.help]: this.cmdHelp, [MENU.admin]: this.cmdAdmin,
    }[msg.text];
    if (menu) {
      this.db.clearState(uid);
      return menu.call(this, msg, "");
    }

    // Admin savolga reply qildi
    if (msg.reply_to_message && this.db.getAdmin(uid)) {
      const question = this.db.questionByLink(msg.chat.id, msg.reply_to_message.message_id);
      if (question) return this.answerQuestion(msg, question);
    }

    const st = this.db.getState(uid);
    switch (st.state) {
      case "bc_wait_msg": return this.receiveBroadcastMessage(msg);
      case "bc_sched_wait": return this.receiveScheduleTime(msg, st);
      case "q_wait": return this.receiveQuestion(msg);
      case "adm_wait_user":
        if (!this.isSuper(uid)) return this.db.clearState(uid);
        if (msg.text) return this.askAdminRole(msg, msg.text);
        break;
      default:
    }
    if (st.state) {
      return this.send(uid, "Iltimos, yuqoridagi tugmalardan birini tanlang yoki /cancel buyrug'ini bosing.");
    }
    if (this.db.getUser(uid)) {
      return this.send(uid,
        "Men e'lonlarni yetkazib beruvchi botman. Pastdagi menyudan foydalaning 👇\n" +
        `Adminga savolingiz bo'lsa — «${MENU.ask}».`,
        mainKeyboard(!!this.db.getAdmin(uid)));
    }
    return this.send(uid, "Avval ro'yxatdan o'ting: /start");
  }

  get commands() {
    return {
      start: this.cmdStart, help: this.cmdHelp, me: this.cmdMe, cancel: this.cmdCancel,
      news: this.cmdNews, ask: this.cmdAsk, admin: this.cmdAdmin, broadcast: this.cmdBroadcast,
      history: this.cmdHistory, scheduled: this.cmdScheduled, stats: this.cmdStats, export: this.cmdExport,
      addadmin: this.cmdAddAdmin, admins: this.cmdAdmins, removeadmin: this.cmdRemoveAdmin,
    };
  }

  // ============================ talaba buyruqlari ===========================

  async cmdStart(msg) {
    const from = msg.from;
    this.db.clearState(from.id);
    const name = esc(from.first_name);
    const user = this.db.getUser(from.id);
    const isAdmin = !!this.db.getAdmin(from.id);

    if (user && FACULTIES[user.faculty]?.includes(user.specialty)) {
      this.db.touchUser(from.id, from.username, fullName(from));
      if (!COURSES.includes(user.course)) {
        this.db.setState(from.id, "reg_course", { faculty: user.faculty, specialty: user.specialty });
        return this.send(from.id,
          `Assalomu alaykum, <b>${name}</b>!\n\n` +
          "Endi e'lonlar kurs bo'yicha ham yuboriladi. Iltimos, <b>kursingizni</b> tanlang:",
          coursesKb("reg_course_", "reg_back_spec"));
      }
      return this.send(from.id,
        `Assalomu alaykum, <b>${name}</b>!\n\n${profileText(user)}\n\n` +
        "Sizga tegishli e'lonlar shu yerga keladi. Pastdagi menyudan foydalaning 👇",
        mainKeyboard(isAdmin));
    }

    this.db.setState(from.id, "reg_fac");
    return this.send(from.id,
      `Xush kelibsiz, <b>${name}</b>!\n\n` +
      "UniXabar universitet e'lonlarini aynan sizga tegishli qismida yetkazadi: " +
      "butun universitet, fakultet, yo'nalish yoki kurs bo'yicha.\n\n" +
      "Ro'yxatdan o'tish 3 qadam. <b>Fakultetingizni</b> tanlang:",
      facultiesKb("reg_fac_"));
  }

  async cmdHelp(msg) {
    const admin = this.db.getAdmin(msg.from.id);
    let text =
      "ℹ️ <b>UniXabar</b> — universitet e'lonlari boti.\n\n" +
      `${MENU.archive} — sizga tegishli oxirgi e'lonlar\n` +
      `${MENU.ask} — fakultet adminiga savol\n` +
      `${MENU.profile} — fakultet, yo'nalish, kursni ko'rish/o'zgartirish\n\n` +
      "/start — bosh menyu\n/cancel — joriy amalni bekor qilish";
    if (admin) {
      text += "\n\n<b>Admin:</b>\n" +
        "/admin — admin panel\n" +
        "/broadcast — e'lon yuborish (matn, rasm, albom, fayl, video...)\n" +
        "/scheduled — rejalashtirilgan e'lonlar\n" +
        "/history — e'lonlar tarixi, o'qilganlik, qaytarib olish\n" +
        "/stats — statistika\n/export — talabalar ro'yxati (CSV)\n" +
        "<i>Talaba savoliga javob berish uchun savol xabariga reply qiling.</i>";
    }
    if (admin?.role === "super_admin") {
      text += "\n/addadmin — admin tayinlash (<code>/addadmin 123456789</code>)\n" +
        "/admins — adminlar ro'yxati\n/removeadmin — adminni olib tashlash";
    }
    return this.send(msg.from.id, text, mainKeyboard(!!admin));
  }

  async cmdMe(msg) {
    const user = this.db.getUser(msg.from.id);
    if (!user) return this.send(msg.from.id, "Siz hali ro'yxatdan o'tmagansiz. /start buyrug'ini bosing.");
    return this.send(msg.from.id, `👤 <b>Sizning ma'lumotlaringiz</b>\n\n${profileText(user)}`,
      single("✏️ Ma'lumotlarni o'zgartirish", "reg_change"));
  }

  async cmdCancel(msg) {
    const uid = msg.from.id;
    if (!this.db.getState(uid).state) return this.send(uid, "Bekor qilinadigan amal yo'q.");
    this.db.clearState(uid);
    return this.send(uid, "❌ Amal bekor qilindi.", mainKeyboard(!!this.db.getAdmin(uid)));
  }

  async cmdNews(msg) {
    const uid = msg.from.id;
    const user = this.db.getUser(uid);
    if (!user) return this.send(uid, "Avval ro'yxatdan o'ting: /start");
    const since = this.now() - ARCHIVE_DAYS * 24 * 3600 * 1000;
    const items = this.db.archive(since, 50)
      .filter((j) => audienceMatches(jobAudience(j), user))
      .slice(0, ARCHIVE_LIMIT)
      .reverse();
    if (!items.length) {
      return this.send(uid, `📭 So'nggi ${ARCHIVE_DAYS} kunda sizga tegishli e'lonlar yo'q.`);
    }
    await this.send(uid, `📢 <b>Sizga tegishli so'nggi e'lonlar</b> (${items.length} ta):`);
    for (const j of items) {
      await this.send(uid, `🗓 <i>${formatTime(j.started_at)} · ${esc(j.target)}</i>`);
      const ids = JSON.parse(j.src_message_ids);
      const res = ids.length === 1
        ? await this.api.safe("copyMessage", { chat_id: uid, from_chat_id: j.src_chat_id, message_id: ids[0] })
        : await this.api.safe("copyMessages", { chat_id: uid, from_chat_id: j.src_chat_id, message_ids: ids });
      if (!res) await this.send(uid, "<i>(bu e'lon endi mavjud emas)</i>");
    }
    return null;
  }

  async cmdAsk(msg) {
    const uid = msg.from.id;
    const user = this.db.getUser(uid);
    if (!user) return this.send(uid, "Savol yuborish uchun avval ro'yxatdan o'ting: /start");
    const last = this.db.lastQuestionAt(uid);
    if (last && this.now() - last < QUESTION_COOLDOWN_MS) {
      const wait = Math.ceil((QUESTION_COOLDOWN_MS - (this.now() - last)) / 1000);
      return this.send(uid, `⏳ Keyingi savolni ${wait} soniyadan keyin yuborishingiz mumkin.`);
    }
    this.db.setState(uid, "q_wait");
    return this.send(uid,
      `✍️ <b>${esc(user.faculty)}</b> adminiga savolingizni bitta xabarda yozing.\n` +
      `<i>Faqat matn, ${QUESTION_MAX_LEN} belgigacha. Bekor qilish: /cancel</i>`);
  }

  async receiveQuestion(msg) {
    const uid = msg.from.id;
    const user = this.db.getUser(uid);
    if (!user) {
      this.db.clearState(uid);
      return this.send(uid, "Avval ro'yxatdan o'ting: /start");
    }
    const text = (msg.text || "").trim();
    if (!text) return this.send(uid, "Iltimos, savolni matn ko'rinishida yuboring yoki /cancel bosing.");
    if (text.length > QUESTION_MAX_LEN) {
      return this.send(uid, `Savol juda uzun (${text.length} belgi). ${QUESTION_MAX_LEN} belgigacha qisqartiring.`);
    }
    this.db.clearState(uid);
    const recipients = this.db.questionRecipients(user.faculty).filter((id) => id !== uid);
    const qid = this.db.createQuestion(uid, user.faculty, text, this.now());
    const card =
      `❓ <b>Yangi savol #${qid}</b>\n` +
      `👤 ${userLabel(user.full_name, user.username, null)}\n` +
      `🏛 ${esc(user.faculty)} — ${esc(user.specialty)}, ${esc(user.course || "kurs ko'rsatilmagan")}\n\n` +
      `${esc(text)}\n\n<i>↩️ Javob berish uchun shu xabarga reply qiling.</i>`;
    let delivered = 0;
    for (const adminId of recipients) {
      const sent = await this.send(adminId, card);
      if (sent) {
        this.db.linkQuestion(adminId, sent.message_id, qid);
        delivered += 1;
      }
    }
    if (!delivered) {
      return this.send(uid, "😔 Hozircha savolni yetkazib bo'lmadi: fakultetingiz uchun admin topilmadi.",
        mainKeyboard(!!this.db.getAdmin(uid)));
    }
    return this.send(uid, `✅ Savolingiz yuborildi (#${qid}). Javob shu yerga keladi.`,
      mainKeyboard(!!this.db.getAdmin(uid)));
  }

  async answerQuestion(msg, question) {
    const adminId = msg.from.id;
    const snippet = question.text.length > 200 ? question.text.slice(0, 200) + "…" : question.text;
    const header = await this.send(question.user_id,
      `📩 <b>Savolingizga javob</b> (#${question.id})\n<i>Savol: «${esc(snippet)}»</i>`);
    const copied = header && await this.api.safe("copyMessage", {
      chat_id: question.user_id, from_chat_id: msg.chat.id, message_id: msg.message_id,
    });
    if (!copied) {
      return this.send(adminId, "⚠️ Javobni talabaga yetkazib bo'lmadi (botni bloklagan bo'lishi mumkin).");
    }
    this.db.markAnswered(question.id, adminId, this.now());
    return this.send(adminId, `✅ Javob talabaga yuborildi (#${question.id}).`);
  }

  // ============================ admin buyruqlari ============================

  panelView(admin) {
    const scope = this.scopeOf(admin);
    const students = this.db.countAudience(scope ? { type: "faculty", faculty: scope } : { type: "all" });
    const scheduled = this.db.scheduledList(scope).length;
    const unanswered = this.db.unansweredCount(scope);
    const role = admin.role === "super_admin" ? "⭐️ Super admin" : `🏛 ${esc(admin.faculty)} admini`;
    const text =
      `🛠 <b>Admin panel</b> · ${role}\n\n` +
      `👥 Faol talabalar: <b>${students}</b>\n` +
      `⏰ Rejalashtirilgan e'lonlar: <b>${scheduled}</b>\n` +
      `❓ Javob kutayotgan savollar: <b>${unanswered}</b>`;
    const markup = column([
      btn("📨 Yangi e'lon", "pnl_new"),
      btn("⏰ Rejalashtirilgan", "pnl_sched"),
      btn("📜 E'lonlar tarixi", "pnl_hist"),
      btn("📊 Statistika", "pnl_stats"),
      btn("📥 Talabalar ro'yxati (CSV)", "pnl_export"),
      admin.role === "super_admin" ? btn("👥 Adminlar", "pnl_admins") : null,
    ]);
    return { text, markup };
  }

  async cmdAdmin(msg) {
    const uid = msg.from.id;
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, "Sizda admin huquqi yo'q.");
    const v = this.panelView(admin);
    return this.send(uid, v.text, v.markup);
  }

  async cmdBroadcast(msg) {
    const uid = msg.from.id;
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, "Sizda e'lon yuborish huquqi yo'q.");
    this.db.setState(uid, "bc_type");
    return this.send(uid, this.menuTitle(admin), this.broadcastMenu(admin));
  }

  statsView(admin) {
    const scope = this.scopeOf(admin);
    const rows = this.db.activeBreakdown(scope);
    const total = rows.reduce((a, r) => a + r.n, 0);
    const by = (key, value) => rows.filter((r) => r[key] === value).reduce((a, r) => a + r.n, 0);
    const lines = [];
    if (!scope) {
      lines.push("📊 <b>Umumiy statistika</b>\n");
      lines.push(`👥 Faol talabalar: <b>${total}</b>`);
      lines.push(`🚫 Botni bloklaganlar: <b>${this.db.inactiveCount()}</b>`);
      lines.push(`👤 Adminlar: <b>${this.db.listAdmins().length}</b>`);
      lines.push(`📨 E'lonlar: <b>${this.db.countJobs()}</b>`);
      lines.push(`❓ Javob kutayotgan savollar: <b>${this.db.unansweredCount()}</b>`);
      lines.push("", "<b>Fakultetlar bo'yicha:</b>");
      for (const f of FACULTY_NAMES) lines.push(`🏛 ${f}: <b>${by("faculty", f)}</b>`);
    } else {
      lines.push(`📊 <b>${esc(scope)}</b>\n`);
      lines.push(`👥 Faol talabalar: <b>${total}</b>`);
      lines.push(`🚫 Botni bloklaganlar: <b>${this.db.inactiveCount(scope)}</b>`);
      lines.push(`❓ Javob kutayotgan savollar: <b>${this.db.unansweredCount(scope)}</b>`);
      lines.push("", "<b>Yo'nalishlar bo'yicha:</b>");
      for (const s of FACULTIES[scope] || []) lines.push(`📚 ${s}: <b>${by("specialty", s)}</b>`);
    }
    lines.push("", "<b>Kurslar bo'yicha:</b>");
    for (const c of COURSES) lines.push(`🎓 ${c}: <b>${by("course", c)}</b>`);
    const noCourse = rows.filter((r) => !r.course).reduce((a, r) => a + r.n, 0);
    if (noCourse) lines.push(`❔ Kurs ko'rsatilmagan: <b>${noCourse}</b>`);
    return lines.join("\n");
  }

  async cmdStats(msg) {
    const uid = msg.from.id;
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, "Sizda bu buyruq uchun huquq yo'q.");
    return this.send(uid, this.statsView(admin));
  }

  async exportCsv(uid, admin) {
    const scope = this.scopeOf(admin);
    const rows = this.db.exportUsers(scope);
    const csv = toCsv(
      ["Telegram ID", "F.I.Sh", "Username", "Fakultet", "Yo'nalish", "Kurs", "Faol", "Ro'yxatdan o'tgan (UTC)"],
      rows.map((r) => [r.user_id, r.full_name, r.username ? "@" + r.username : "", r.faculty, r.specialty,
        r.course, r.is_active ? "ha" : "yo'q", r.registered_at]));
    const stamp = formatTime(this.now()).slice(0, 10).split(".").reverse().join("");
    try {
      await this.api.sendDocument(uid, `unixabar_talabalar_${stamp}.csv`, csv,
        `📥 Talabalar ro'yxati: <b>${rows.length}</b> ta${scope ? ` (${esc(scope)})` : ""}`);
    } catch (e) {
      console.log("[export]", e.message);
      await this.send(uid, "⚠️ Faylni yuborib bo'lmadi, keyinroq urinib ko'ring.");
    }
  }

  async cmdExport(msg) {
    const uid = msg.from.id;
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, "Sizda bu buyruq uchun huquq yo'q.");
    return this.exportCsv(uid, admin);
  }

  historyView(admin) {
    const jobs = this.db.history(this.scopeOf(admin), HISTORY_LIMIT);
    if (!jobs.length) return { text: "📜 Hali e'lonlar yo'q.", markup: single("⬅️ Panel", "pnl_home") };
    const lines = ["📜 <b>So'nggi e'lonlar</b>\n"];
    const buttons = [];
    for (const j of jobs) {
      const when = j.started_at || j.scheduled_at || j.created_ms;
      const ack = j.ack ? ` · ✅ ${this.db.ackCount(j.id)}` : "";
      lines.push(`${STATUS_ICON[j.status] || "•"} <b>#${j.id}</b> · ${when ? formatShort(when) : esc(j.created_at)} · ` +
        `${esc(j.target)}\n      📨 ${j.success}/${j.total}${ack}`);
      buttons.push(btn(`🔎 #${j.id}`, `bh_${j.id}`));
    }
    const rows = [];
    for (let i = 0; i < buttons.length; i += 3) rows.push(buttons.slice(i, i + 3));
    rows.push([btn("⬅️ Panel", "pnl_home")]);
    return { text: lines.join("\n"), markup: { inline_keyboard: rows } };
  }

  async cmdHistory(msg) {
    const uid = msg.from.id;
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, "Sizda bu buyruq uchun huquq yo'q.");
    const v = this.historyView(admin);
    return this.send(uid, v.text, v.markup);
  }

  jobView(job) {
    const statusText = {
      scheduled: `⏰ Rejalashtirilgan: ${formatTime(job.scheduled_at)}`,
      running: "⏳ Yuborilmoqda",
      done: "✅ Yuborilgan",
      recalling: "🗑 O'chirilmoqda",
      recalled: "🗑 Barchadan o'chirilgan",
      cancelled: "❌ Bekor qilingan",
    }[job.status] || job.status;
    const lines = [`<b>E'lon #${job.id}</b> · ${statusText}`, `Kimga: <b>${esc(job.target)}</b>`];
    if (job.started_at) lines.push(`🗓 Yuborilgan: ${formatTime(job.started_at)}`);
    if (job.status !== "scheduled" && job.status !== "cancelled") {
      lines.push("", `📨 Yetib bordi: <b>${job.success}</b> / ${job.total}`);
      lines.push(`🚫 Botni bloklagan: <b>${job.blocked}</b>`);
      if (job.failed) lines.push(`⚠️ Xatolik: <b>${job.failed}</b>`);
      if (job.ack) {
        const acks = this.db.ackCount(job.id);
        lines.push(`👀 «Tanishdim» bosganlar: <b>${acks}</b> (${percent(acks, job.success)}%)`);
      }
      if (job.recalled_count) lines.push(`🗑 O'chirildi: <b>${job.recalled_count}</b> ta chatdan`);
    }
    if (job.silent) lines.push("🔕 Ovozsiz yuborilgan");
    const canRecall = job.status === "done" && job.success > 0 && job.started_at &&
      this.now() - job.started_at < RECALL_WINDOW_MS;
    const markup = column([
      btn("🔄 Yangilash", `bh_${job.id}`),
      canRecall ? btn("🗑 Barchadan o'chirish", `br_${job.id}`) : null,
      job.status === "scheduled" ? btn("❌ Rejani bekor qilish", `sc_cancel_${job.id}`) : null,
      btn("⬅️ Tarix", "pnl_hist"),
    ]);
    return { text: lines.join("\n"), markup };
  }

  scheduledView(admin) {
    const jobs = this.db.scheduledList(this.scopeOf(admin));
    if (!jobs.length) {
      return { text: "⏰ Rejalashtirilgan e'lonlar yo'q.", markup: single("⬅️ Panel", "pnl_home") };
    }
    const lines = ["⏰ <b>Rejalashtirilgan e'lonlar</b>\n"];
    const buttons = [];
    for (const j of jobs) {
      lines.push(`<b>#${j.id}</b> · ${formatTime(j.scheduled_at)}\n      ${esc(j.target)}`);
      buttons.push(btn(`❌ #${j.id} ni bekor qilish`, `sc_cancel_${j.id}`));
    }
    buttons.push(btn("⬅️ Panel", "pnl_home"));
    return { text: lines.join("\n"), markup: column(buttons) };
  }

  async cmdScheduled(msg) {
    const uid = msg.from.id;
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, "Sizda bu buyruq uchun huquq yo'q.");
    const v = this.scheduledView(admin);
    return this.send(uid, v.text, v.markup);
  }

  // ----------------------------- adminlarni boshqarish ----------------------

  async cmdAddAdmin(msg, args) {
    const uid = msg.from.id;
    if (!this.isSuper(uid)) return this.send(uid, "Sizda bu buyruq uchun huquq yo'q.");
    this.db.clearState(uid);
    if (args) return this.askAdminRole(msg, args);
    this.db.setState(uid, "adm_wait_user");
    return this.send(uid, ADD_ADMIN_PROMPT, single("❌ Bekor qilish", "adm_cancel"));
  }

  adminsView(viewerId) {
    const lines = ["👥 <b>Adminlar ro'yxati</b>\n"];
    const buttons = [];
    this.db.listAdmins().forEach((a, i) => {
      const n = i + 1;
      const role = a.role === "super_admin" ? "⭐️ Super admin" : `🏛 ${esc(a.faculty)}`;
      lines.push(`${n}. ${role} — ${userLabel(a.full_name, a.username, a.user_id)}`);
      if (a.user_id !== this.superId && a.user_id !== viewerId) {
        buttons.push(btn(`🗑 ${n}-adminni olib tashlash`, `adm_del_${a.user_id}`));
      }
    });
    buttons.push(btn("➕ Admin qo'shish", "adm_add"));
    buttons.push(btn("⬅️ Panel", "pnl_home"));
    return { text: lines.join("\n"), markup: column(buttons) };
  }

  async cmdAdmins(msg) {
    const uid = msg.from.id;
    if (!this.isSuper(uid)) return this.send(uid, "Sizda bu buyruq uchun huquq yo'q.");
    const v = this.adminsView(uid);
    return this.send(uid, v.text, v.markup);
  }

  async removeAdmin(targetId, actorId) {
    if (targetId === this.superId) return "Asosiy super adminni olib tashlab bo'lmaydi.";
    if (targetId === actorId) return "O'zingizni adminlikdan olib tashlay olmaysiz.";
    if (!this.db.getAdmin(targetId)) return "Bu foydalanuvchi admin emas.";
    this.db.removeAdmin(targetId);
    await this.refreshCommands(targetId);
    return `✅ <code>${targetId}</code> adminlikdan olib tashlandi.`;
  }

  async cmdRemoveAdmin(msg, args) {
    const uid = msg.from.id;
    if (!this.isSuper(uid)) return this.send(uid, "Sizda bu buyruq uchun huquq yo'q.");
    if (!args) {
      return this.send(uid,
        "Foydalanish: <code>/removeadmin 123456789</code> yoki <code>/removeadmin @username</code>\n" +
        "Yoki /admins ro'yxatidagi tugmalardan foydalaning.");
    }
    const target = this.db.findUserId(args);
    if (target == null) return this.send(uid, "Foydalanuvchi topilmadi.");
    return this.send(uid, await this.removeAdmin(target, uid));
  }

  async askAdminRole(msg, raw) {
    const uid = msg.from.id;
    const newId = this.db.findUserId(raw);
    if (newId == null) {
      return this.send(uid,
        "Foydalanuvchi topilmadi. ID raqam yuboring yoki foydalanuvchi avval botda /start bosgan bo'lishi kerak.");
    }
    if (newId === this.superId) {
      this.db.clearState(uid);
      return this.send(uid, "Bu asosiy super admin, uning huquqini o'zgartirib bo'lmaydi.");
    }
    this.db.setState(uid, "adm_role", { new_admin_id: newId });
    const user = this.db.getUser(newId);
    const current = this.db.getAdmin(newId);
    const currentText = current
      ? "\nHozirgi rol: " + (current.role === "super_admin" ? "super admin" : `${esc(current.faculty)} admini`)
      : "";
    return this.send(uid,
      `Foydalanuvchi: ${userLabel(user?.full_name, user?.username, newId)}${currentText}\n\nRolni tanlang:`,
      column([
        btn("🏛 Fakultet admini", "adm_role_faculty"),
        btn("⭐️ Super admin", "adm_role_super"),
        btn("❌ Bekor qilish", "adm_cancel"),
      ]));
  }

  async notifyNewAdmin(userId, roleText) {
    const r = await this.send(userId,
      `Sizga <b>${esc(roleText)}</b> huquqi berildi.\nAdmin panel: /admin`,
      mainKeyboard(true));
    return r !== null;
  }

  // ----------------------------- e'lon menyusi ------------------------------

  broadcastMenu(admin) {
    const b = [];
    if (admin.role === "super_admin") {
      b.push(btn("📢 Barcha talabalarga", "bc_target_all"));
      b.push(btn("🏛 Fakultet bo'yicha", "bc_target_faculty"));
      b.push(btn("🎯 Yo'nalish bo'yicha", "bc_target_specialty"));
    } else if (admin.role === "faculty_admin" && FACULTIES[admin.faculty]) {
      b.push(btn(`🏛 Butun ${admin.faculty}ga`, "bc_own_fac"));
      b.push(btn("🎯 Aniq bir yo'nalishga", "bc_own_spec"));
    }
    b.push(btn("❌ Bekor qilish", "bc_cancel"));
    return column(b);
  }

  menuTitle(admin) {
    if (admin.role === "super_admin") return "📨 <b>Yangi e'lon.</b> Kimlarga yuboramiz?";
    return `📨 <b>Yangi e'lon</b> · ${esc(admin.faculty)}. Kimlarga yuboramiz?`;
  }

  askCourse(uid, E, audience) {
    this.db.setState(uid, "bc_course", { audience });
    return E(`${esc(describeAudience(audience))}\n\nQaysi <b>kurs</b> talabalariga?`,
      coursesKb("bc_course_", "bc_back_main", true));
  }

  askForMessage(uid, E, audience) {
    this.db.setState(uid, "bc_wait_msg", { audience });
    return E(
      `<b>${esc(describeAudience(audience))}</b> uchun e'lonni yuboring.\n\n` +
      "<i>Matn, rasm, albom, video, fayl, ovozli xabar — istalgan turdagi xabar. " +
      "Yuborishdan oldin ko'rib chiqish va sozlash bo'ladi.</i>",
      single("⬅️ Orqaga", "bc_back_main"));
  }

  previewView(data) {
    const n = this.db.countAudience(data.audience);
    const target = esc(describeAudience(data.audience));
    if (!n) {
      return {
        text: `⚠️ <b>${target}</b> bo'yicha hali ro'yxatdan o'tgan talabalar yo'q.\n` +
          "Boshqa auditoriyani tanlang yoki e'lonni keyinroq rejalashtiring.",
        markup: column([
          btn("⏰ Keyinroq yuborish", "bc_schedule"),
          btn("⬅️ Boshqa auditoriya", "bc_back_main"),
          btn("❌ Bekor qilish", "bc_cancel"),
        ]),
      };
    }
    const isAlbum = data.src_message_ids.length > 1;
    const ackLabel = isAlbum ? "👀 «Tanishdim» tugmasi: albom uchun mavjud emas"
      : `👀 «Tanishdim» tugmasi: ${data.ack ? "✅ yoqilgan" : "❌ o'chirilgan"}`;
    return {
      text: "👆 Yuqoridagi xabar quyidagi auditoriyaga yuboriladi:\n\n" +
        `<b>${target}</b>\n👥 Qabul qiluvchilar: <b>${n}</b> ta talaba\n\n` +
        `🔔 Ovoz: ${data.silent ? "🔕 ovozsiz" : "🔔 oddiy"}\n${ackLabel}`,
      markup: column([
        btn(`✅ Hozir yuborish (${n} ta)`, "bc_send"),
        btn("⏰ Keyinroq yuborish", "bc_schedule"),
        btn(data.silent ? "🔔 Ovozni yoqish" : "🔕 Ovozsiz yuborish", "bc_t_silent"),
        isAlbum ? null : btn(data.ack ? "👀 «Tanishdim»ni o'chirish" : "👀 «Tanishdim»ni yoqish", "bc_t_ack"),
        btn("✏️ Boshqa xabar", "bc_edit"),
        btn("❌ Bekor qilish", "bc_cancel"),
      ]),
    };
  }

  async receiveBroadcastMessage(msg) {
    const uid = msg.from.id;
    if (!this.db.getAdmin(uid)) {
      this.db.clearState(uid);
      return this.send(uid, "Sizda e'lon yuborish huquqi yo'q.");
    }
    if (msg.text?.startsWith("/")) {
      return this.send(uid, "Buyruqlar e'lon sifatida yuborilmaydi. E'lon xabarini yuboring yoki /cancel bosing.");
    }
    if (msg.media_group_id) {
      // Albom bir nechta alohida update bo'lib keladi — alarm orqali yig'amiz
      this.db.addAlbumPart(msg.media_group_id, msg.chat.id, uid, msg.message_id, this.now());
      return this.ensureAlarm(this.now() + ALBUM_WAIT_MS);
    }
    return this.showPreview(uid, msg.chat.id, [msg.message_id]);
  }

  async showPreview(uid, chatId, messageIds) {
    this.db.patchState(uid, "bc_confirm", {
      src_chat_id: chatId, src_message_ids: messageIds, silent: false, ack: messageIds.length === 1,
    });
    const v = this.previewView(this.db.getState(uid).data);
    return this.send(chatId, v.text, v.markup);
  }

  async receiveScheduleTime(msg, st) {
    const uid = msg.from.id;
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.db.clearState(uid);
    const r = parseScheduleTime(msg.text || "", this.now());
    if (!r.ok) {
      const why = {
        format: "Formatni tushunmadim. Masalan: <code>14:30</code> yoki <code>25.12 09:00</code>",
        past: "Bu vaqt o'tib ketgan. Kelajakdagi vaqtni kiriting.",
        far: "30 kundan uzoq muddatga rejalashtirib bo'lmaydi.",
      }[r.error];
      return this.send(uid, `⚠️ ${why}\n<i>Bekor qilish: /cancel</i>`);
    }
    const d = st.data;
    if (!canTarget(admin, d.audience)) {
      this.db.clearState(uid);
      return this.send(uid, "⛔️ Bu auditoriyaga e'lon yuborish huquqingiz yo'q.");
    }
    const id = this.db.createJob({
      adminId: uid, audience: d.audience, target: describeAudience(d.audience),
      srcChatId: d.src_chat_id, srcMessageIds: d.src_message_ids,
      silent: d.silent, ack: d.ack && d.src_message_ids.length === 1,
      scheduledAt: r.at, status: "scheduled", now: this.now(),
    });
    this.db.clearState(uid);
    await this.ensureAlarm(r.at);
    return this.send(uid,
      `✅ <b>E'lon #${id} rejalashtirildi</b>\n🗓 ${formatTime(r.at)} (Toshkent vaqti)\n` +
      `Kimga: <b>${esc(describeAudience(d.audience))}</b>\n\n` +
      "<i>Yuborilganda hisobot shu yerga keladi. Ro'yxat: /scheduled</i>",
      column([btn("❌ Bekor qilish", `sc_cancel_${id}`)]));
  }

  async sendNow(cb, st, E) {
    const uid = cb.from.id;
    const admin = this.db.getAdmin(uid);
    const d = st.data;
    this.db.clearState(uid); // ikki marta bosishdan himoya
    if (!canTarget(admin, d.audience)) {
      await this.answer(cb, "Ruxsat yo'q", true);
      return E("⛔️ Bu auditoriyaga e'lon yuborish huquqingiz yo'q.");
    }
    await this.answer(cb);
    if (!this.db.countAudience(d.audience)) {
      return E("Tanlangan auditoriyada ro'yxatdan o'tgan talabalar topilmadi.");
    }
    const id = this.db.createJob({
      adminId: uid, audience: d.audience, target: describeAudience(d.audience),
      srcChatId: d.src_chat_id, srcMessageIds: d.src_message_ids,
      silent: d.silent, ack: d.ack && d.src_message_ids.length === 1,
      scheduledAt: null, status: "pending", now: this.now(),
    });
    const total = this.db.startJob(this.db.getJob(id), cb.message.chat.id, cb.message.message_id, this.now());
    await E(`⏳ E'lon #${id} yuborilmoqda: 0 / ${total}`);
    return this.ensureAlarm(this.now());
  }

  // ============================ tugmalar ====================================

  async onCallback(cb) {
    const uid = cb.from.id;
    const data = cb.data || "";
    const msg = cb.message;
    if (!msg) return this.answer(cb);
    const E = (text, markup) => this.edit(msg.chat.id, msg.message_id, text, markup);
    const st = this.db.getState(uid);
    const noAccess = () => this.answer(cb, "Ruxsat yo'q", true);
    const outdated = (cmd) => this.answer(cb, `Ro'yxat yangilangan. ${cmd} ni qayta bosing.`, true);

    // --- "Tanishdim" (talabalar) ---
    if (data.startsWith("ack_")) {
      if (data === "ack_done") return this.answer(cb, "✅ Siz bu e'lon bilan tanishgansiz");
      const jobId = idFrom(data, "ack_");
      if (jobId == null) return this.answer(cb);
      const fresh = this.db.addAck(jobId, uid, this.now());
      await this.answer(cb, fresh ? "Rahmat! ✅ Belgilandi" : "✅ Siz bu e'lon bilan tanishgansiz");
      return this.api.safe("editMessageReplyMarkup", {
        chat_id: msg.chat.id, message_id: msg.message_id,
        reply_markup: single("✅ Tanishdingiz", "ack_done"),
      });
    }

    // --- ro'yxatdan o'tish ---
    if (data === "reg_change") {
      await this.answer(cb);
      this.db.setState(uid, "reg_fac");
      return E("<b>Fakultetingizni</b> tanlang:", facultiesKb("reg_fac_"));
    }
    if ((st.state === "reg_spec" || st.state === "reg_course") && data === "reg_back_fac") {
      await this.answer(cb);
      this.db.setState(uid, "reg_fac");
      return E("<b>Fakultetingizni</b> qaytadan tanlang:", facultiesKb("reg_fac_"));
    }
    if (st.state === "reg_fac" && data.startsWith("reg_fac_")) {
      const faculty = pick(FACULTY_NAMES, data, "reg_fac_");
      if (!faculty) return outdated("/start");
      await this.answer(cb);
      this.db.setState(uid, "reg_spec", { faculty });
      return E(`🏛 Fakultet: <b>${esc(faculty)}</b>\n\n<b>Yo'nalishingizni</b> tanlang:`,
        specialtiesKb(faculty, "reg_spec_", "reg_back_fac"));
    }
    if (st.state === "reg_course" && data === "reg_back_spec") {
      const faculty = st.data.faculty;
      if (!FACULTIES[faculty]) return outdated("/start");
      await this.answer(cb);
      this.db.setState(uid, "reg_spec", { faculty });
      return E(`🏛 Fakultet: <b>${esc(faculty)}</b>\n\n<b>Yo'nalishingizni</b> tanlang:`,
        specialtiesKb(faculty, "reg_spec_", "reg_back_fac"));
    }
    if (st.state === "reg_spec" && data.startsWith("reg_spec_")) {
      const faculty = st.data.faculty;
      const specialty = pick(FACULTIES[faculty] || [], data, "reg_spec_");
      if (!specialty) return outdated("/start");
      await this.answer(cb);
      this.db.setState(uid, "reg_course", { faculty, specialty });
      return E(`🏛 ${esc(faculty)}\n📚 ${esc(specialty)}\n\n<b>Kursingizni</b> tanlang:`,
        coursesKb("reg_course_", "reg_back_spec"));
    }
    if (st.state === "reg_course" && data.startsWith("reg_course_")) {
      const { faculty, specialty } = st.data;
      const course = pick(COURSES, data, "reg_course_");
      if (!course || !FACULTIES[faculty]?.includes(specialty)) return outdated("/start");
      await this.answer(cb);
      this.db.saveUser(cb.from, fullName(cb.from), faculty, specialty, course);
      this.db.clearState(uid);
      await E("✅ <b>Muvaffaqiyatli ro'yxatdan o'tdingiz!</b>\n\n" +
        profileText({ faculty, specialty, course }) +
        "\n\n<i>Endi sizga tegishli e'lonlar shu yerga keladi.</i>");
      return this.send(uid, "Asosiy menyu 👇", mainKeyboard(!!this.db.getAdmin(uid)));
    }

    // --- admin panel ---
    if (data.startsWith("pnl_")) {
      const admin = this.db.getAdmin(uid);
      if (!admin) return noAccess();
      await this.answer(cb, data === "pnl_export" ? "Fayl tayyorlanmoqda..." : undefined);
      switch (data) {
        case "pnl_home": { this.db.clearState(uid); const v = this.panelView(admin); return E(v.text, v.markup); }
        case "pnl_new": this.db.setState(uid, "bc_type"); return E(this.menuTitle(admin), this.broadcastMenu(admin));
        case "pnl_sched": { const v = this.scheduledView(admin); return E(v.text, v.markup); }
        case "pnl_hist": { const v = this.historyView(admin); return E(v.text, v.markup); }
        case "pnl_stats": return E(this.statsView(admin), single("⬅️ Panel", "pnl_home"));
        case "pnl_export": return this.exportCsv(uid, admin);
        case "pnl_admins": {
          if (admin.role !== "super_admin") return null;
          const v = this.adminsView(uid);
          return E(v.text, v.markup);
        }
        default: return null;
      }
    }

    // --- e'lon: auditoriya ---
    if (data === "bc_cancel") {
      await this.answer(cb, "Bekor qilindi");
      this.db.clearState(uid);
      return E("❌ E'lon yuborish bekor qilindi.");
    }
    if (data === "bc_back_main") {
      const admin = this.db.getAdmin(uid);
      if (!admin) return noAccess();
      await this.answer(cb);
      this.db.setState(uid, "bc_type");
      return E(this.menuTitle(admin), this.broadcastMenu(admin));
    }
    if (st.state === "bc_type" && (SUPER_TARGETS.has(data) || OWN_TARGETS.has(data))) {
      const admin = this.db.getAdmin(uid);
      const isSuper = admin?.role === "super_admin";
      if (!admin || SUPER_TARGETS.has(data) !== isSuper) return noAccess();
      await this.answer(cb);
      if (data === "bc_target_all") return this.askCourse(uid, E, { type: "all" });
      if (data === "bc_own_fac") return this.askCourse(uid, E, { type: "faculty", faculty: admin.faculty });
      if (data === "bc_own_spec") {
        this.db.setState(uid, "bc_spec", { faculty: admin.faculty });
        return E("<b>Yo'nalishni</b> tanlang:", specialtiesKb(admin.faculty, "bc_spec_", "bc_back_main"));
      }
      const mode = data === "bc_target_faculty" ? "faculty_only" : "specialty_step";
      this.db.setState(uid, "bc_fac", { select_mode: mode });
      return E(mode === "faculty_only" ? "Qaysi <b>fakultetga</b>?" : "Avval yo'nalish tegishli <b>fakultetni</b> tanlang:",
        facultiesKb("bc_fac_", "bc_back_main"));
    }
    if (st.state === "bc_fac" && data.startsWith("bc_fac_")) {
      if (!this.isSuper(uid)) return noAccess();
      const faculty = pick(FACULTY_NAMES, data, "bc_fac_");
      if (!faculty) return outdated("/broadcast");
      await this.answer(cb);
      if (st.data.select_mode === "specialty_step") {
        this.db.setState(uid, "bc_spec", { faculty });
        return E(`🏛 <b>${esc(faculty)}</b>\n<b>Yo'nalishni</b> tanlang:`,
          specialtiesKb(faculty, "bc_spec_", "bc_back_main"));
      }
      return this.askCourse(uid, E, { type: "faculty", faculty });
    }
    if (st.state === "bc_spec" && data.startsWith("bc_spec_")) {
      const faculty = st.data.faculty;
      const specialty = pick(FACULTIES[faculty] || [], data, "bc_spec_");
      if (!specialty) return outdated("/broadcast");
      await this.answer(cb);
      return this.askCourse(uid, E, { type: "specialty", faculty, specialty });
    }
    if (st.state === "bc_course" && data.startsWith("bc_course_")) {
      const course = data === "bc_course_all" ? null : pick(COURSES, data, "bc_course_");
      if (data !== "bc_course_all" && !course) return outdated("/broadcast");
      await this.answer(cb);
      return this.askForMessage(uid, E, { ...st.data.audience, course });
    }

    // --- e'lon: ko'rib chiqish va yuborish ---
    if (st.state === "bc_confirm" && (data === "bc_t_silent" || data === "bc_t_ack")) {
      await this.answer(cb);
      const key = data === "bc_t_silent" ? "silent" : "ack";
      if (key === "ack" && st.data.src_message_ids.length > 1) return null;
      this.db.patchState(uid, null, { [key]: !st.data[key] });
      const v = this.previewView(this.db.getState(uid).data);
      return E(v.text, v.markup);
    }
    if (st.state === "bc_confirm" && data === "bc_edit") {
      await this.answer(cb);
      this.db.patchState(uid, "bc_wait_msg", {});
      return E("✏️ Yangi e'lon xabarini yuboring:", single("⬅️ Orqaga", "bc_back_main"));
    }
    if (st.state === "bc_confirm" && data === "bc_send") return this.sendNow(cb, st, E);
    if (st.state === "bc_confirm" && data === "bc_schedule") {
      await this.answer(cb);
      this.db.patchState(uid, "bc_sched_wait", {});
      return E(SCHEDULE_PROMPT, single("⬅️ Orqaga", "bc_preview"));
    }
    if (st.state === "bc_sched_wait" && data === "bc_preview") {
      await this.answer(cb);
      this.db.patchState(uid, "bc_confirm", {});
      const v = this.previewView(this.db.getState(uid).data);
      return E(v.text, v.markup);
    }

    // --- tarix, qaytarib olish, rejalar ---
    if (data.startsWith("bh_") || data.startsWith("br_") || data.startsWith("bry_") || data.startsWith("sc_cancel_")) {
      return this.onJobCallback(cb, data, E);
    }

    // --- adminlar ---
    if (data === "adm_cancel") {
      await this.answer(cb, "Bekor qilindi");
      this.db.clearState(uid);
      return E("❌ Admin qo'shish bekor qilindi.");
    }
    if (data === "adm_add") {
      if (!this.isSuper(uid)) return noAccess();
      await this.answer(cb);
      this.db.setState(uid, "adm_wait_user");
      return E(ADD_ADMIN_PROMPT, single("❌ Bekor qilish", "adm_cancel"));
    }
    if (st.state === "adm_role" && (data === "adm_role_faculty" || data === "adm_role_super")) {
      if (!this.isSuper(uid)) return noAccess();
      await this.answer(cb);
      const newId = st.data.new_admin_id;
      if (data === "adm_role_super") {
        this.db.addAdmin(newId, "super_admin", null);
        this.db.clearState(uid);
        await this.refreshCommands(newId);
        const ok = await this.notifyNewAdmin(newId, "super admin");
        return E(`✅ <code>${newId}</code> endi <b>super admin</b>.` +
          (ok ? "" : "\n\n⚠️ Foydalanuvchiga xabar yuborilmadi (u botni hali ishga tushirmagan)."));
      }
      this.db.patchState(uid, "adm_fac", {});
      return E("Qaysi fakultet admini bo'ladi?", facultiesKb("adm_fac_", "adm_cancel", "❌ Bekor qilish"));
    }
    if (st.state === "adm_fac" && data.startsWith("adm_fac_")) {
      if (!this.isSuper(uid)) return noAccess();
      const faculty = pick(FACULTY_NAMES, data, "adm_fac_");
      if (!faculty) return outdated("/addadmin");
      await this.answer(cb);
      const newId = st.data.new_admin_id;
      this.db.addAdmin(newId, "faculty_admin", faculty);
      this.db.clearState(uid);
      await this.refreshCommands(newId);
      const ok = await this.notifyNewAdmin(newId, `${faculty} admini`);
      return E(`✅ <code>${newId}</code> endi <b>${esc(faculty)}</b> admini.` +
        (ok ? "" : "\n\n⚠️ Foydalanuvchiga xabar yuborilmadi (u botni hali ishga tushirmagan)."));
    }
    if (data.startsWith("adm_del_")) {
      if (!this.isSuper(uid)) return noAccess();
      const target = idFrom(data, "adm_del_");
      if (target == null) return this.answer(cb);
      const result = await this.removeAdmin(target, uid);
      await this.answer(cb, result.replace(/<\/?code>/g, ""), true);
      const v = this.adminsView(uid);
      return E(v.text, v.markup);
    }

    return this.answer(cb, "Sessiya eskirgan. /start yoki /admin buyrug'ini qayta bosing.", true);
  }

  async onJobCallback(cb, data, E) {
    const uid = cb.from.id;
    const admin = this.db.getAdmin(uid);
    const prefix = ["bry_", "bh_", "br_", "sc_cancel_"].find((p) => data.startsWith(p));
    const job = this.db.getJob(idFrom(data, prefix));
    if (!admin || !this.jobVisible(admin, job)) return this.answer(cb, "Ruxsat yo'q", true);

    if (prefix === "bh_") {
      await this.answer(cb);
      const v = this.jobView(job);
      return E(v.text, v.markup);
    }
    if (prefix === "sc_cancel_") {
      if (job.status !== "scheduled") return this.answer(cb, "Bu e'lon allaqachon yuborilgan yoki bekor qilingan.", true);
      this.db.setJobStatus(job.id, "cancelled");
      await this.answer(cb, `#${job.id} bekor qilindi`);
      return E(`❌ Rejalashtirilgan e'lon #${job.id} bekor qilindi.`, single("⬅️ Panel", "pnl_home"));
    }
    const canRecall = job.status === "done" && job.started_at && this.now() - job.started_at < RECALL_WINDOW_MS;
    if (!canRecall) return this.answer(cb, "Bu e'lonni endi o'chirib bo'lmaydi (48 soatdan oshgan yoki yakunlanmagan).", true);
    if (prefix === "br_") {
      await this.answer(cb);
      return E(`🗑 <b>E'lon #${job.id}</b> ${job.success} ta talabaning chatidan o'chiriladi.\n` +
        "Bu amalni qaytarib bo'lmaydi. Davom etamizmi?",
      column([btn("🗑 Ha, o'chirish", `bry_${job.id}`), btn("⬅️ Yo'q", `bh_${job.id}`)]));
    }
    // bry_ — tasdiqlandi
    const n = this.db.startRecall(job.id, cb.message.chat.id, cb.message.message_id);
    await this.answer(cb);
    await E(`🗑 E'lon #${job.id} o'chirilmoqda: 0 / ${n}`);
    return this.ensureAlarm(this.now());
  }

  // ============================ fon ishlari (alarm) =========================

  async tick() {
    const now = this.now();
    try {
      await this.flushAlbums(now);
      await this.activateScheduled(now);
      if (now >= this.retryAt) {
        const running = this.db.runningJob();
        if (running) await this.processChunk(running);
        else {
          const recalling = this.db.recallingJob();
          if (recalling) await this.processRecallChunk(recalling);
        }
      }
    } catch (e) {
      console.error("[tick] xato:", e?.stack || e);
    }
    await this.scheduleNext();
  }

  async scheduleNext() {
    const now = this.now();
    const candidates = [];
    if (this.db.runningJob() || this.db.recallingJob()) candidates.push(Math.max(now + TICK_MS, this.retryAt));
    const sched = this.db.nextScheduledAt();
    if (sched !== null) candidates.push(Math.max(sched, now + 200));
    for (const g of this.db.albumGroups()) candidates.push(Math.max(g.last + ALBUM_WAIT_MS, now + 200));
    if (candidates.length) await this.alarms.set(Math.min(...candidates));
  }

  async flushAlbums(now) {
    for (const g of this.db.albumGroups()) {
      if (g.last > now - ALBUM_WAIT_MS + 100) continue;
      const ids = this.db.takeAlbum(g.group_id);
      if (this.db.getState(g.admin_id).state === "bc_wait_msg") {
        await this.showPreview(g.admin_id, g.chat_id, ids.slice(0, 10));
      }
    }
  }

  async activateScheduled(now) {
    for (const job of this.db.dueScheduled(now)) {
      const admin = this.db.getAdmin(job.admin_id);
      if (!canTarget(admin, jobAudience(job))) {
        this.db.setJobStatus(job.id, "cancelled");
        await this.send(job.admin_id, `❌ Rejalashtirilgan e'lon #${job.id} bekor qilindi: huquqingiz o'zgargan.`);
        continue;
      }
      const status = await this.send(job.admin_id, `⏳ Rejalashtirilgan e'lon #${job.id} yuborilmoqda...`);
      const total = this.db.startJob(job, job.admin_id, status?.message_id ?? null, now);
      if (!total) await this.finishJob(job.id);
    }
  }

  async deliver(job, userId, ids) {
    const extra = { disable_notification: !!job.silent };
    try {
      if (ids.length === 1) {
        const r = await this.api.call("copyMessage", {
          chat_id: userId, from_chat_id: job.src_chat_id, message_id: ids[0], ...extra,
          reply_markup: job.ack ? single("✅ Tanishdim", `ack_${job.id}`) : undefined,
        });
        return { status: "ok", messageIds: [r.message_id] };
      }
      const r = await this.api.call("copyMessages", {
        chat_id: userId, from_chat_id: job.src_chat_id, message_ids: ids, ...extra,
      });
      return { status: "ok", messageIds: r.map((m) => m.message_id) };
    } catch (e) {
      if (e.code === 429) return { status: "retry", after: e.retryAfter || 5 };
      if (e.code === 403) return { status: "blocked" };
      if (e.code === 400 && /chat not found|user is deactivated/i.test(e.message)) return { status: "blocked" };
      console.log("[deliver]", userId, e.message);
      return { status: "failed" };
    }
  }

  async processChunk(job) {
    const users = this.db.queueChunk(job.id, CHUNK_SIZE);
    if (!users.length) return this.finishJob(job.id);
    const ids = JSON.parse(job.src_message_ids);
    const results = await Promise.all(users.map((u) => this.deliver(job, u, ids)));
    const c = { ok: 0, blocked: 0, failed: 0 };
    let retryAfter = 0;
    results.forEach((res, i) => {
      const userId = users[i];
      if (res.status === "retry") {
        retryAfter = Math.max(retryAfter, res.after);
        return; // navbatda qoladi
      }
      this.db.dequeue(job.id, userId);
      c[res.status] += 1;
      if (res.status === "ok") this.db.addDelivery(job.id, userId, res.messageIds);
      if (res.status === "blocked") this.db.setUserActive(userId, false);
    });
    if (retryAfter) this.retryAt = this.now() + (retryAfter + 1) * 1000;
    this.db.addCounts(job.id, c);

    if (!this.db.queueLeft(job.id)) return this.finishJob(job.id);
    const prevDone = job.success + job.blocked + job.failed;
    const done = prevDone + c.ok + c.blocked + c.failed;
    if (job.status_message_id && Math.floor(done / 100) > Math.floor(prevDone / 100)) {
      await this.edit(job.status_chat_id, job.status_message_id, `⏳ E'lon #${job.id} yuborilmoqda: ${done} / ${job.total}`);
    }
    return null;
  }

  async finishJob(jobId) {
    this.db.setJobStatus(jobId, "done", { finished_at: this.now() });
    const j = this.db.getJob(jobId);
    let report =
      `✅ <b>E'lon #${j.id} yuborildi!</b>\n\n<b>${esc(j.target)}</b>\n` +
      `📨 Yetib bordi: <b>${j.success}</b>\n🚫 Botni bloklagan: <b>${j.blocked}</b>`;
    if (j.failed) report += `\n⚠️ Xatolik tufayli yetmadi: <b>${j.failed}</b>`;
    if (!j.total) report = `⚠️ E'lon #${j.id}: auditoriyada talabalar topilmadi, hech kimga yuborilmadi.`;
    const markup = column([
      j.ack && j.success ? btn("👀 Kim tanishdi — statistika", `bh_${j.id}`) : btn("🔎 Batafsil", `bh_${j.id}`),
    ]);
    if (j.status_message_id) await this.edit(j.status_chat_id, j.status_message_id, report, markup);
    else await this.send(j.admin_id, report, markup);
  }

  async processRecallChunk(job) {
    const items = this.db.recallChunk(job.id, CHUNK_SIZE);
    if (!items.length) return this.finishRecall(job.id);
    const results = await Promise.all(items.map(async (it) => {
      try {
        await this.api.call("deleteMessages", { chat_id: it.userId, message_ids: it.messageIds });
        return { status: "ok" };
      } catch (e) {
        if (e.code === 429) return { status: "retry", after: e.retryAfter || 5 };
        return { status: "failed" };
      }
    }));
    let retryAfter = 0;
    results.forEach((r, i) => {
      if (r.status === "retry") retryAfter = Math.max(retryAfter, r.after);
      else this.db.recallDone(job.id, items[i].userId, r.status === "ok");
    });
    if (retryAfter) this.retryAt = this.now() + (retryAfter + 1) * 1000;
    if (!this.db.recallLeft(job.id)) return this.finishRecall(job.id);
    return null;
  }

  async finishRecall(jobId) {
    this.db.setJobStatus(jobId, "recalled", { recalled_at: this.now() });
    const j = this.db.getJob(jobId);
    const text = `🗑 <b>E'lon #${j.id}</b> ${j.recalled_count} ta talabaning chatidan o'chirildi.`;
    if (j.recall_message_id) await this.edit(j.recall_chat_id, j.recall_message_id, text, single("⬅️ Tarix", "pnl_hist"));
    else await this.send(j.admin_id, text);
  }
}
