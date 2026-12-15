// Bot mantig'i. Platformadan mustaqil: db, Telegram API va alarm tashqaridan beriladi,
// shuning uchun to'liq oqimlarni Node'da testlash mumkin (test/ papkasiga qarang).
import {
  FACULTIES, FACULTY_NAMES, COURSES, CHUNK_SIZE, ALBUM_WAIT_MS, TICK_MS, RECALL_WINDOW_MS,
  QUESTION_COOLDOWN_MS, QUESTION_MAX_LEN, ARCHIVE_LIMIT, ARCHIVE_DAYS, HISTORY_LIMIT, ALLOWED_UPDATES, WELCOME_NEWS_LIMIT,
  SUPPORT_USERNAMES, TOPICS, MANDATORY_TOPIC,
} from "./config.js";
import {
  esc, fullName, btn, column, single, pick, idFrom, parseCommand, describeAudience, audienceMatches,
  canTarget, formatTime, formatShort, parseScheduleTime, toCsv, percent, topicLabel,
} from "./utils.js";
import { t, normLang, LANGS, LANG_NAMES, DEFAULT_LANG, courseLabel, MENU_ACTIONS, commandsFor } from "./i18n.js";
import { jobAudience } from "./db.js";
import { withColoredButtons } from "./colors.js";
import { buildXlsx, XLSX_MIME } from "./xlsx.js";

const LANG_LABELS = { uz: "O'zbekcha", ru: "Русский", en: "English" };
/** SQLite CURRENT_TIMESTAMP ("YYYY-MM-DD HH:MM:SS", UTC) → millisekund. */
const sqlUtcToMs = (s) => Date.parse(String(s).replace(" ", "T") + "Z");

const SUPER_TARGETS = new Set(["bc_target_all", "bc_target_faculty", "bc_target_specialty"]);
const OWN_TARGETS = new Set(["bc_own_fac", "bc_own_spec"]);
const SUPPORT_CONTACTS = SUPPORT_USERNAMES.map((u) => "@" + u).join(" · ");
const STATUS_ICON = { scheduled: "⏰", running: "⏳", done: "✅", recalling: "🗑", recalled: "🗑", cancelled: "❌" };

// ----------------------------- klaviaturalar --------------------------------

function facultiesKb(prefix, backData = null, backText = null) {
  const rows = FACULTY_NAMES.map((f, i) => [btn(f, prefix + i)]);
  if (backData) rows.push([btn(backText, backData)]);
  return { inline_keyboard: rows };
}

function specialtiesKb(faculty, prefix, backData, backText) {
  const rows = FACULTIES[faculty].map((s, i) => [btn(s, prefix + i)]);
  rows.push([btn(backText, backData)]);
  return { inline_keyboard: rows };
}

function coursesKb(lang, prefix, backData, withAll = false) {
  const rows = [];
  if (withAll) rows.push([btn(t(lang, "all_courses"), prefix + "all")]);
  const items = COURSES.map((c, i) => btn(courseLabel(lang, c), prefix + i));
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  rows.push([btn(t(lang, "back"), backData)]);
  return { inline_keyboard: rows };
}

function langKb() {
  return { inline_keyboard: [LANGS.map((l) => btn(LANG_NAMES[l], `lang_${l}`))] };
}

function mainKeyboard(lang, isAdmin) {
  const m = (k) => ({ text: t(lang, `menu.${k}`) });
  const rows = [[m("archive"), m("ask")], [m("profile"), m("support")]];
  rows.push(isAdmin ? [m("help"), m("admin")] : [m("help")]);
  return { keyboard: rows, resize_keyboard: true, is_persistent: true };
}

function topicsKb(lang, muted) {
  const rows = TOPICS.map((tp) => {
    const mark = tp === MANDATORY_TOPIC ? "🔒" : muted.includes(tp) ? "⬜️" : "✅";
    return [btn(`${mark} ${topicLabel(lang, tp)}`, `tp_t_${tp}`)];
  });
  rows.push([btn(t(lang, "topics.done"), "tp_done")]);
  return { inline_keyboard: rows };
}

function topicsSummary(lang, muted) {
  const on = TOPICS.filter((tp) => tp === MANDATORY_TOPIC || !muted.includes(tp));
  return on.length === TOPICS.length ? t(lang, "p.topics_all") : on.map((tp) => topicLabel(lang, tp)).join(", ");
}

function profileText(lang, u, muted = null) {
  const lines = [
    t(lang, "p.faculty", { v: esc(u.faculty || "—") }),
    t(lang, "p.specialty", { v: esc(u.specialty || "—") }),
    t(lang, "p.course", { v: esc(u.course ? courseLabel(lang, u.course) : "—") }),
  ];
  if (muted) lines.push(t(lang, "p.topics", { v: esc(topicsSummary(lang, muted)) }));
  return lines.join("\n");
}

function userLabel(name, username, id) {
  const parts = [];
  if (name) parts.push(esc(name));
  if (username) parts.push("@" + esc(username));
  if (id != null) parts.push(`<code>${id}</code>`);
  return parts.join(" ") || "—";
}

