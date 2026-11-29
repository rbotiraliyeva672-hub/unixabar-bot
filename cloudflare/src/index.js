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

  alarm() {
    return this.bot.tick();
  }
}
