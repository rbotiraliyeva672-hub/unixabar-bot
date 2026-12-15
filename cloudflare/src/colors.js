// Tugmalar rangi (Bot API 9.4: `style` — "primary" ko'k, "success" yashil, "danger" qizil).
// Barcha klaviaturalar Telegram'ga yuborilishidan oldin shu yerdan o'tadi, shuning uchun
// botdagi har bir tugma rangli bo'ladi. Ma'no bo'yicha: tasdiq — yashil, bekor/o'chirish — qizil,
// navigatsiya — ko'k; ro'yxatlarda ko'k va yashil almashinadi.
import { MENU_ACTIONS } from "./i18n.js";

export const STYLES = ["primary", "success", "danger"];

const EXACT = {
  // tasdiq va asosiy amallar
  bc_send: "success", bc_course_all: "success", bc_target_all: "success", bc_own_fac: "success",
  bc_t_ack: "success", adm_add: "success", adm_role_super: "success", pnl_new: "success",
  pnl_stats: "success", pnl_export: "success", set_lang: "success", ack_done: "success", lang_uz: "success",
  // navigatsiya va sozlamalar
  bc_back_main: "primary", reg_back_fac: "primary", reg_back_spec: "primary", bc_preview: "primary",
  pnl_home: "primary", pnl_hist: "primary", pnl_sched: "primary", pnl_admins: "primary",
  bc_schedule: "primary", bc_t_silent: "primary", bc_edit: "primary", reg_change: "primary",
  adm_role_faculty: "primary", lang_ru: "primary",
  // bekor qilish
  bc_cancel: "danger", adm_cancel: "danger", lang_en: "danger",
  // mavzular: muhim — qizil, tayyor — yashil
  leave_ask: "danger", leave_yes: "danger", leave_no: "primary",
  pnl_reads: "success", tp_done: "success", set_topics: "success", tp_t_muhim: "danger", bc_topic_muhim: "danger",
};

const PREFIX = [
  [/^ack_\d/, "success"],
  [/^bh_\d/, "primary"],
  [/^rdcsv_\d/, "success"],
  [/^(br|bry)_\d/, "danger"],
  [/^sc_cancel_/, "danger"],
  [/^adm_del_/, "danger"],
];

const MENU_STYLE = {
  archive: "primary", ask: "success", profile: "success", support: "danger", help: "primary", admin: "danger",
};

const ALTERNATE = ["primary", "success"];

function inlineStyle(button, index) {
  const data = button.callback_data;
  if (data) {
    if (EXACT[data]) return EXACT[data];
    for (const [re, style] of PREFIX) if (re.test(data)) return style;
  }
  return ALTERNATE[index % ALTERNATE.length];
}

/** reply_markup ichidagi har bir tugmaga rang beradi (mavjud `style` saqlanadi). */
export function colorize(markup) {
  if (!markup || typeof markup !== "object") return markup;
  if (Array.isArray(markup.inline_keyboard)) {
    let i = 0;
    return {
      ...markup,
      inline_keyboard: markup.inline_keyboard.map((row) =>
        row.map((b) => ({ ...b, style: b.style ?? inlineStyle(b, i++) }))),
    };
  }
  if (Array.isArray(markup.keyboard)) {
    let i = 0;
    return {
      ...markup,
      keyboard: markup.keyboard.map((row) =>
        row.map((b) => {
          const btn = typeof b === "string" ? { text: b } : b;
          const style = btn.style ?? MENU_STYLE[MENU_ACTIONS[btn.text]] ?? ALTERNATE[i % 2];
          i += 1;
          return { ...btn, style };
        })),
    };
  }
  return markup;
}

/** Telegram API klientini o'raydi: har bir so'rovdagi reply_markup avtomatik rangli bo'ladi. */
export function withColoredButtons(api) {
  const prep = (params) => (params?.reply_markup ? { ...params, reply_markup: colorize(params.reply_markup) } : params);
  // Ehtiyot chorasi: agar Telegram `style` maydonini rad etsa, rangsiz qayta yuboramiz — bot to'xtamaydi.
  const isMarkupError = (e) => e?.code === 400 && /reply.?markup|keyboard|button|style/i.test(String(e.message));
  const call = async (method, params) => {
    try {
      return await api.call(method, prep(params));
    } catch (e) {
      if (params?.reply_markup && isMarkupError(e)) return api.call(method, params);
      throw e;
    }
  };
  return {
    call,
    safe: async (method, params) => {
      try {
        return await call(method, params);
      } catch (e) {
        if (!String(e?.message).includes("message is not modified")) console.log(`[tg] ${method}: ${e?.message}`);
        return null;
      }
    },
    sendDocument: (...args) => api.sendDocument(...args),
  };
}
