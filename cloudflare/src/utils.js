// Sof funksiyalar: formatlash, auditoriya, vaqt, CSV. Tashqi bog'liqliklarsiz — testlash oson.
import { TZ_OFFSET_MIN, MAX_SCHEDULE_DAYS, MANDATORY_TOPIC, TOPIC_ICONS } from "./config.js";
import { t, courseLabel } from "./i18n.js";

export const esc = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const fullName = (u) => [u.first_name, u.last_name].filter(Boolean).join(" ");

export const btn = (text, data) => ({ text, callback_data: data });
export const column = (buttons) => ({ inline_keyboard: buttons.filter(Boolean).map((b) => [b]) });
export const single = (text, data) => column([btn(text, data)]);

export function pick(items, data, prefix) {
  const raw = data.slice(prefix.length);
  if (/^\d+$/.test(raw) && Number(raw) < items.length) return items[Number(raw)];
  return null;
}

export function idFrom(data, prefix) {
  const raw = data.slice(prefix.length);
  return /^\d+$/.test(raw) ? Number(raw) : null;
}

export function parseCommand(text) {
  if (!text || !text.startsWith("/")) return null;
  const [first, ...rest] = text.trim().split(/\s+/);
  return { name: first.slice(1).split("@")[0].toLowerCase(), args: rest.join(" ") };
}

// ----------------------------- auditoriya ---------------------------------
// Auditoriya: { type: "all" | "faculty" | "specialty", faculty, specialty, course }
// course = null — barcha kurslar.

export function describeAudience(a, lang = "uz") {
  let s;
  if (a.type === "all") s = t(lang, "aud.all");
  else if (a.type === "faculty") s = `🏛 ${a.faculty}`;
  else s = `🎯 ${a.faculty} — ${a.specialty}`;
  if (a.course) s += ` · ${courseLabel(lang, a.course)}`;
  if (a.topic) s += ` · ${topicLabel(lang, a.topic)}`;
  return s;
}

export function audienceWhere(a) {
  const parts = ["is_active = 1"];
  const args = [];
  if (a.type === "faculty" || a.type === "specialty") {
    parts.push("faculty = ?");
    args.push(a.faculty);
  }
  if (a.type === "specialty") {
    parts.push("specialty = ?");
    args.push(a.specialty);
  }
  if (!["all", "faculty", "specialty"].includes(a.type)) parts.push("0");
  if (a.course) {
    parts.push("course = ?");
    args.push(a.course);
  }
  // Mavzu: obunani o'chirganlar chiqarib tashlanadi; "muhim" — hammaga
  if (a.topic && a.topic !== MANDATORY_TOPIC) {
    parts.push("user_id NOT IN (SELECT user_id FROM topic_mutes WHERE topic = ?)");
    args.push(a.topic);
  }
  return { clause: parts.join(" AND "), args };
}

/** Talaba shu auditoriyaga kiradimi (arxiv uchun). */
export function audienceMatches(a, user, muted = []) {
  if (a.topic && a.topic !== MANDATORY_TOPIC && muted.includes(a.topic)) return false;
  if (a.type === "faculty" && user.faculty !== a.faculty) return false;
  if (a.type === "specialty" && (user.faculty !== a.faculty || user.specialty !== a.specialty)) return false;
  if (!["all", "faculty", "specialty"].includes(a.type)) return false;
  if (a.course && user.course !== a.course) return false;
  return true;
}

/** Admin shu auditoriyaga e'lon yuborishga haqlimi. */
export function canTarget(admin, a) {
  if (!admin) return false;
  if (admin.role === "super_admin") return ["all", "faculty", "specialty"].includes(a.type);
  if (admin.role === "faculty_admin") {
    return ["faculty", "specialty"].includes(a.type) && a.faculty === admin.faculty;
  }
  return false;
}

export const topicLabel = (lang, topic) => `${TOPIC_ICONS[topic] ?? "•"} ${t(lang, `topic.${topic}`)}`;

// ----------------------------- vaqt (Toshkent) ----------------------------

const pad = (n) => String(n).padStart(2, "0");

export function formatTime(ms) {
  const d = new Date(ms + TZ_OFFSET_MIN * 60000);
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function formatShort(ms) {
  const d = new Date(ms + TZ_OFFSET_MIN * 60000);
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/**
 * Toshkent vaqtidagi matnni UTC millisekundga aylantiradi.
 * Formatlar: "14:30" (bugun yoki ertaga), "25.12 14:30", "25.12.2026 14:30".
 * Natija: { ok: true, at } yoki { ok: false, error }.
 */
export function parseScheduleTime(text, nowMs) {
  const m = String(text).trim().match(/^(?:(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?\s+)?(\d{1,2})[:.](\d{2})$/);
  if (!m) return { ok: false, error: "format" };
  const [, dd, mm, yyyy, hh, min] = m;
  const H = Number(hh), M = Number(min);
  if (H > 23 || M > 59) return { ok: false, error: "format" };

  const local = new Date(nowMs + TZ_OFFSET_MIN * 60000); // "soxta UTC" = Toshkent vaqti
  let year = local.getUTCFullYear();
  let month = local.getUTCMonth();
  let day = local.getUTCDate();
  if (dd) {
    day = Number(dd);
    month = Number(mm) - 1;
    if (yyyy) year = Number(yyyy);
    if (month < 0 || month > 11 || day < 1 || day > 31) return { ok: false, error: "format" };
  }
  let at = Date.UTC(year, month, day, H, M) - TZ_OFFSET_MIN * 60000;
  const check = new Date(at + TZ_OFFSET_MIN * 60000);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month) return { ok: false, error: "format" };

  if (!dd && at <= nowMs) at += 24 * 3600 * 1000; // faqat vaqt — o'tib ketgan bo'lsa ertaga
  if (dd && !yyyy && at <= nowMs - 60000) {
    at = Date.UTC(year + 1, month, day, H, M) - TZ_OFFSET_MIN * 60000; // masalan, dekabrda "05.01"
  }
  if (at <= nowMs) return { ok: false, error: "past" };
  if (at - nowMs > MAX_SCHEDULE_DAYS * 24 * 3600 * 1000) return { ok: false, error: "far" };
  return { ok: true, at };
}

// ----------------------------- CSV ----------------------------------------

export function toCsv(header, rows) {
  const cell = (v) => {
    const s = String(v ?? "");
    return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header, ...rows].map((r) => r.map(cell).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n"; // BOM — Excel UTF-8 ni to'g'ri ochishi uchun
}

export const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0);