/** E'lon auditoriyasini o'quvchi tilida (eski yozuvlar uchun saqlangan matn). */
function jobTarget(lang, job) {
  return job.aud_type ? describeAudience(jobAudience(job), lang) : job.target;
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
    this.api = withColoredButtons(api); // barcha tugmalar rangli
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

  langOf(uid) {
    return normLang(this.db.getLang(uid));
  }

  /** Foydalanuvchi tilidagi tarjimon: const tr = this.tr(uid); tr("ask.sent", {id}) */
  tr(uid) {
    const lang = this.langOf(uid);
    const fn = (key, vars) => t(lang, key, vars);
    fn.lang = lang;
    return fn;
  }

  /** Har bir xabar ostidagi texnik yordam qatori (qabul qiluvchi tilida). */
  withFooter(chatId, text) {
    return `${text}\n\n<i>${t(this.langOf(chatId), "footer", { contacts: SUPPORT_CONTACTS })}</i>`;
  }

  send(chatId, text, markup, { footer = true } = {}) {
    return this.api.safe("sendMessage", {
      chat_id: chatId, text: footer ? this.withFooter(chatId, text) : text, parse_mode: "HTML", reply_markup: markup,
      link_preview_options: { is_disabled: true },
    });
  }

  edit(chatId, messageId, text, markup) {
    return this.api.safe("editMessageText", {
      chat_id: chatId, message_id: messageId, text: this.withFooter(chatId, text), parse_mode: "HTML", reply_markup: markup,
      link_preview_options: { is_disabled: true },
    });
  }

  answer(cb, text, alert = false) {
    return this.api.safe("answerCallbackQuery", { callback_query_id: cb.id, text, show_alert: alert });
  }

  isSuper(uid) {
    return this.db.getAdmin(uid)?.role === "super_admin";
  }

  scopeOf(admin) {
    return admin.role === "super_admin" ? null : admin.faculty;
  }

  jobVisible(admin, job) {
    if (!admin || !job) return false;
    if (admin.role === "super_admin") return true;
    return job.aud_type !== "all" && job.aud_faculty === admin.faculty;
  }

  roleText(lang, admin, plain = false) {
    if (admin.role === "super_admin") return t(lang, plain ? "role.super_plain" : "role.super");
    return t(lang, plain ? "role.faculty_plain" : "role.faculty", { faculty: esc(admin.faculty) });
  }

  async ensureAlarm(time) {
    const current = await this.alarms.get();
    if (current === null || current === undefined || current > time) await this.alarms.set(time);
  }

  async refreshCommands(userId) {
    const admin = this.db.getAdmin(userId);
    const scope = { type: "chat", chat_id: userId };
    if (!admin && !this.db.getLang(userId)) return this.api.safe("deleteMyCommands", { scope });
    return this.api.safe("setMyCommands", { commands: commandsFor(this.langOf(userId), admin?.role), scope });
  }

  async setup(origin) {
    await this.api.call("setWebhook", {
      url: `${origin}/webhook`,
      secret_token: this.env.WEBHOOK_SECRET,
      allowed_updates: ALLOWED_UPDATES,
    });
    // Buyruqlar, tavsif (/start dan oldin ko'rinadi) va "Bot haqida" — har bir til uchun
    for (const l of LANGS) {
      const lc = l === DEFAULT_LANG ? {} : { language_code: l };
      await this.api.call("setMyCommands", { commands: commandsFor(l), ...lc });
      await this.api.call("setMyDescription", { description: t(l, "bot.description", { contacts: SUPPORT_CONTACTS }), ...lc });
      await this.api.call("setMyShortDescription", { short_description: t(l, "bot.short"), ...lc });
    }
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
      const cb = update.callback_query;
      const chatId = update.message?.chat?.id ?? cb?.from?.id;
      if (!chatId) return;
      const tr = this.tr(chatId);
      if (cb) await this.answer(cb, tr("error_short"), true);
      else await this.send(chatId, tr("error"));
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
    const tr = this.tr(uid);

    const cmd = parseCommand(msg.text);
    if (cmd) {
      const h = this.commands[cmd.name];
      if (h) return h.call(this, msg, cmd.args);
    }

    const action = MENU_ACTIONS[msg.text];
    if (action) {
      this.db.clearState(uid);
      const h = {
        archive: this.cmdNews, ask: this.cmdAsk, profile: this.cmdMe, help: this.cmdHelp,
        admin: this.cmdAdmin, support: this.cmdSupport,
      }[action];
      return h.call(this, msg, "");
    }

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
    if (st.state) return this.send(uid, tr("press_buttons"));
    if (this.db.getUser(uid)) {
      return this.send(uid, tr("idle", { ask: tr("menu.ask") }), mainKeyboard(tr.lang, !!this.db.getAdmin(uid)));
    }
    return this.send(uid, tr("need_register"));
  }

  get commands() {
    return {
      start: this.cmdStart, help: this.cmdHelp, support: this.cmdSupport, me: this.cmdMe, cancel: this.cmdCancel, lang: this.cmdLang,
      news: this.cmdNews, topics: this.cmdTopics, ask: this.cmdAsk, leave: this.cmdLeave, admin: this.cmdAdmin, broadcast: this.cmdBroadcast,
      history: this.cmdHistory, scheduled: this.cmdScheduled, stats: this.cmdStats, export: this.cmdExport,
      addadmin: this.cmdAddAdmin, admins: this.cmdAdmins, removeadmin: this.cmdRemoveAdmin,
    };
  }

  // ============================ talaba buyruqlari ===========================

  async cmdStart(msg) {
    const from = msg.from;
    this.db.clearState(from.id);
    if (!this.db.getLang(from.id)) {
      this.db.setState(from.id, "lang_pick", { then: "start" });
      return this.send(from.id, t(DEFAULT_LANG, "lang.choose"), langKb());
    }
    return this.startFlow(from);
  }

  async startFlow(from) {
    const tr = this.tr(from.id);
    const name = esc(from.first_name);
    const user = this.db.getUser(from.id);
    const isAdmin = !!this.db.getAdmin(from.id);

    if (user && FACULTIES[user.faculty]?.includes(user.specialty)) {
      this.db.touchUser(from.id, from.username, fullName(from));
      if (!COURSES.includes(user.course)) {
        this.db.setState(from.id, "reg_course", { faculty: user.faculty, specialty: user.specialty });
        return this.send(from.id, tr("start.need_course", { name }), coursesKb(tr.lang, "reg_course_", "reg_back_spec"));
      }
      return this.send(from.id, tr("start.registered", { name, profile: profileText(tr.lang, user) }),
        mainKeyboard(tr.lang, isAdmin));
    }
    this.db.setState(from.id, "reg_fac");
    return this.send(from.id, tr("start.welcome", { name }), facultiesKb("reg_fac_"));
  }

  async cmdSupport(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const text = tr("support.text", {
      profile: tr("menu.profile"), archive: tr("menu.archive"), ask: tr("menu.ask"),
      contacts: SUPPORT_USERNAMES.map((u) => `• @${u}`).join("\n"),
    });
    const markup = {
      inline_keyboard: SUPPORT_USERNAMES.map((u) => [{ text: tr("support.write", { name: "@" + u }), url: `https://t.me/${u}` }]),
    };
    return this.send(uid, text, markup, { footer: false }); // kontaktlar matnning o'zida bor
  }

  async cmdLang(msg) {
    this.db.setState(msg.from.id, "lang_pick", { then: "profile" });
    return this.send(msg.from.id, t(DEFAULT_LANG, "lang.choose"), langKb());
  }

  async cmdHelp(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const admin = this.db.getAdmin(uid);
    let text = tr("help.user", { archive: tr("menu.archive"), ask: tr("menu.ask"), profile: tr("menu.profile") });
    if (admin) text += tr("help.admin");
    if (admin?.role === "super_admin") text += tr("help.super");
    return this.send(uid, text, mainKeyboard(tr.lang, !!admin));
  }

  async cmdMe(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const user = this.db.getUser(uid);
    if (!user) return this.send(uid, tr("not_registered"));
    return this.send(uid, `${tr("p.title")}\n\n${profileText(tr.lang, user, this.db.mutedTopics(uid))}`,
      column([
        btn(tr("btn.edit_profile"), "reg_change"),
        btn(tr("btn.topics"), "set_topics"),
        btn(tr("btn.change_lang"), "set_lang"),
        btn(tr("btn.leave"), "leave_ask"),
      ]));
  }

  /** Botdan chiqish: avval tasdiqlash so'raladi. */
  async cmdLeave(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    if (!this.db.getUser(uid)) return this.send(uid, tr("not_registered"));
    return this.send(uid, tr("leave.confirm"), this.leaveKb(tr));
  }

  leaveKb(tr) {
    return column([btn(tr("leave.yes"), "leave_yes"), btn(tr("leave.no"), "leave_no")]);
  }

  async cmdTopics(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    if (!this.db.getUser(uid)) return this.send(uid, tr("not_registered"));
    this.db.setState(uid, "topics");
    return this.send(uid, tr("topics.prompt"), topicsKb(tr.lang, this.db.mutedTopics(uid)));
  }

  async cmdCancel(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    if (!this.db.getState(uid).state) return this.send(uid, tr("nothing_to_cancel"));
    this.db.clearState(uid);
    return this.send(uid, tr("action_cancelled"), mainKeyboard(tr.lang, !!this.db.getAdmin(uid)));
  }

  async cmdNews(msg) {
    const uid = msg.from.id;
    if (!this.db.getUser(uid)) return this.send(uid, this.tr(uid)("need_register"));
    return this.sendRecentNews(uid, { limit: ARCHIVE_LIMIT, headerKey: "news.header" });
  }

  /**
   * Talabaga mos so'nggi e'lonlar (fakultet, yo'nalish, kurs va o'chirilmagan mavzular bo'yicha), eskisidan yangisiga.
   * quietIfEmpty — mos e'lon bo'lmasa hech narsa yubormaslik (yangi talabani xush kelibsiz oqimida).
   */
  async sendRecentNews(uid, { limit, headerKey, quietIfEmpty = false }) {
    const tr = this.tr(uid);
    const user = this.db.getUser(uid);
    const since = this.now() - ARCHIVE_DAYS * 24 * 3600 * 1000;
    const items = this.db.archive(since, 50)
      .filter((j) => audienceMatches(jobAudience(j), user, this.db.mutedTopics(uid)))
      .slice(0, limit)
      .reverse();
    if (!items.length) return quietIfEmpty ? null : this.send(uid, tr("news.none", { days: ARCHIVE_DAYS }));
    await this.send(uid, tr(headerKey, { n: items.length }));
    for (const j of items) {
      await this.send(uid, `🗓 <i>${formatTime(j.started_at)} · ${esc(jobTarget(tr.lang, j))}</i>`);
      const ids = JSON.parse(j.src_message_ids);
      const res = ids.length === 1
        ? await this.api.safe("copyMessage", { chat_id: uid, from_chat_id: j.src_chat_id, message_id: ids[0] })
        : await this.api.safe("copyMessages", { chat_id: uid, from_chat_id: j.src_chat_id, message_ids: ids });
      if (!res) await this.send(uid, tr("news.gone"));
    }
    return null;
  }

  async cmdAsk(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const user = this.db.getUser(uid);
    if (!user) return this.send(uid, tr("ask.need_register"));
    const last = this.db.lastQuestionAt(uid);
    if (last && this.now() - last < QUESTION_COOLDOWN_MS) {
      const s = Math.ceil((QUESTION_COOLDOWN_MS - (this.now() - last)) / 1000);
      return this.send(uid, tr("ask.cooldown", { s }));
    }
    this.db.setState(uid, "q_wait");
    return this.send(uid, tr("ask.prompt", { faculty: esc(user.faculty), max: QUESTION_MAX_LEN }));
  }

  async receiveQuestion(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const user = this.db.getUser(uid);
    if (!user) {
      this.db.clearState(uid);
      return this.send(uid, tr("need_register"));
    }
    const text = (msg.text || "").trim();
    if (!text) return this.send(uid, tr("ask.text_only"));
    if (text.length > QUESTION_MAX_LEN) return this.send(uid, tr("ask.too_long", { n: text.length, max: QUESTION_MAX_LEN }));
    this.db.clearState(uid);
    const recipients = this.db.questionRecipients(user.faculty).filter((id) => id !== uid);
    const qid = this.db.createQuestion(uid, user.faculty, text, this.now());
    let delivered = 0;
    for (const adminId of recipients) {
      const al = this.langOf(adminId);
      const card = t(al, "q.card", {
        id: qid,
        user: userLabel(user.full_name, user.username, null),
        faculty: esc(user.faculty),
        specialty: esc(user.specialty),
        course: esc(user.course ? courseLabel(al, user.course) : t(al, "q.no_course")),
        text: esc(text),
      });
      const sent = await this.send(adminId, card);
      if (sent) {
        this.db.linkQuestion(adminId, sent.message_id, qid);
        delivered += 1;
      }
    }
    const kb = mainKeyboard(tr.lang, !!this.db.getAdmin(uid));
    if (!delivered) return this.send(uid, tr("ask.no_admin"), kb);
    return this.send(uid, tr("ask.sent", { id: qid }), kb);
  }

  async answerQuestion(msg, question) {
    const adminId = msg.from.id;
    const tr = this.tr(adminId);
    const snippet = question.text.length > 200 ? question.text.slice(0, 200) + "…" : question.text;
    const header = await this.send(question.user_id,
      t(this.langOf(question.user_id), "q.answer", { id: question.id, q: esc(snippet) }));
    const copied = header && await this.api.safe("copyMessage", {
      chat_id: question.user_id, from_chat_id: msg.chat.id, message_id: msg.message_id,
    });
    if (!copied) return this.send(adminId, tr("q.answer_failed"));
    this.db.markAnswered(question.id, adminId, this.now());
    return this.send(adminId, tr("q.answer_sent", { id: question.id }));
  }

  // ============================ admin buyruqlari ============================

  panelView(lang, admin) {
    const scope = this.scopeOf(admin);
    const text = t(lang, "panel.text", {
      role: this.roleText(lang, admin),
      students: this.db.countAudience(scope ? { type: "faculty", faculty: scope } : { type: "all" }),
      scheduled: this.db.scheduledList(scope).length,
      unanswered: this.db.unansweredCount(scope),
    });
    const markup = column([
      btn(t(lang, "pnl.new"), "pnl_new"),
      btn(t(lang, "pnl.sched"), "pnl_sched"),
      btn(t(lang, "pnl.reads"), "pnl_reads"),
      btn(t(lang, "pnl.hist"), "pnl_hist"),
      btn(t(lang, "pnl.stats"), "pnl_stats"),
      btn(t(lang, "pnl.export"), "pnl_export"),
      admin.role === "super_admin" ? btn(t(lang, "pnl.admins"), "pnl_admins") : null,
    ]);
    return { text, markup };
  }

  async cmdAdmin(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, tr("no_admin"));
    const v = this.panelView(tr.lang, admin);
    return this.send(uid, v.text, v.markup);
  }

  async cmdBroadcast(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, tr("no_bc_rights"));
    this.db.setState(uid, "bc_type");
    return this.send(uid, this.menuTitle(tr.lang, admin), this.broadcastMenu(tr.lang, admin));
  }

  statsView(lang, admin) {
    const T = (k, v) => t(lang, k, v);
    const scope = this.scopeOf(admin);
    const rows = this.db.activeBreakdown(scope);
    const total = rows.reduce((a, r) => a + r.n, 0);
    const by = (key, value) => rows.filter((r) => r[key] === value).reduce((a, r) => a + r.n, 0);
    const lines = [];
    if (!scope) {
      lines.push(T("stats.title_all"), T("stats.active", { n: total }), T("stats.blocked", { n: this.db.inactiveCount() }),
        T("stats.admins", { n: this.db.listAdmins().length }), T("stats.jobs", { n: this.db.countJobs() }),
        T("stats.unanswered", { n: this.db.unansweredCount() }), "", T("stats.by_faculty"));
      for (const f of FACULTY_NAMES) lines.push(`🏛 ${f}: <b>${by("faculty", f)}</b>`);
    } else {
      lines.push(`📊 <b>${esc(scope)}</b>\n`, T("stats.active", { n: total }),
        T("stats.blocked", { n: this.db.inactiveCount(scope) }), T("stats.unanswered", { n: this.db.unansweredCount(scope) }),
        "", T("stats.by_specialty"));
      for (const s of FACULTIES[scope] || []) lines.push(`📚 ${s}: <b>${by("specialty", s)}</b>`);
    }
    lines.push("", T("stats.by_course"));
    for (const c of COURSES) lines.push(`🎓 ${courseLabel(lang, c)}: <b>${by("course", c)}</b>`);
    const noCourse = rows.filter((r) => !r.course).reduce((a, r) => a + r.n, 0);
    if (noCourse) lines.push(T("stats.no_course", { n: noCourse }));
    const mutes = this.db.topicMuteCounts(scope);
    lines.push("", T("stats.by_topic"));
    for (const tp of TOPICS) {
      const subs = total - (tp === MANDATORY_TOPIC ? 0 : mutes[tp] ?? 0);
      lines.push(`${topicLabel(lang, tp)}: <b>${subs}</b>`);
    }
    return lines.join("\n");
  }

  async cmdStats(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, tr("no_rights"));
    return this.send(uid, this.statsView(tr.lang, admin));
  }

  /** Talabalar ro'yxati — haqiqiy Excel: kim, qaysi fakultet/kurs, qachon qo'shildi (Toshkent vaqti). */
  async exportCsv(uid, admin) {
    const tr = this.tr(uid);
    const scope = this.scopeOf(admin);
    const rows = this.db.exportUsers(scope);
    const h = tr("export.headers");
    const widths = [6, 30, 20, 34, 40, 14, 12, 18, 24, 16];
    const file = buildXlsx({
      sheetName: tr("export.sheet"),
      columns: h.map((header, i) => ({ header, width: widths[i] })),
      rows: rows.map((r, i) => [
        i + 1,
        r.full_name || "",
        r.username ? "@" + r.username : "",
        r.faculty || "",
        r.specialty || "",
        r.course ? courseLabel(tr.lang, r.course) : "",
        LANG_LABELS[r.lang] || "",
        r.is_active ? tr("export.active") : tr("export.inactive"),
        r.registered_at ? formatTime(sqlUtcToMs(r.registered_at)) : "",
        String(r.user_id),
      ]),
    });
    const stamp = formatTime(this.now()).slice(0, 10).split(".").reverse().join("");
    try {
      await this.api.sendDocument(uid, `unixabar_talabalar_${stamp}.xlsx`, file,
        tr("export.caption", { n: rows.length, scope: scope ? ` (${esc(scope)})` : "" }), XLSX_MIME);
    } catch (e) {
      console.log("[export]", e.message);
      await this.send(uid, tr("export.failed"));
    }
  }

  async cmdExport(msg) {
    const uid = msg.from.id;
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, this.tr(uid)("no_rights"));
    return this.exportCsv(uid, admin);
  }

  historyView(lang, admin) {
    const jobs = this.db.history(this.scopeOf(admin), HISTORY_LIMIT);
    if (!jobs.length) return { text: t(lang, "hist.empty"), markup: single(t(lang, "pnl.back"), "pnl_home") };
    const lines = [t(lang, "hist.title")];
    const buttons = [];
    for (const j of jobs) {
      const when = j.started_at || j.scheduled_at || j.created_ms;
      const ack = j.ack ? ` · ✅ ${this.db.ackCount(j.id)}` : "";
      lines.push(`${STATUS_ICON[j.status] || "•"} <b>#${j.id}</b> · ${when ? formatShort(when) : esc(j.created_at)} · ` +
        `${esc(jobTarget(lang, j))}\n      📨 ${j.success}/${j.total}${ack}`);
      buttons.push(btn(`🔎 #${j.id}`, `bh_${j.id}`));
    }
    const rows = [];
    for (let i = 0; i < buttons.length; i += 3) rows.push(buttons.slice(i, i + 3));
    rows.push([btn(t(lang, "pnl.back"), "pnl_home")]);
    return { text: lines.join("\n"), markup: { inline_keyboard: rows } };
  }

  async cmdHistory(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, tr("no_rights"));
    const v = this.historyView(tr.lang, admin);
    return this.send(uid, v.text, v.markup);
  }

  /** O'qilganlik statistikasi: umumiy natija va har bir e'lon bo'yicha foiz, 1 va 24 soatlik kesim. */
  readsView(lang, admin) {
    const T = (k, v) => t(lang, k, v);
    const jobs = this.db.readStats(this.scopeOf(admin), HISTORY_LIMIT);
    if (!jobs.length) return { text: `${T("reads.title")}\n\n${T("reads.empty")}`, markup: single(T("pnl.back"), "pnl_home") };
    const delivered = jobs.reduce((a, j) => a + j.success, 0);
    const acks = jobs.reduce((a, j) => a + j.acks, 0);
    const bar = (p) => "▰".repeat(Math.round(p / 10)) + "▱".repeat(10 - Math.round(p / 10));
    const lines = [T("reads.title"), "", T("reads.summary", { n: jobs.length, delivered, acks, p: percent(acks, delivered) }), ""];
    const buttons = [];
    for (const j of jobs) {
      const p = percent(j.acks, j.success);
      lines.push(T("reads.row", {
        id: j.id, when: j.started_at ? formatShort(j.started_at) : "—", target: esc(jobTarget(lang, j)),
        bar: bar(p), p, acks: j.acks, delivered: j.success, h1: j.acks_1h, h24: j.acks_24h,
      }));
      buttons.push(btn(`👀 #${j.id} · ${p}%`, `bh_${j.id}`));
    }
    const rows = [];
    for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
    rows.push([btn(T("pnl.back"), "pnl_home")]);
    return { text: lines.join("\n"), markup: { inline_keyboard: rows } };
  }

  /** Kim tanishgani CSV: talaba, yuborilgandan necha daqiqada bosgan. */
  async exportAcksCsv(uid, job) {
    const tr = this.tr(uid);
    const rows = this.db.ackExport(job.id);
    const h = tr("reads.csv_headers");
    const widths = [6, 30, 20, 34, 40, 14, 12, 22, 16, 16];
    const file = buildXlsx({
      sheetName: `#${job.id}`,
      columns: h.map((header, i) => ({ header, width: widths[i] })),
      rows: rows.map((r, i) => [
        i + 1,
        r.full_name || "",
        r.username ? "@" + r.username : "",
        r.faculty || "",
        r.specialty || "",
        r.course ? courseLabel(tr.lang, r.course) : "",
        r.at ? tr("export.yes") : tr("export.no"),
        r.at ? formatTime(r.at) : "",
        r.at && job.started_at ? Math.max(0, Math.round((r.at - job.started_at) / 60000)) : "",
        String(r.user_id),
      ]),
    });
    const acks = rows.filter((r) => r.at).length;
    try {
      await this.api.sendDocument(uid, `unixabar_elon_${job.id}_tanishdim.xlsx`, file,
        tr("reads.csv_caption", { id: job.id, acks, total: rows.length, p: percent(acks, rows.length) }), XLSX_MIME);
    } catch (e) {
      console.log("[ack export]", e.message);
      await this.send(uid, tr("export.failed"));
    }
  }

  jobView(lang, job) {
    const T = (k, v) => t(lang, k, v);
    const status = T(`job.st.${job.status}`, { time: job.scheduled_at ? formatTime(job.scheduled_at) : "" });
    const lines = [T("job.title", { id: job.id, status }), T("job.to", { target: esc(jobTarget(lang, job)) })];
    if (job.started_at) lines.push(T("job.sent_at", { time: formatTime(job.started_at) }));
    if (job.status !== "scheduled" && job.status !== "cancelled") {
      lines.push("", T("job.delivered", { n: job.success, total: job.total }), T("job.blocked", { n: job.blocked }));
      if (job.failed) lines.push(T("job.failed", { n: job.failed }));
      if (job.ack) {
        const acks = this.db.ackCount(job.id);
        lines.push(T("job.acks", { n: acks, p: percent(acks, job.success) }));
        if (job.started_at) lines.push(T("reads.timing", this.db.ackTiming(job.id, job.started_at)));
      }
      if (job.recalled_count) lines.push(T("job.recalled", { n: job.recalled_count }));
    }
    if (job.silent) lines.push(T("job.silent"));
    const canRecall = job.status === "done" && job.success > 0 && job.started_at &&
      this.now() - job.started_at < RECALL_WINDOW_MS;
    const markup = column([
      btn(T("job.refresh"), `bh_${job.id}`),
      job.ack && job.success > 0 ? btn(T("reads.csv_btn"), `rdcsv_${job.id}`) : null,
      canRecall ? btn(T("job.recall"), `br_${job.id}`) : null,
      job.status === "scheduled" ? btn(T("job.cancel_plan"), `sc_cancel_${job.id}`) : null,
      btn(T("job.back_hist"), "pnl_hist"),
    ]);
    return { text: lines.join("\n"), markup };
  }

  scheduledView(lang, admin) {
    const jobs = this.db.scheduledList(this.scopeOf(admin));
    if (!jobs.length) return { text: t(lang, "sched.empty"), markup: single(t(lang, "pnl.back"), "pnl_home") };
    const lines = [t(lang, "sched.title")];
    const buttons = [];
    for (const j of jobs) {
      lines.push(`<b>#${j.id}</b> · ${formatTime(j.scheduled_at)}\n      ${esc(jobTarget(lang, j))}`);
      buttons.push(btn(t(lang, "sched.cancel_btn", { id: j.id }), `sc_cancel_${j.id}`));
    }
    buttons.push(btn(t(lang, "pnl.back"), "pnl_home"));
    return { text: lines.join("\n"), markup: column(buttons) };
  }

  async cmdScheduled(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.send(uid, tr("no_rights"));
    const v = this.scheduledView(tr.lang, admin);
    return this.send(uid, v.text, v.markup);
  }

  // ----------------------------- adminlarni boshqarish ----------------------

  async cmdAddAdmin(msg, args) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    if (!this.isSuper(uid)) return this.send(uid, tr("no_rights"));
    this.db.clearState(uid);
    if (args) return this.askAdminRole(msg, args);
    this.db.setState(uid, "adm_wait_user");
    return this.send(uid, tr("adm.prompt"), single(tr("cancel"), "adm_cancel"));
  }

  adminsView(lang, viewerId) {
    const lines = [t(lang, "adm.list_title")];
    const buttons = [];
    this.db.listAdmins().forEach((a, i) => {
      const n = i + 1;
      lines.push(`${n}. ${this.roleText(lang, a)} — ${userLabel(a.full_name, a.username, a.user_id)}`);
      if (a.user_id !== this.superId && a.user_id !== viewerId) {
        buttons.push(btn(t(lang, "adm.remove_btn", { n }), `adm_del_${a.user_id}`));
      }
    });
    buttons.push(btn(t(lang, "adm.add_btn"), "adm_add"));
    buttons.push(btn(t(lang, "pnl.back"), "pnl_home"));
    return { text: lines.join("\n"), markup: column(buttons) };
  }

  async cmdAdmins(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    if (!this.isSuper(uid)) return this.send(uid, tr("no_rights"));
    const v = this.adminsView(tr.lang, uid);
    return this.send(uid, v.text, v.markup);
  }

  async removeAdmin(lang, targetId, actorId) {
    if (targetId === this.superId) return t(lang, "adm.remove_main");
    if (targetId === actorId) return t(lang, "adm.remove_self");
    if (!this.db.getAdmin(targetId)) return t(lang, "adm.not_admin");
    this.db.removeAdmin(targetId);
    await this.refreshCommands(targetId);
    return t(lang, "adm.removed", { id: targetId });
  }

  async cmdRemoveAdmin(msg, args) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    if (!this.isSuper(uid)) return this.send(uid, tr("no_rights"));
    if (!args) return this.send(uid, tr("adm.remove_usage"));
    const target = this.db.findUserId(args);
    if (target == null) return this.send(uid, tr("adm.user_not_found"));
    return this.send(uid, await this.removeAdmin(tr.lang, target, uid));
  }

  async askAdminRole(msg, raw) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const newId = this.db.findUserId(raw);
    if (newId == null) return this.send(uid, tr("adm.not_found_long"));
    if (newId === this.superId) {
      this.db.clearState(uid);
      return this.send(uid, tr("adm.is_main"));
    }
    this.db.setState(uid, "adm_role", { new_admin_id: newId });
    const user = this.db.getUser(newId);
    const current = this.db.getAdmin(newId);
    const currentText = current ? tr("adm.current_role", { role: this.roleText(tr.lang, current, true) }) : "";
    return this.send(uid,
      tr("adm.choose_role", { user: userLabel(user?.full_name, user?.username, newId), current: currentText }),
      column([
        btn(tr("adm.btn_faculty"), "adm_role_faculty"),
        btn(tr("adm.btn_super"), "adm_role_super"),
        btn(tr("cancel"), "adm_cancel"),
      ]));
  }

  async notifyNewAdmin(userId) {
    const lang = this.langOf(userId);
    const admin = this.db.getAdmin(userId);
    const r = await this.send(userId, t(lang, "adm.notify", { role: this.roleText(lang, admin, true) }),
      mainKeyboard(lang, true));
    return r !== null;
  }

  // ----------------------------- e'lon menyusi ------------------------------

  broadcastMenu(lang, admin) {
    const b = [];
    if (admin.role === "super_admin") {
      b.push(btn(t(lang, "bc.all"), "bc_target_all"));
      b.push(btn(t(lang, "bc.by_faculty"), "bc_target_faculty"));
      b.push(btn(t(lang, "bc.by_specialty"), "bc_target_specialty"));
    } else if (admin.role === "faculty_admin" && FACULTIES[admin.faculty]) {
      b.push(btn(t(lang, "bc.own_fac"), "bc_own_fac"));
      b.push(btn(t(lang, "bc.own_spec"), "bc_own_spec"));
    }
    b.push(btn(t(lang, "cancel"), "bc_cancel"));
    return column(b);
  }

  menuTitle(lang, admin) {
    if (admin.role === "super_admin") return t(lang, "bc.menu_super");
    return t(lang, "bc.menu_fac", { faculty: esc(admin.faculty) });
  }

  askCourse(uid, E, audience) {
    const lang = this.langOf(uid);
    this.db.setState(uid, "bc_course", { audience });
    return E(t(lang, "bc.choose_course", { aud: esc(describeAudience(audience, lang)) }),
      coursesKb(lang, "bc_course_", "bc_back_main", true));
  }

  askTopic(uid, E, audience) {
    const lang = this.langOf(uid);
    this.db.setState(uid, "bc_topic", { audience });
    const rows = TOPICS.map((tp) => [btn(topicLabel(lang, tp), `bc_topic_${tp}`)]);
    rows.push([btn(t(lang, "back"), "bc_back_main")]);
    return E(t(lang, "bc.choose_topic", { aud: esc(describeAudience(audience, lang)) }), { inline_keyboard: rows });
  }

  askForMessage(uid, E, audience) {
    const lang = this.langOf(uid);
    this.db.setState(uid, "bc_wait_msg", { audience });
    return E(t(lang, "bc.ask_msg", { aud: esc(describeAudience(audience, lang)) }),
      single(t(lang, "back"), "bc_back_main"));
  }

  previewView(lang, data) {
    const T = (k, v) => t(lang, k, v);
    const n = this.db.countAudience(data.audience);
    const aud = esc(describeAudience(data.audience, lang));
    if (!n) {
      return {
        text: T("bc.preview_empty", { aud }),
        markup: column([
          btn(T("bc.later"), "bc_schedule"),
          btn(T("bc.other_aud"), "bc_back_main"),
          btn(T("cancel"), "bc_cancel"),
        ]),
      };
    }
    const isAlbum = data.src_message_ids.length > 1;
    const ack = isAlbum ? T("bc.ack_album") : T(data.ack ? "bc.ack_on" : "bc.ack_off");
    return {
      text: T("bc.preview", { aud, n, sound: T(data.silent ? "bc.sound_silent" : "bc.sound_normal"), ack }),
      markup: column([
        btn(T("bc.send_now", { n }), "bc_send"),
        btn(T("bc.later"), "bc_schedule"),
        btn(T(data.silent ? "bc.unmute" : "bc.mute"), "bc_t_silent"),
        isAlbum ? null : btn(T(data.ack ? "bc.ack_disable" : "bc.ack_enable"), "bc_t_ack"),
        btn(T("bc.other_msg"), "bc_edit"),
        btn(T("cancel"), "bc_cancel"),
      ]),
    };
  }

  async receiveBroadcastMessage(msg) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    if (!this.db.getAdmin(uid)) {
      this.db.clearState(uid);
      return this.send(uid, tr("no_bc_rights"));
    }
    if (msg.text?.startsWith("/")) return this.send(uid, tr("bc.no_cmd"));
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
    const v = this.previewView(this.langOf(uid), this.db.getState(uid).data);
    return this.send(chatId, v.text, v.markup);
  }

  async receiveScheduleTime(msg, st) {
    const uid = msg.from.id;
    const tr = this.tr(uid);
    const admin = this.db.getAdmin(uid);
    if (!admin) return this.db.clearState(uid);
    const r = parseScheduleTime(msg.text || "", this.now());
    if (!r.ok) return this.send(uid, `⚠️ ${tr(`sched.${r.error}`)}\n${tr("sched.cancel_hint")}`);
    const d = st.data;
    if (!canTarget(admin, d.audience)) {
      this.db.clearState(uid);
      return this.send(uid, tr("bc.forbidden"));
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
      tr("sched.created", { id, time: formatTime(r.at), aud: esc(describeAudience(d.audience, tr.lang)) }),
      column([btn(tr("cancel"), `sc_cancel_${id}`)]));
  }

  async sendNow(cb, st, E) {
    const uid = cb.from.id;
    const tr = this.tr(uid);
    const admin = this.db.getAdmin(uid);
    const d = st.data;
    this.db.clearState(uid); // ikki marta bosishdan himoya
    if (!canTarget(admin, d.audience)) {
      await this.answer(cb, tr("no_access"), true);
      return E(tr("bc.forbidden"));
    }
    await this.answer(cb);
    if (!this.db.countAudience(d.audience)) return E(tr("bc.no_students"));
    const id = this.db.createJob({
      adminId: uid, audience: d.audience, target: describeAudience(d.audience),
      srcChatId: d.src_chat_id, srcMessageIds: d.src_message_ids,
      silent: d.silent, ack: d.ack && d.src_message_ids.length === 1,
      scheduledAt: null, status: "pending", now: this.now(),
    });
    const total = this.db.startJob(this.db.getJob(id), cb.message.chat.id, cb.message.message_id, this.now());
    await E(tr("bc.sending", { id, done: 0, total }));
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
    let tr = this.tr(uid);
    const noAccess = () => this.answer(cb, tr("no_access"), true);
    const outdated = (cmd) => this.answer(cb, tr("outdated", { cmd }), true);

    // --- til ---
    if (data.startsWith("lang_")) {
      const lang = data.slice(5);
      if (!LANGS.includes(lang)) return this.answer(cb);
      this.db.setLang(uid, lang);
      tr = this.tr(uid);
      await this.answer(cb, tr("lang.set"));
      await E(tr("lang.set"));
      await this.refreshCommands(uid); // buyruqlar menyusi ham tanlangan tilda
      const then = st.state === "lang_pick" ? st.data.then : "profile";
      this.db.clearState(uid);
      if (then === "start" || !this.db.getUser(uid)) return this.startFlow(cb.from);
      return this.send(uid, tr("main_menu"), mainKeyboard(tr.lang, !!this.db.getAdmin(uid)));
    }
    if (data === "set_lang") {
      await this.answer(cb);
      this.db.setState(uid, "lang_pick", { then: "profile" });
      return E(t(DEFAULT_LANG, "lang.choose"), langKb());
    }

    // --- "Tanishdim" (talabalar) ---
    if (data.startsWith("ack_")) {
      if (data === "ack_done") return this.answer(cb, tr("ack.already"));
      const jobId = idFrom(data, "ack_");
      if (jobId == null) return this.answer(cb);
      const fresh = this.db.addAck(jobId, uid, this.now());
      await this.answer(cb, tr(fresh ? "ack.thanks" : "ack.already"));
      return this.api.safe("editMessageReplyMarkup", {
        chat_id: msg.chat.id, message_id: msg.message_id,
        reply_markup: single(tr("ack.done_btn"), "ack_done"),
      });
    }

    // --- ro'yxatdan o'tish ---
    if (data === "reg_change") {
      await this.answer(cb);
      this.db.setState(uid, "reg_fac");
      return E(tr("reg.faculty"), facultiesKb("reg_fac_"));
    }
    if ((st.state === "reg_spec" || st.state === "reg_course") && data === "reg_back_fac") {
      await this.answer(cb);
      this.db.setState(uid, "reg_fac");
      return E(tr("reg.faculty_again"), facultiesKb("reg_fac_"));
    }
    if (st.state === "reg_fac" && data.startsWith("reg_fac_")) {
      const faculty = pick(FACULTY_NAMES, data, "reg_fac_");
      if (!faculty) return outdated("/start");
      await this.answer(cb);
      this.db.setState(uid, "reg_spec", { faculty });
      return E(tr("reg.specialty", { faculty: esc(faculty) }),
        specialtiesKb(faculty, "reg_spec_", "reg_back_fac", tr("back")));
    }
    if (st.state === "reg_course" && data === "reg_back_spec") {
      const faculty = st.data.faculty;
      if (!FACULTIES[faculty]) return outdated("/start");
      await this.answer(cb);
      this.db.setState(uid, "reg_spec", { faculty });
      return E(tr("reg.specialty", { faculty: esc(faculty) }),
        specialtiesKb(faculty, "reg_spec_", "reg_back_fac", tr("back")));
    }
    if (st.state === "reg_spec" && data.startsWith("reg_spec_")) {
      const faculty = st.data.faculty;
      const specialty = pick(FACULTIES[faculty] || [], data, "reg_spec_");
      if (!specialty) return outdated("/start");
      await this.answer(cb);
      this.db.setState(uid, "reg_course", { faculty, specialty });
      return E(tr("reg.course", { faculty: esc(faculty), specialty: esc(specialty) }),
        coursesKb(tr.lang, "reg_course_", "reg_back_spec"));
    }
    if (st.state === "reg_course" && data.startsWith("reg_course_")) {
      const { faculty, specialty } = st.data;
      const course = pick(COURSES, data, "reg_course_");
      if (!course || !FACULTIES[faculty]?.includes(specialty)) return outdated("/start");
      await this.answer(cb);
      // Profil darhol saqlanadi; mavzular qadami ixtiyoriy (standart — hammasi yoqilgan)
      const isNew = !this.db.getUser(uid);
      this.db.saveUser(cb.from, fullName(cb.from), faculty, specialty, course);
      if (!this.db.getLang(uid)) this.db.setLang(uid, tr.lang);
      this.db.setState(uid, "reg_topics", { isNew });
      return E(tr("topics.prompt"), topicsKb(tr.lang, this.db.mutedTopics(uid)));
    }

    // --- bildirishnoma mavzulari ---
    // --- botdan chiqish ---
    if (data === "leave_ask") {
      if (!this.db.getUser(uid)) return this.answer(cb, tr("not_registered"), true);
      await this.answer(cb);
      return E(tr("leave.confirm"), this.leaveKb(tr));
    }
    if (data === "leave_no") {
      await this.answer(cb);
      return E(tr("leave.cancelled"));
    }
    if (data === "leave_yes") {
      if (!this.db.getUser(uid)) return this.answer(cb, tr("not_registered"), true);
      const isAdmin = !!this.db.getAdmin(uid);
      await this.answer(cb);
      this.db.deleteUserData(uid);
      await E(tr("leave.done_short"));
      // Tilni ham o'chirdik — xabar oxirgi marta shu tilda; pastki menyu olib tashlanadi
      await this.send(uid, tr(isAdmin ? "leave.done_admin" : "leave.done"), { remove_keyboard: true }, { footer: false });
      return this.refreshCommands(uid);
    }

    if (data === "set_topics") {
      if (!this.db.getUser(uid)) return this.answer(cb, tr("not_registered"), true);
      await this.answer(cb);
      this.db.setState(uid, "topics");
      return E(tr("topics.prompt"), topicsKb(tr.lang, this.db.mutedTopics(uid)));
    }
    if ((st.state === "reg_topics" || st.state === "topics") && data.startsWith("tp_t_")) {
      const topic = data.slice("tp_t_".length);
      if (!TOPICS.includes(topic)) return outdated("/topics");
      if (topic === MANDATORY_TOPIC) return this.answer(cb, tr("topics.locked"), true);
      const muted = this.db.mutedTopics(uid);
      this.db.setTopicMuted(uid, topic, !muted.includes(topic));
      await this.answer(cb);
      return E(tr("topics.prompt"), topicsKb(tr.lang, this.db.mutedTopics(uid)));
    }
    if ((st.state === "reg_topics" || st.state === "topics") && data === "tp_done") {
      await this.answer(cb, tr("topics.saved"));
      this.db.clearState(uid);
      const user = this.db.getUser(uid);
      const profile = profileText(tr.lang, user, this.db.mutedTopics(uid));
      if (st.state === "topics") return E(`${tr("topics.saved")}\n\n${profile}`);
      await E(tr("reg.done", { profile }));
      await this.send(uid, tr("main_menu"), mainKeyboard(tr.lang, !!this.db.getAdmin(uid)));
      // Yangi talaba ro'yxatdan o'tgunga qadar chiqqan muhim e'lonlarni o'tkazib yubormasin
      if (st.data.isNew) {
        await this.sendRecentNews(uid, { limit: WELCOME_NEWS_LIMIT, headerKey: "news.welcome", quietIfEmpty: true });
      }
      return null;
    }

    // --- admin panel ---
    if (data.startsWith("pnl_")) {
      const admin = this.db.getAdmin(uid);
      if (!admin) return noAccess();
      await this.answer(cb, data === "pnl_export" ? tr("pnl.export_wait") : undefined);
      const L = tr.lang;
      switch (data) {
        case "pnl_home": { this.db.clearState(uid); const v = this.panelView(L, admin); return E(v.text, v.markup); }
        case "pnl_new": this.db.setState(uid, "bc_type"); return E(this.menuTitle(L, admin), this.broadcastMenu(L, admin));
        case "pnl_sched": { const v = this.scheduledView(L, admin); return E(v.text, v.markup); }
        case "pnl_hist": { const v = this.historyView(L, admin); return E(v.text, v.markup); }
        case "pnl_reads": { const v = this.readsView(L, admin); return E(v.text, v.markup); }
        case "pnl_stats": return E(this.statsView(L, admin), single(tr("pnl.back"), "pnl_home"));
        case "pnl_export": return this.exportCsv(uid, admin);
        case "pnl_admins": {
          if (admin.role !== "super_admin") return null;
          const v = this.adminsView(L, uid);
          return E(v.text, v.markup);
        }
        default: return null;
      }
    }

    // --- e'lon: auditoriya ---
    if (data === "bc_cancel") {
      await this.answer(cb, tr("cancelled"));
      this.db.clearState(uid);
      return E(tr("bc.cancelled"));
    }
    if (data === "bc_back_main") {
      const admin = this.db.getAdmin(uid);
      if (!admin) return noAccess();
      await this.answer(cb);
      this.db.setState(uid, "bc_type");
      return E(this.menuTitle(tr.lang, admin), this.broadcastMenu(tr.lang, admin));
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
        return E(tr("bc.choose_spec"), specialtiesKb(admin.faculty, "bc_spec_", "bc_back_main", tr("back")));
      }
      const mode = data === "bc_target_faculty" ? "faculty_only" : "specialty_step";
      this.db.setState(uid, "bc_fac", { select_mode: mode });
      return E(tr(mode === "faculty_only" ? "bc.choose_fac" : "bc.choose_fac_for_spec"),
        facultiesKb("bc_fac_", "bc_back_main", tr("back")));
    }
    if (st.state === "bc_fac" && data.startsWith("bc_fac_")) {
      if (!this.isSuper(uid)) return noAccess();
      const faculty = pick(FACULTY_NAMES, data, "bc_fac_");
      if (!faculty) return outdated("/broadcast");
      await this.answer(cb);
      if (st.data.select_mode === "specialty_step") {
        this.db.setState(uid, "bc_spec", { faculty });
        return E(tr("bc.choose_spec_of", { faculty: esc(faculty) }),
          specialtiesKb(faculty, "bc_spec_", "bc_back_main", tr("back")));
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
      return this.askTopic(uid, E, { ...st.data.audience, course });
    }
    if (st.state === "bc_topic" && data.startsWith("bc_topic_")) {
      const topic = data.slice("bc_topic_".length);
      if (!TOPICS.includes(topic)) return outdated("/broadcast");
      await this.answer(cb);
      return this.askForMessage(uid, E, { ...st.data.audience, topic });
    }

    // --- e'lon: ko'rib chiqish va yuborish ---
    if (st.state === "bc_confirm" && (data === "bc_t_silent" || data === "bc_t_ack")) {
      await this.answer(cb);
      const key = data === "bc_t_silent" ? "silent" : "ack";
      if (key === "ack" && st.data.src_message_ids.length > 1) return null;
      this.db.patchState(uid, null, { [key]: !st.data[key] });
      const v = this.previewView(tr.lang, this.db.getState(uid).data);
      return E(v.text, v.markup);
    }
    if (st.state === "bc_confirm" && data === "bc_edit") {
      await this.answer(cb);
      this.db.patchState(uid, "bc_wait_msg", {});
      return E(tr("bc.new_msg"), single(tr("back"), "bc_back_main"));
    }
    if (st.state === "bc_confirm" && data === "bc_send") return this.sendNow(cb, st, E);
    if (st.state === "bc_confirm" && data === "bc_schedule") {
      await this.answer(cb);
      this.db.patchState(uid, "bc_sched_wait", {});
      return E(tr("sched.prompt"), single(tr("back"), "bc_preview"));
    }
    if (st.state === "bc_sched_wait" && data === "bc_preview") {
      await this.answer(cb);
      this.db.patchState(uid, "bc_confirm", {});
      const v = this.previewView(tr.lang, this.db.getState(uid).data);
      return E(v.text, v.markup);
    }

    // --- tarix, qaytarib olish, rejalar ---
    if (data.startsWith("bh_") || data.startsWith("br_") || data.startsWith("bry_") || data.startsWith("sc_cancel_") ||
        data.startsWith("rdcsv_")) {
      return this.onJobCallback(cb, data, E, tr);
    }

    // --- adminlar ---
    if (data === "adm_cancel") {
      await this.answer(cb, tr("cancelled"));
      this.db.clearState(uid);
      return E(tr("adm.cancelled"));
    }
    if (data === "adm_add") {
      if (!this.isSuper(uid)) return noAccess();
      await this.answer(cb);
      this.db.setState(uid, "adm_wait_user");
      return E(tr("adm.prompt"), single(tr("cancel"), "adm_cancel"));
    }
    if (st.state === "adm_role" && (data === "adm_role_faculty" || data === "adm_role_super")) {
      if (!this.isSuper(uid)) return noAccess();
      await this.answer(cb);
      const newId = st.data.new_admin_id;
      if (data === "adm_role_super") {
        this.db.addAdmin(newId, "super_admin", null);
        this.db.clearState(uid);
        await this.refreshCommands(newId);
        const ok = await this.notifyNewAdmin(newId);
        return E(tr("adm.now_super", { id: newId }) + (ok ? "" : tr("adm.notify_failed")));
      }
      this.db.patchState(uid, "adm_fac", {});
      return E(tr("adm.choose_faculty"), facultiesKb("adm_fac_", "adm_cancel", tr("cancel")));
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
      const ok = await this.notifyNewAdmin(newId);
      return E(tr("adm.now_faculty", { id: newId, faculty: esc(faculty) }) + (ok ? "" : tr("adm.notify_failed")));
    }
    if (data.startsWith("adm_del_")) {
      if (!this.isSuper(uid)) return noAccess();
      const target = idFrom(data, "adm_del_");
      if (target == null) return this.answer(cb);
      const result = await this.removeAdmin(tr.lang, target, uid);
      await this.answer(cb, result.replace(/<\/?code>/g, ""), true);
      const v = this.adminsView(tr.lang, uid);
      return E(v.text, v.markup);
    }

    return this.answer(cb, tr("stale"), true);
  }

  async onJobCallback(cb, data, E, tr) {
    const uid = cb.from.id;
    const admin = this.db.getAdmin(uid);
    const prefix = ["bry_", "bh_", "br_", "sc_cancel_", "rdcsv_"].find((p) => data.startsWith(p));
    const job = this.db.getJob(idFrom(data, prefix));
    if (!admin || !this.jobVisible(admin, job)) return this.answer(cb, tr("no_access"), true);

    if (prefix === "rdcsv_") {
      await this.answer(cb, tr("pnl.export_wait"));
      return this.exportAcksCsv(uid, job);
    }

    if (prefix === "bh_") {
      await this.answer(cb);
      const v = this.jobView(tr.lang, job);
      return E(v.text, v.markup);
    }
    if (prefix === "sc_cancel_") {
      if (job.status !== "scheduled") return this.answer(cb, tr("sched.already"), true);
      this.db.setJobStatus(job.id, "cancelled");
      await this.answer(cb, tr("sched.cancelled_alert", { id: job.id }));
      return E(tr("sched.cancelled", { id: job.id }), single(tr("pnl.back"), "pnl_home"));
    }
    const canRecall = job.status === "done" && job.started_at && this.now() - job.started_at < RECALL_WINDOW_MS;
    if (!canRecall) return this.answer(cb, tr("recall.too_late"), true);
    if (prefix === "br_") {
      await this.answer(cb);
      return E(tr("recall.confirm", { id: job.id, n: job.success }),
        column([btn(tr("recall.yes"), `bry_${job.id}`), btn(tr("recall.no"), `bh_${job.id}`)]));
    }
    // bry_ — tasdiqlandi
    const n = this.db.startRecall(job.id, cb.message.chat.id, cb.message.message_id);
    await this.answer(cb);
    await E(tr("recall.progress", { id: job.id, n }));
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
      const lang = this.langOf(job.admin_id);
      const admin = this.db.getAdmin(job.admin_id);
      if (!canTarget(admin, jobAudience(job))) {
        this.db.setJobStatus(job.id, "cancelled");
        await this.send(job.admin_id, t(lang, "sched.rights_changed", { id: job.id }));
        continue;
      }
      const status = await this.send(job.admin_id, t(lang, "sched.starting", { id: job.id }));
      const total = this.db.startJob(job, job.admin_id, status?.message_id ?? null, now);
      if (!total) await this.finishJob(job.id);
    }
  }

  async deliver(job, userId, ids, lang) {
    const extra = { disable_notification: !!job.silent };
    try {
      if (ids.length === 1) {
        const r = await this.api.call("copyMessage", {
          chat_id: userId, from_chat_id: job.src_chat_id, message_id: ids[0], ...extra,
          reply_markup: job.ack ? single(t(lang, "ack.btn"), `ack_${job.id}`) : undefined,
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
    const langs = job.ack ? this.db.langsOf(users) : {};
    const results = await Promise.all(users.map((u) => this.deliver(job, u, ids, normLang(langs[u]))));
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
      await this.edit(job.status_chat_id, job.status_message_id,
        t(this.langOf(job.admin_id), "bc.sending", { id: job.id, done, total: job.total }));
    }
    return null;
  }

  async finishJob(jobId) {
    this.db.setJobStatus(jobId, "done", { finished_at: this.now() });
    const j = this.db.getJob(jobId);
    const lang = this.langOf(j.admin_id);
    let report = t(lang, "report.done", {
      id: j.id, target: esc(jobTarget(lang, j)), ok: j.success, blocked: j.blocked,
    });
    if (j.failed) report += t(lang, "report.failed", { n: j.failed });
    if (!j.total) report = t(lang, "report.empty", { id: j.id });
    const markup = single(t(lang, j.ack && j.success ? "report.btn_acks" : "report.btn_details"), `bh_${j.id}`);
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
    const lang = this.langOf(j.admin_id);
    const text = t(lang, "recall.done", { id: j.id, n: j.recalled_count });
    if (j.recall_message_id) await this.edit(j.recall_chat_id, j.recall_message_id, text, single(t(lang, "job.back_hist"), "pnl_hist"));
    else await this.send(j.admin_id, text);
  }
}
