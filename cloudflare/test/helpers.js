// Test muhiti: SQLite (node:sqlite) Durable Object SqlStorage o'rnida, soxta Telegram API va soat.
import { DatabaseSync } from "node:sqlite";
import { Bot } from "../src/bot.js";
import { Db } from "../src/db.js";
import { TelegramError } from "../src/telegram.js";

export class SqlAdapter {
  constructor() {
    this.db = new DatabaseSync(":memory:");
  }

  exec(query, ...args) {
    const rows = this.db.prepare(query).all(...args).map((r) => ({ ...r }));
    return { toArray: () => rows };
  }
}

export class FakeApi {
  constructor() {
    this.calls = [];
    this.handlers = {};
    this.nextId = 1000;
  }

  async call(method, params = {}) {
    this.calls.push({ method, params });
    const h = this.handlers[method];
    if (h) {
      const r = h(params);
      if (r instanceof Error) throw r;
      if (r !== undefined) return r;
    }
    switch (method) {
      case "sendMessage":
      case "copyMessage":
        return { message_id: ++this.nextId, chat: { id: params.chat_id } };
      case "copyMessages":
        return params.message_ids.map(() => ({ message_id: ++this.nextId }));
      case "getMe":
        return { username: "test_bot" };
      case "getWebhookInfo":
        return { url: "https://x/webhook", pending_update_count: 0 };
      default:
        return true;
    }
  }

  async safe(method, params) {
    try {
      return await this.call(method, params);
    } catch {
      return null;
    }
  }

  async sendDocument(chatId, filename, content, caption) {
    this.calls.push({ method: "sendDocument", params: { chat_id: chatId, filename, content, caption } });
    return { message_id: ++this.nextId };
  }

  of(method) {
    return this.calls.filter((c) => c.method === method).map((c) => c.params);
  }

  to(chatId, method = "sendMessage") {
    return this.of(method).filter((p) => p.chat_id === chatId);
  }

  lastText(chatId) {
    const msgs = this.calls
      .filter((c) => ["sendMessage", "editMessageText"].includes(c.method) && c.params.chat_id === chatId);
    return msgs.at(-1)?.params.text ?? "";
  }

  reset() {
    this.calls = [];
  }
}

/** O'zimiz yaratgan .xlsx (siqilmagan ZIP) ichidan varaq qatorlarini o'qish. */
export function readXlsxRows(bytes) {
  const text = new TextDecoder().decode(bytes);
  const sheet = text.match(/<sheetData>([\s\S]*?)<\/sheetData>/)[1];
  const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  return [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) =>
    [...r[1].matchAll(/<c r="[A-Z]+\d+"[^>]*?(?:t="inlineStr")?[^>]*>([\s\S]*?)<\/c>/g)].map((c) => {
      const t = c[1].match(/<t[^>]*>([\s\S]*?)<\/t>/);
      if (t) return unesc(t[1]);
      return Number(c[1].match(/<v>([\s\S]*?)<\/v>/)[1]);
    }));
}

export const tgError =(code, description, retryAfter) => new TelegramError(description, code, retryAfter);

export const SUPER = 1;
export const FAC_ADMIN = 2;

export function makeBot({ now = Date.UTC(2026, 10, 30, 6, 0) } = {}) {
  const sql = new SqlAdapter();
  const api = new FakeApi();
  const clock = { now };
  const alarm = { at: null };
  const bot = new Bot({
    db: new Db(sql),
    api,
    alarms: { get: async () => alarm.at, set: async (t) => { alarm.at = t; } },
    env: { SUPER_ADMIN_ID: String(SUPER), WEBHOOK_SECRET: "s" },
    now: () => clock.now,
  });
  bot.init();

  let updateId = 0;
  let messageId = 0;
  const user = (uid) => ({ id: uid, first_name: `User${uid}`, username: `user${uid}` });

  const h = {
    bot, api, sql, clock, alarm,
    async msg(uid, text, extra = {}) {
      const message = { message_id: ++messageId, from: user(uid), chat: { id: uid, type: "private" }, ...extra };
      if (text !== null) message.text = text;
      await bot.handleUpdate({ update_id: ++updateId, message });
      return message;
    },
    async cb(uid, data, messageId_ = 777) {
      await bot.handleUpdate({
        update_id: ++updateId,
        callback_query: {
          id: `cb${updateId}`, from: user(uid), data,
          message: { message_id: messageId_, chat: { id: uid, type: "private" } },
        },
      });
    },
    async register(uid, fac = 0, spec = 0, course = 0, lang = "uz") {
      await h.msg(uid, "/start");
      if (bot.db.getState(uid).state === "lang_pick") await h.cb(uid, `lang_${lang}`);
      await h.cb(uid, `reg_fac_${fac}`);
      await h.cb(uid, `reg_spec_${spec}`);
      await h.cb(uid, `reg_course_${course}`);
      await h.cb(uid, "tp_done");
    },
    /** Alarm'larni navbat tugaguncha (yoki limitgacha) "aylantiradi". */
    async runAlarms(max = 50) {
      for (let i = 0; i < max && alarm.at !== null && alarm.at <= clock.now; i++) {
        alarm.at = null;
        await bot.tick();
        if (alarm.at !== null && alarm.at > clock.now) clock.now = alarm.at;
      }
    },
  };
  return h;
}
