// Statik sozlamalar: fakultetlar, kurslar, limitlar, buyruqlar.

export const FACULTIES = {
  "Aniq fanlar fakulteti": [
    "Amaliy matematika",
    "Axborot tizimlari va texnologiyalari",
    "Fizika",
    "Matematika",
    "Sun’iy intellekt",
  ],
  "Tabiiy fanlar fakulteti": [
    "Biologiya",
    "Ekologiya va atrof-muhit muhofazasi",
    "Geografiya",
    "Kimyo",
  ],
  "Gumanitar fanlar fakulteti": [
    "Inson resurslarini boshqarish",
    "Iqtisodiyot",
    "Menejment",
    "Milliy g'oya, ma'naviyat asoslari va huquq ta'limi",
    "O'zbek tili va adabiyoti",
    "Rus tili va adabiyoti",
    "Tarix",
    "Xorijiy til va adabiyoti: ingliz tili",
    "Xorijiy til va adabiyoti: nemis tili",
  ],
  "Pedagogika fakulteti": [
    "Maxsus pedagogika: logopediya",
    "Maxsus pedagogika: oligofrenopedagogika",
    "Maxsus pedagogika: surdopedagogika",
    "Maxsus pedagogika: surdotarjimonlik faoliyati",
    "Maxsus pedagogika: tiflopedagogika",
    "Pedagogika",
    "Psixologiya",
    "Texnologik ta'lim",
  ],
  "Maktabgacha va boshlang'ich ta'lim fakulteti": [
    "Boshlang'ich ta'lim",
    "Maktabgacha ta'lim",
  ],
  "Jismoniy madaniyat fakulteti": [
    "Chaqiriqqacha harbiy ta'lim",
    "Jismoniy madaniyat",
  ],
  "San'atshunoslik fakulteti": [
    "Dizayn: interyer dizayni",
    "Dizayn: libos va gazlamalar",
    "Musiqa ta'limi",
    "Tasviriy san'at va muhandislik grafikasi",
  ],
  "Turizm fakulteti": [
    "Turizm va mehmondo'stlik",
  ],
};
export const FACULTY_NAMES = Object.keys(FACULTIES);

export const COURSES = ["1-kurs", "2-kurs", "3-kurs", "4-kurs", "Magistratura"];

// Cloudflare Workers Free: bitta chaqiruvda 50 tagacha tashqi so'rov.
// Bitta alarm = bitta bo'lak (≤25 Telegram so'rovi) + bir nechta xizmat so'rovi.
export const CHUNK_SIZE = 25;
export const ALBUM_WAIT_MS = 1500;
export const TICK_MS = 1000;
export const RECALL_WINDOW_MS = 47 * 3600 * 1000; // Telegram: 48 soatdan eski xabarni o'chirib bo'lmaydi
export const MAX_SCHEDULE_DAYS = 30;
export const TZ_OFFSET_MIN = 5 * 60; // Toshkent, UTC+5
export const QUESTION_COOLDOWN_MS = 60 * 1000;
export const QUESTION_MAX_LEN = 1500;
export const ARCHIVE_LIMIT = 5;
export const ARCHIVE_DAYS = 30;
export const WELCOME_NEWS_LIMIT = 3; // yangi talabaga ro'yxatdan keyin darhol
export const HISTORY_LIMIT = 10;

export const ALLOWED_UPDATES = ["message", "callback_query", "my_chat_member"];

// Texnik yordam — har bir xabar ostida va /support bo'limida ko'rsatiladi
export const SUPPORT_USERNAMES = ["btrlvxlll12", "whiiyh"];

// Bildirishnoma mavzulari. "muhim" — majburiy: undan obunani o'chirib bo'lmaydi.
// Yangi mavzuni faqat ro'yxat OXIRIGA qo'shing (kalitlar tugmalarda ishlatiladi).
export const TOPICS = ["muhim", "study", "contests", "events", "grants"];
export const MANDATORY_TOPIC = "muhim";
export const TOPIC_ICONS = { muhim: "📌", study: "📚", contests: "🏆", events: "🎉", grants: "🎓" };
