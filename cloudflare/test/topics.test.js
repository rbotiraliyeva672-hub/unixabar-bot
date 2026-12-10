import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBot, SUPER } from "./helpers.js";
import { t } from "../src/i18n.js";
import { audienceWhere, audienceMatches } from "../src/utils.js";

test("audienceWhere: mavzu bo'yicha o'chirganlar chiqariladi, «muhim» — hammaga", () => {
  const w = audienceWhere({ type: "all", topic: "contests" });
  assert.match(w.clause, /topic_mutes/);
  assert.deepEqual(w.args, ["contests"]);
  assert.doesNotMatch(audienceWhere({ type: "all", topic: "muhim" }).clause, /topic_mutes/);
  assert.equal(audienceMatches({ type: "all", topic: "contests" }, {}, ["contests"]), false);
  assert.equal(audienceMatches({ type: "all", topic: "muhim" }, {}, ["contests"]), true);
});

test("ro'yxatdan o'tishda mavzular qadami: o'chirish/yoqish, «muhim» qulflangan", async () => {
  const h = makeBot();
  await h.msg(101, "/start");
  await h.cb(101, "lang_uz");
  await h.cb(101, "reg_fac_0");
  await h.cb(101, "reg_spec_0");
  await h.cb(101, "reg_course_0");
  assert.equal(h.bot.db.getState(101).state, "reg_topics");
  assert.ok(h.bot.db.getUser(101), "profil mavzulardan oldin saqlanadi");

  await h.cb(101, "tp_t_contests");
  await h.cb(101, "tp_t_grants");
  await h.cb(101, "tp_t_grants"); // qayta yoqildi
  assert.deepEqual(h.bot.db.mutedTopics(101), ["contests"]);

  await h.cb(101, "tp_t_muhim");
  assert.equal(h.api.of("answerCallbackQuery").at(-1).text, t("uz", "topics.locked"));
  assert.deepEqual(h.bot.db.mutedTopics(101), ["contests"]);

  await h.cb(101, "tp_done");
  assert.equal(h.bot.db.getState(101).state, null);
  assert.ok(h.api.to(101).at(-1).reply_markup.keyboard, "asosiy menyu yuborildi");

  // profil: mavzular ko'rinadi, /topics orqali o'zgartirish
  await h.msg(101, "/me");
  assert.match(h.api.lastText(101), /Mavzular:/);
  await h.msg(101, "/topics");
  await h.cb(101, "tp_t_contests");
  await h.cb(101, "tp_done");
  assert.deepEqual(h.bot.db.mutedTopics(101), []);
});

test("e'lon mavzusi: obunani o'chirganlarga bormaydi, «muhim» hammaga boradi", async () => {
  const h = makeBot();
  await h.register(101);
  await h.register(102);
  await h.register(103);
  h.bot.db.setTopicMuted(102, "contests", true);
  h.bot.db.setTopicMuted(103, "contests", true);
  h.bot.db.setTopicMuted(103, "muhim", true); // nazariy holat — baribir e'tiborsiz

  const send = async (topic) => {
    h.api.reset();
    await h.msg(SUPER, "/broadcast");
    await h.cb(SUPER, "bc_target_all");
    await h.cb(SUPER, "bc_course_all");
    await h.cb(SUPER, `bc_topic_${topic}`);
    await h.msg(SUPER, "E'lon");
    await h.cb(SUPER, "bc_send");
    await h.runAlarms();
    return h.api.of("copyMessage").map((c) => c.chat_id).sort();
  };

  assert.deepEqual(await send("contests"), [101]);
  assert.deepEqual(await send("muhim"), [101, 102, 103]);
  assert.match(h.bot.db.getJob(1).target, /Tanlovlar/);

  // arxiv ham mavzuni hisobga oladi
  h.api.reset();
  await h.msg(102, t("uz", "menu.archive"));
  assert.equal(h.api.to(102, "copyMessage").length, 1, "faqat «muhim» e'lon ko'rinadi");

  // statistika: mavzular bo'yicha obunachilar
  await h.msg(SUPER, "/stats");
  assert.match(h.api.lastText(SUPER), /Tanlovlar va «Zakovat»: <b>1<\/b>/);
});
