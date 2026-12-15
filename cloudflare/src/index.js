// UniXabar — Cloudflare Worker kirish nuqtasi.
// Worker Telegram webhook'ini qabul qiladi va yagona Durable Object'ga (BotCore) uzatadi.
// Barcha ma'lumotlar shu Durable Object'ning SQLite bazasida saqlanadi.
import { DurableObject } from "cloudflare:workers";
import { Bot } from "./bot.js";
import { Db } from "./db.js";
import { TelegramApi } from "./telegram.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const stub = env.BOT.get(env.BOT.idFromName("main"));

    if (request.method === "POST" && url.pathname === "/webhook") {
      if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      let update;
      try {
        update = await request.json();
      } catch {
        return new Response("bad request", { status: 400 });
      }
      try {
        await stub.handleUpdate(update);
      } catch (e) {
        // Telegram qayta yubormasligi uchun baribir 200 qaytaramiz
        console.error("[worker] handleUpdate:", e?.stack || e);
      }
      return new Response("ok");
    }

    if (request.method === "POST" && url.pathname === "/setup") {
      if (request.headers.get("X-Setup-Secret") !== env.WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      return Response.json(await stub.setup(url.origin));
    }

    // Faqat umumlashtirilgan raqamlar (ism/ID yo'q) — tadqiqot sahifasi uchun; maxfiy kalit bilan
    if (url.pathname === "/report") {
      if (request.headers.get("X-Setup-Secret") !== env.WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      return Response.json(await stub.report());
    }

    if (url.pathname === "/health") {
      return Response.json(await stub.health());
    }

    return new Response("UniXabar bot ishlayapti ✅", {
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  },
};

export class BotCore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.bot = new Bot({
      db: new Db(ctx.storage.sql),
      api: new TelegramApi(env.BOT_TOKEN),
      alarms: {
        get: () => ctx.storage.getAlarm(),
        set: (t) => ctx.storage.setAlarm(t),
      },
      env,
    });
    ctx.blockConcurrencyWhile(async () => this.bot.init());
  }

  handleUpdate(update) {
    return this.bot.handleUpdate(update);
  }

  setup(origin) {
    return this.bot.setup(origin);
  }

  health() {
    const db = this.bot.db;
    return {
      ok: true,
      schema: Number(db.q1("SELECT value FROM meta WHERE key = 'schema_version'")?.value ?? 0),
      running: !!db.runningJob(),
      scheduled: db.scheduledList(null).length,
    };
  }

  report() {
    const db = this.bot.db;
    const count = (sql, ...a) => db.q1(sql, ...a)?.n ?? 0;
    return {
      generated_at: new Date().toISOString(),
      users: {
        total: count("SELECT COUNT(*) AS n FROM users"),
        active: count("SELECT COUNT(*) AS n FROM users WHERE is_active = 1"),
        by_faculty: db.q("SELECT faculty, COUNT(*) AS n FROM users GROUP BY faculty ORDER BY n DESC"),
        by_course: db.q("SELECT course, COUNT(*) AS n FROM users GROUP BY course ORDER BY course"),
        by_lang: db.q("SELECT p.lang, COUNT(*) AS n FROM users u LEFT JOIN prefs p ON p.user_id = u.user_id GROUP BY p.lang"),
        by_day: db.q("SELECT substr(registered_at, 1, 10) AS day, COUNT(*) AS n FROM users GROUP BY day ORDER BY day"),
      },
      topic_mutes: db.q("SELECT topic, COUNT(*) AS n FROM topic_mutes GROUP BY topic"),
      admins: db.q("SELECT role, COUNT(*) AS n FROM admins GROUP BY role"),
      broadcasts: db.q(`SELECT b.id, b.status, b.aud_type, b.aud_course, b.aud_topic, b.total, b.success, b.blocked,
          b.failed, b.ack, b.silent, b.started_at, b.recalled_count,
          (SELECT COUNT(*) FROM acks a WHERE a.job_id = b.id) AS acks,
          (SELECT COUNT(*) FROM acks a WHERE a.job_id = b.id AND a.at - b.started_at <= 3600000) AS acks_1h,
          (SELECT COUNT(*) FROM acks a WHERE a.job_id = b.id AND a.at - b.started_at <= 86400000) AS acks_24h
        FROM broadcasts b ORDER BY b.id`),
      questions: {
        total: count("SELECT COUNT(*) AS n FROM questions"),
        answered: count("SELECT COUNT(*) AS n FROM questions WHERE answered_at IS NOT NULL"),
      },
    };
  }

  alarm() {
    return this.bot.tick();
  }
}
