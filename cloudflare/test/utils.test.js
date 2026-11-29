import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseScheduleTime, formatTime, audienceWhere, audienceMatches, canTarget, describeAudience, toCsv, parseCommand,
} from "../src/utils.js";

// 2026-11-30 11:00 Toshkent = 06:00 UTC
const NOW = Date.UTC(2026, 10, 30, 6, 0);

test("parseScheduleTime: faqat vaqt — bugun", () => {
  const r = parseScheduleTime("14:30", NOW);
  assert.equal(r.ok, true);
  assert.equal(formatTime(r.at), "30.11.2026 14:30");
});

test("parseScheduleTime: o'tib ketgan vaqt — ertaga", () => {
  const r = parseScheduleTime("09:00", NOW);
  assert.equal(r.ok, true);
  assert.equal(formatTime(r.at), "01.12.2026 09:00");
});

test("parseScheduleTime: sana bilan va yil o'tishi", () => {
  assert.equal(formatTime(parseScheduleTime("05.12 08:15", NOW).at), "05.12.2026 08:15");
  assert.equal(formatTime(parseScheduleTime("2.12.2026 7.05", NOW).at), "02.12.2026 07:05");
  // Dekabr oxirida "05.01" — keyingi yil
  const dec = Date.UTC(2026, 11, 25, 6, 0);
  assert.equal(formatTime(parseScheduleTime("05.01 10:00", dec).at), "05.01.2027 10:00");
});

test("parseScheduleTime: xatolar", () => {
  assert.deepEqual(parseScheduleTime("ertaga", NOW), { ok: false, error: "format" });
  assert.deepEqual(parseScheduleTime("25:00", NOW), { ok: false, error: "format" });
  assert.deepEqual(parseScheduleTime("31.02 10:00", NOW), { ok: false, error: "format" });
  assert.deepEqual(parseScheduleTime("29.11.2026 10:00", NOW), { ok: false, error: "past" });
  assert.deepEqual(parseScheduleTime("30.01.2027 10:00", NOW), { ok: false, error: "far" });
});

test("audienceWhere va audienceMatches bir xil natija beradi", () => {
  const a = { type: "specialty", faculty: "F", specialty: "S", course: "2-kurs" };
  assert.deepEqual(audienceWhere(a), {
    clause: "is_active = 1 AND faculty = ? AND specialty = ? AND course = ?", args: ["F", "S", "2-kurs"],
  });
  assert.equal(audienceMatches(a, { faculty: "F", specialty: "S", course: "2-kurs" }), true);
  assert.equal(audienceMatches(a, { faculty: "F", specialty: "S", course: "1-kurs" }), false);
  assert.equal(audienceMatches({ type: "all", course: null }, { faculty: "X" }), true);
  assert.equal(audienceWhere({ type: "bogus" }).clause.includes("0"), true);
});

test("canTarget: fakultet admini faqat o'z fakultetiga", () => {
  const fa = { role: "faculty_admin", faculty: "F" };
  assert.equal(canTarget(fa, { type: "faculty", faculty: "F" }), true);
  assert.equal(canTarget(fa, { type: "specialty", faculty: "F", specialty: "S" }), true);
  assert.equal(canTarget(fa, { type: "all" }), false);
  assert.equal(canTarget(fa, { type: "faculty", faculty: "G" }), false);
  assert.equal(canTarget(null, { type: "all" }), false);
  assert.equal(canTarget({ role: "super_admin" }, { type: "all" }), true);
});

test("describeAudience", () => {
  assert.equal(describeAudience({ type: "all", course: "1-kurs" }), "📢 Barcha talabalar · 1-kurs");
  assert.equal(describeAudience({ type: "faculty", faculty: "F" }), "🏛 F");
});

test("toCsv: BOM, qochirish", () => {
  const csv = toCsv(["a", "b"], [[1, 'x,"y"'], [null, "ok"]]);
  assert.equal(csv, '﻿a,b\r\n1,"x,""y"""\r\n,ok\r\n');
});

test("parseCommand: @botname va argumentlar", () => {
  assert.deepEqual(parseCommand("/AddAdmin@UniXabar_bot 123"), { name: "addadmin", args: "123" });
  assert.equal(parseCommand("salom"), null);
});
