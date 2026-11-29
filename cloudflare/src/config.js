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
export const HISTORY_LIMIT = 10;

export const ALLOWED_UPDATES = ["message", "callback_query", "my_chat_member"];

export const MENU = {
  archive: "📢 So'nggi e'lonlar",
  ask: "✉️ Savol yuborish",
  profile: "👤 Profil",
  help: "ℹ️ Yordam",
  admin: "🛠 Admin panel",
};

export const USER_COMMANDS = [
  { command: "start", description: "Bosh menyu / ro'yxatdan o'tish" },
  { command: "me", description: "Mening ma'lumotlarim" },
  { command: "news", description: "So'nggi e'lonlar" },
  { command: "ask", description: "Adminga savol yuborish" },
  { command: "help", description: "Yordam" },
  { command: "cancel", description: "Joriy amalni bekor qilish" },
];
export const FACULTY_ADMIN_COMMANDS = [
  ...USER_COMMANDS,
  { command: "admin", description: "Admin panel" },
  { command: "broadcast", description: "E'lon yuborish" },
  { command: "history", description: "E'lonlar tarixi" },
  { command: "scheduled", description: "Rejalashtirilgan e'lonlar" },
  { command: "stats", description: "Statistika" },
  { command: "export", description: "Talabalar ro'yxati (CSV)" },
];
export const SUPER_ADMIN_COMMANDS = [
  ...FACULTY_ADMIN_COMMANDS,
  { command: "addadmin", description: "Admin tayinlash" },
  { command: "admins", description: "Adminlar ro'yxati" },
  { command: "removeadmin", description: "Adminni olib tashlash" },
];
