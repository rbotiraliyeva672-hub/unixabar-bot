// Telegram Bot API uchun yupqa klient.

export class TelegramError extends Error {
  constructor(description, code, retryAfter) {
    super(description);
    this.name = "TelegramError";
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export class TelegramApi {
  constructor(token, fetchImpl = (...a) => fetch(...a)) {
    this.base = `https://api.telegram.org/bot${token}`;
    this.fetch = fetchImpl;
  }

  async call(method, params = {}) {
    const res = await this.fetch(`${this.base}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params),
    });
    return this.#parse(res);
  }

  /** Xatoni log qiladi va null qaytaradi — foydalanuvchi oqimini to'xtatmaslik uchun. */
  async safe(method, params) {
    try {
      return await this.call(method, params);
    } catch (e) {
      if (!String(e.message).includes("message is not modified")) {
        console.log(`[tg] ${method}: ${e.message}`);
      }
      return null;
    }
  }

  async sendDocument(chatId, filename, content, caption, mime = "application/octet-stream") {
    const form = new FormData();
    form.append("chat_id", String(chatId));
    if (caption) {
      form.append("caption", caption);
      form.append("parse_mode", "HTML");
    }
    form.append("document", new Blob([content], { type: mime }), filename);
    const res = await this.fetch(`${this.base}/sendDocument`, { method: "POST", body: form });
    return this.#parse(res);
  }

  async #parse(res) {
    let data;
    try {
      data = await res.json();
    } catch {
      throw new TelegramError(`HTTP ${res.status}`, res.status);
    }
    if (!data.ok) throw new TelegramError(data.description, data.error_code, data.parameters?.retry_after);
    return data.result;
  }
}
