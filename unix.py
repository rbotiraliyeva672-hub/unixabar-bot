import asyncio
import logging
import os
import sqlite3
from html import escape

from dotenv import load_dotenv
from aiogram import Bot, Dispatcher, types, F
from aiogram.exceptions import (
    TelegramBadRequest,
    TelegramForbiddenError,
    TelegramRetryAfter,
)
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.fsm.context import FSMContext
from aiogram.fsm.state import State, StatesGroup
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import BotCommand, BotCommandScopeChat
from aiogram.utils.keyboard import InlineKeyboardBuilder

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Sozlamalar: .env (yoki .env.txt) faylidan
for _env_name in (".env", ".env.txt"):
    _env_path = os.path.join(BASE_DIR, _env_name)
    if os.path.exists(_env_path):
        load_dotenv(_env_path)
        break

FACULTIES = {
    "Aniq fanlar fakulteti": [
        "Amaliy matematika",
        "Axborot tizimlari va texnologiyalari",
        "Fizika",
        "Matematika",
        "Sun’iy intellekt"
    ],
    "Tabiiy fanlar fakulteti": [
        "Biologiya",
        "Ekologiya va atrof-muhit muhofazasi",
        "Geografiya",
        "Kimyo"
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
        "Xorijiy til va adabiyoti: nemis tili"
    ],
    "Pedagogika fakulteti": [
        "Maxsus pedagogika: logopediya",
        "Maxsus pedagogika: oligofrenopedagogika",
        "Maxsus pedagogika: surdopedagogika",
        "Maxsus pedagogika: surdotarjimonlik faoliyati",
        "Maxsus pedagogika: tiflopedagogika",
        "Pedagogika",
        "Psixologiya",
        "Texnologik ta'lim"
    ],
    "Maktabgacha va boshlang'ich ta'lim fakulteti": [
        "Boshlang'ich ta'lim",
        "Maktabgacha ta'lim"
    ],
    "Jismoniy madaniyat fakulteti": [
        "Chaqiriqqacha harbiy ta'lim",
        "Jismoniy madaniyat"
    ],
    "San'atshunoslik fakulteti": [
        "Dizayn: interyer dizayni",
        "Dizayn: libos va gazlamalar",
        "Musiqa ta'limi",
        "Tasviriy san'at va muhandislik grafikasi"
    ],
    "Turizm fakulteti": [
        "Turizm va mehmondo'stlik"
    ]
}
FACULTY_NAMES = list(FACULTIES)

BATCH_SIZE = 25          # bir soniyada yuboriladigan xabarlar (Telegram limiti ~30/s)
ALBUM_WAIT_SECONDS = 1.5  # albom (bir nechta rasm) qismlarini yig'ish uchun kutish
PROGRESS_EVERY_BATCHES = 4

BOT_TOKEN = os.getenv("BOT_TOKEN")
if not BOT_TOKEN:
    raise ValueError("BOT_TOKEN topilmadi! .env faylini tekshiring.")

SUPER_ADMIN_ID = int(os.getenv("SUPER_ADMIN_ID", "7236627973"))
DB_PATH = os.getenv("DB_PATH", os.path.join(BASE_DIR, "bot_database.db"))

# ---------------------------------------------------------------------------
# Ma'lumotlar bazasi
# ---------------------------------------------------------------------------

conn = sqlite3.connect(DB_PATH, check_same_thread=False)
conn.execute("PRAGMA journal_mode=WAL;")
conn.executescript("""
CREATE TABLE IF NOT EXISTS users (
    user_id INTEGER PRIMARY KEY,
    username TEXT,
    full_name TEXT,
    faculty TEXT,
    specialty TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    registered_at TEXT
);
CREATE TABLE IF NOT EXISTS admins (
    user_id INTEGER PRIMARY KEY,
    role TEXT,
    faculty TEXT
);
CREATE TABLE IF NOT EXISTS broadcasts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER,
    target TEXT,
    total INTEGER,
    success INTEGER,
    blocked INTEGER,
    failed INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
""")
# Eski bazani yangi ustunlar bilan yangilash
_user_cols = {row[1] for row in conn.execute("PRAGMA table_info(users)")}
if "is_active" not in _user_cols:
    conn.execute("ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1")
if "registered_at" not in _user_cols:
    conn.execute("ALTER TABLE users ADD COLUMN registered_at TEXT")
conn.commit()


def add_admin(user_id: int, role: str, faculty: str = None):
    conn.execute("""
    INSERT INTO admins (user_id, role, faculty)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
        role=excluded.role,
        faculty=excluded.faculty
    """, (user_id, role, faculty))
    conn.commit()


def remove_admin(user_id: int) -> bool:
    cur = conn.execute("DELETE FROM admins WHERE user_id = ?", (user_id,))
    conn.commit()
    return cur.rowcount > 0


def get_admin_info(user_id: int):
    row = conn.execute("SELECT role, faculty FROM admins WHERE user_id = ?", (user_id,)).fetchone()
    if row:
        return {"role": row[0], "faculty": row[1]}
    return None


def list_admins():
    rows = conn.execute("""
    SELECT a.user_id, a.role, a.faculty, u.full_name, u.username
    FROM admins a LEFT JOIN users u ON u.user_id = a.user_id
    ORDER BY a.role DESC, a.faculty
    """).fetchall()
    return [
        {"user_id": r[0], "role": r[1], "faculty": r[2], "full_name": r[3], "username": r[4]}
        for r in rows
    ]


def is_super_admin(user_id: int) -> bool:
    info = get_admin_info(user_id)
    return bool(info and info["role"] == "super_admin")


def save_user_registration(user_id: int, username: str, full_name: str, faculty: str, specialty: str):
    conn.execute("""
    INSERT INTO users (user_id, username, full_name, faculty, specialty, is_active, registered_at)
    VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET
        username=excluded.username,
        full_name=excluded.full_name,
        faculty=excluded.faculty,
        specialty=excluded.specialty,
        is_active=1
    """, (user_id, username, full_name, faculty, specialty))
    conn.commit()


def get_user(user_id: int):
    row = conn.execute(
        "SELECT user_id, username, full_name, faculty, specialty, is_active FROM users WHERE user_id = ?",
        (user_id,)
    ).fetchone()
    if not row:
        return None
    return {
        "user_id": row[0], "username": row[1], "full_name": row[2],
        "faculty": row[3], "specialty": row[4], "is_active": bool(row[5]),
    }


def touch_user(user_id: int, username: str, full_name: str):
    """Foydalanuvchi qaytib kelganda: ma'lumotlarni yangilash va faollashtirish."""
    conn.execute(
        "UPDATE users SET username = ?, full_name = ?, is_active = 1 WHERE user_id = ?",
        (username, full_name, user_id)
    )
    conn.commit()


def set_user_active(user_id: int, active: bool):
    conn.execute("UPDATE users SET is_active = ? WHERE user_id = ?", (int(active), user_id))
    conn.commit()


def get_target_users(filter_type: str, faculty: str = None, specialty: str = None):
    if filter_type == "all":
        rows = conn.execute("SELECT user_id FROM users WHERE is_active = 1")
    elif filter_type == "faculty":
        rows = conn.execute("SELECT user_id FROM users WHERE is_active = 1 AND faculty = ?", (faculty,))
    elif filter_type == "specialty":
        rows = conn.execute(
            "SELECT user_id FROM users WHERE is_active = 1 AND faculty = ? AND specialty = ?",
            (faculty, specialty)
        )
    else:
        return []
    return [row[0] for row in rows.fetchall()]


def find_user_id(text: str):
    text = text.strip()
    if text.isdigit():
        return int(text)
    row = conn.execute(
        "SELECT user_id FROM users WHERE LOWER(username) = LOWER(?)", (text.lstrip("@"),)
    ).fetchone()
    return row[0] if row else None


def log_broadcast(admin_id: int, target: str, total: int, success: int, blocked: int, failed: int):
    conn.execute(
        "INSERT INTO broadcasts (admin_id, target, total, success, blocked, failed) VALUES (?, ?, ?, ?, ?, ?)",
        (admin_id, target, total, success, blocked, failed)
    )
    conn.commit()


def count_by_specialty():
    """{(fakultet, yo'nalish): faol talabalar soni}"""
    rows = conn.execute(
        "SELECT faculty, specialty, COUNT(*) FROM users WHERE is_active = 1 GROUP BY faculty, specialty"
    ).fetchall()
    return {(r[0], r[1]): r[2] for r in rows}


# ---------------------------------------------------------------------------
# Yordamchi funksiyalar
# ---------------------------------------------------------------------------

bot = Bot(token=BOT_TOKEN)
dp = Dispatcher(storage=MemoryStorage())
# Bot faqat shaxsiy chatlarda ishlaydi
dp.message.filter(F.chat.type == "private")


class RegistrationStates(StatesGroup):
    selecting_faculty = State()
    selecting_specialty = State()


class BroadcastStates(StatesGroup):
    selecting_target_type = State()
    selecting_target_faculty = State()
    selecting_target_specialty = State()
    waiting_for_message = State()
    confirming = State()


class AdminStates(StatesGroup):
    waiting_for_user = State()
    selecting_role = State()
    selecting_faculty = State()


def pick(items, data: str, prefix: str):
    """Callback ma'lumotidan indeks bo'yicha elementni xavfsiz olish."""
    raw = data[len(prefix):]
    if raw.isdigit() and int(raw) < len(items):
        return items[int(raw)]
    return None


def user_label(full_name: str = None, username: str = None, user_id: int = None) -> str:
    parts = []
    if full_name:
        parts.append(escape(full_name))
    if username:
        parts.append(f"@{escape(username)}")
    if user_id is not None:
        parts.append(f"<code>{user_id}</code>")
    return " ".join(parts) or "—"


def profile_text(user: dict) -> str:
    return (
        f"🏛 <b>Fakultet:</b> {escape(user['faculty'] or '—')}\n"
        f"📚 <b>Yo'nalish:</b> {escape(user['specialty'] or '—')}"
    )


def describe_target(filter_type: str, faculty: str = None, specialty: str = None) -> str:
    if filter_type == "all":
        return "📢 Barcha talabalar"
    if filter_type == "faculty":
        return f"🏛 {faculty}"
    return f"🎯 {faculty} — {specialty}"


def target_allowed(admin: dict, filter_type: str, faculty: str) -> bool:
    """Admin tanlangan auditoriyaga e'lon yuborishga haqlimi (server tomonida tekshiruv)."""
    if not admin:
        return False
    if admin["role"] == "super_admin":
        return filter_type in ("all", "faculty", "specialty")
    if admin["role"] == "faculty_admin":
        return filter_type in ("faculty", "specialty") and faculty == admin["faculty"]
    return False


def faculties_keyboard(prefix: str, back_callback: str = None, back_text: str = "⬅️ Orqaga"):
    builder = InlineKeyboardBuilder()
    for idx, faculty in enumerate(FACULTY_NAMES):
        builder.button(text=faculty, callback_data=f"{prefix}{idx}")
    builder.adjust(1)
    if back_callback:
        builder.row(types.InlineKeyboardButton(text=back_text, callback_data=back_callback))
    return builder.as_markup()


def specialties_keyboard(faculty_name: str, prefix: str, back_callback: str):
    builder = InlineKeyboardBuilder()
    for idx, spec in enumerate(FACULTIES[faculty_name]):
        builder.button(text=spec, callback_data=f"{prefix}{idx}")
    builder.adjust(1)
    builder.row(types.InlineKeyboardButton(text="⬅️ Orqaga", callback_data=back_callback))
    return builder.as_markup()


def single_button(text: str, callback_data: str):
    kb = InlineKeyboardBuilder()
    kb.button(text=text, callback_data=callback_data)
    return kb.as_markup()


USER_COMMANDS = [
    BotCommand(command="start", description="Ro'yxatdan o'tish / profil"),
    BotCommand(command="me", description="Mening ma'lumotlarim"),
    BotCommand(command="help", description="Yordam"),
    BotCommand(command="cancel", description="Joriy amalni bekor qilish"),
]
FACULTY_ADMIN_COMMANDS = USER_COMMANDS + [
    BotCommand(command="broadcast", description="E'lon yuborish"),
    BotCommand(command="stats", description="Statistika"),
]
SUPER_ADMIN_COMMANDS = FACULTY_ADMIN_COMMANDS + [
    BotCommand(command="addadmin", description="Admin tayinlash"),
    BotCommand(command="admins", description="Adminlar ro'yxati"),
    BotCommand(command="removeadmin", description="Adminni olib tashlash"),
]


async def refresh_commands(user_id: int):
    """Foydalanuvchining roliga mos buyruqlar menyusini o'rnatish."""
    admin = get_admin_info(user_id)
    scope = BotCommandScopeChat(chat_id=user_id)
    try:
        if not admin:
            await bot.delete_my_commands(scope=scope)
        elif admin["role"] == "super_admin":
            await bot.set_my_commands(SUPER_ADMIN_COMMANDS, scope=scope)
        else:
            await bot.set_my_commands(FACULTY_ADMIN_COMMANDS, scope=scope)
    except Exception:
        # foydalanuvchi botni hali ishga tushirmagan bo'lishi mumkin
        logging.debug("Buyruqlar menyusini o'rnatib bo'lmadi: %s", user_id)


add_admin(SUPER_ADMIN_ID, "super_admin")


# ---------------------------------------------------------------------------
# Umumiy buyruqlar
# ---------------------------------------------------------------------------

@dp.message(CommandStart())
async def cmd_start(message: types.Message, state: FSMContext):
    await state.clear()
    tg_user = message.from_user
    name = escape(tg_user.first_name or "")
    user = get_user(tg_user.id)
    if user and user["faculty"] in FACULTIES:
        touch_user(tg_user.id, tg_user.username or "", tg_user.full_name or "")
        await message.answer(
            f"Assalomu alaykum, <b>{name}</b>!\n\n"
            f"{profile_text(user)}\n\n"
            f"Sizga tegishli e'lonlar shu yerga keladi.",
            reply_markup=single_button("✏️ Ma'lumotlarni o'zgartirish", "reg_change"),
            parse_mode="HTML"
        )
        return
    await state.set_state(RegistrationStates.selecting_faculty)
    await message.answer(
        f"Xush kelibsiz, <b>{name}</b>!\n\n"
        f"UniXabar universitet e'lonlarini aynan sizga tegishli bo'lgan qismida yetkazadi: "
        f"butun universitet, fakultetingiz yoki yo'nalishingiz bo'yicha.\n\n"
        f"Iltimos, fakultetingizni tanlang:",
        reply_markup=faculties_keyboard("reg_fac_"),
        parse_mode="HTML"
    )


@dp.message(Command("help"))
async def cmd_help(message: types.Message):
    text = (
        "ℹ️ <b>UniXabar</b> — universitet e'lonlari boti.\n\n"
        "/start — ro'yxatdan o'tish yoki ma'lumotlarni o'zgartirish\n"
        "/me — mening fakultetim va yo'nalishim\n"
        "/cancel — joriy amalni bekor qilish"
    )
    admin = get_admin_info(message.from_user.id)
    if admin:
        text += (
            "\n\n<b>Admin buyruqlari:</b>\n"
            "/broadcast — e'lon yuborish (matn, rasm, albom, fayl, video...)\n"
            "/stats — talabalar statistikasi"
        )
    if admin and admin["role"] == "super_admin":
        text += (
            "\n/addadmin — admin tayinlash (masalan: <code>/addadmin 123456789</code>)\n"
            "/admins — adminlar ro'yxati\n"
            "/removeadmin — adminni olib tashlash"
        )
    await message.answer(text, parse_mode="HTML")


@dp.message(Command("me"))
async def cmd_me(message: types.Message):
    user = get_user(message.from_user.id)
    if not user:
        await message.answer("Siz hali ro'yxatdan o'tmagansiz. /start buyrug'ini bosing.")
        return
    await message.answer(
        f"👤 <b>Sizning ma'lumotlaringiz</b>\n\n{profile_text(user)}",
        reply_markup=single_button("✏️ Ma'lumotlarni o'zgartirish", "reg_change"),
        parse_mode="HTML"
    )


@dp.message(Command("cancel"))
async def cmd_cancel(message: types.Message, state: FSMContext):
    if await state.get_state() is None:
        await message.answer("Bekor qilinadigan amal yo'q.")
        return
    await state.clear()
    await message.answer("❌ Amal bekor qilindi.")


# ---------------------------------------------------------------------------
# Ro'yxatdan o'tish
# ---------------------------------------------------------------------------

@dp.callback_query(F.data == "reg_change")
async def registration_change(callback: types.CallbackQuery, state: FSMContext):
    await callback.answer()
    await state.clear()
    await state.set_state(RegistrationStates.selecting_faculty)
    await callback.message.edit_text(
        "Fakultetingizni tanlang:",
        reply_markup=faculties_keyboard("reg_fac_")
    )


@dp.callback_query(RegistrationStates.selecting_specialty, F.data == "reg_back_fac")
async def back_to_faculty_selection(callback: types.CallbackQuery, state: FSMContext):
    await callback.answer()
    await state.set_state(RegistrationStates.selecting_faculty)
    await callback.message.edit_text(
        "Iltimos, fakultetingizni qaytadan tanlang:",
        reply_markup=faculties_keyboard("reg_fac_")
    )


@dp.callback_query(RegistrationStates.selecting_faculty, F.data.startswith("reg_fac_"))
async def process_faculty_selection(callback: types.CallbackQuery, state: FSMContext):
    faculty_name = pick(FACULTY_NAMES, callback.data, "reg_fac_")
    if not faculty_name:
        await callback.answer("Ro'yxat yangilangan. /start ni qayta bosing.", show_alert=True)
        return
    await callback.answer()
    await state.update_data(faculty=faculty_name)
    await state.set_state(RegistrationStates.selecting_specialty)
    await callback.message.edit_text(
        f"🏛 Fakultet: <b>{faculty_name}</b>\n\nEndi yo'nalishingizni tanlang:",
        reply_markup=specialties_keyboard(faculty_name, "reg_spec_", "reg_back_fac"),
        parse_mode="HTML"
    )


@dp.callback_query(RegistrationStates.selecting_specialty, F.data.startswith("reg_spec_"))
async def process_specialty_selection(callback: types.CallbackQuery, state: FSMContext):
    data = await state.get_data()
    faculty_name = data.get("faculty")
    specialty_name = pick(FACULTIES.get(faculty_name, []), callback.data, "reg_spec_")
    if not specialty_name:
        await callback.answer("Ro'yxat yangilangan. /start ni qayta bosing.", show_alert=True)
        return
    await callback.answer()
    user = callback.from_user
    save_user_registration(
        user_id=user.id,
        username=user.username or "",
        full_name=user.full_name or "",
        faculty=faculty_name,
        specialty=specialty_name
    )
    await state.clear()
    await callback.message.edit_text(
        f"✅ <b>Muvaffaqiyatli ro'yxatdan o'tdingiz!</b>\n\n"
        f"🏛 <b>Fakultet:</b> {faculty_name}\n"
        f"📚 <b>Yo'nalish:</b> {specialty_name}\n\n"
        f"<i>Endi sizga tegishli e'lonlar shu yerga keladi. "
        f"Ma'lumotlarni o'zgartirish uchun /start yoki /me buyrug'ini bosing.</i>",
        parse_mode="HTML"
    )


# ---------------------------------------------------------------------------
# E'lon yuborish: auditoriyani tanlash
# ---------------------------------------------------------------------------

SUPER_TARGETS = {"bc_target_all", "bc_target_faculty", "bc_target_specialty"}
OWN_TARGETS = {"bc_own_fac", "bc_own_spec"}


def broadcast_menu(admin: dict):
    builder = InlineKeyboardBuilder()
    if admin["role"] == "super_admin":
        builder.button(text="📢 Barcha talabalarga", callback_data="bc_target_all")
        builder.button(text="🏛 Fakultet bo'yicha", callback_data="bc_target_faculty")
        builder.button(text="🎯 Yo'nalish bo'yicha", callback_data="bc_target_specialty")
        builder.button(text="👤 Admin qo'shish", callback_data="adm_add")
    elif admin["role"] == "faculty_admin" and admin["faculty"] in FACULTIES:
        builder.button(text=f"🏛 Butun {admin['faculty']}ga", callback_data="bc_own_fac")
        builder.button(text="🎯 Aniq bir yo'nalishga", callback_data="bc_own_spec")
    builder.button(text="❌ Bekor qilish", callback_data="bc_cancel")
    builder.adjust(1)
    return builder.as_markup()


def broadcast_menu_title(admin: dict) -> str:
    if admin["role"] == "super_admin":
        return "E'lonni kimlarga yubormoqchisiz?"
    return f"<b>{admin['faculty']}</b> bo'yicha e'lon yuborish. Kimlarga yuboramiz?"


async def ask_for_message(callback: types.CallbackQuery, state: FSMContext, target_text: str):
    await state.set_state(BroadcastStates.waiting_for_message)
    await callback.message.edit_text(
        f"<b>{target_text}</b> uchun e'lonni yuboring.\n\n"
        f"<i>Matn, rasm, albom, video, fayl, ovozli xabar — istalgan turdagi xabar bo'lishi mumkin. "
        f"Yuborishdan oldin tasdiqlash so'raladi.</i>",
        reply_markup=single_button("⬅️ Orqaga", "bc_back_main"),
        parse_mode="HTML"
    )


@dp.message(Command("broadcast"))
async def cmd_broadcast_start(message: types.Message, state: FSMContext):
    admin = get_admin_info(message.from_user.id)
    if not admin:
        await message.answer("Sizda e'lon yuborish huquqi yo'q.")
        return
    await state.clear()
    await state.set_state(BroadcastStates.selecting_target_type)
    await message.answer(broadcast_menu_title(admin), reply_markup=broadcast_menu(admin), parse_mode="HTML")


@dp.callback_query(F.data == "bc_cancel")
async def cancel_broadcast(callback: types.CallbackQuery, state: FSMContext):
    await callback.answer("Bekor qilindi")
    await state.clear()
    await callback.message.edit_text("❌ E'lon yuborish bekor qilindi.")


@dp.callback_query(F.data == "bc_back_main")
async def back_to_broadcast_main(callback: types.CallbackQuery, state: FSMContext):
    admin = get_admin_info(callback.from_user.id)
    if not admin:
        await callback.answer("Ruxsat yo'q", show_alert=True)
        return
    await callback.answer()
    await state.clear()
    await state.set_state(BroadcastStates.selecting_target_type)
    await callback.message.edit_text(broadcast_menu_title(admin), reply_markup=broadcast_menu(admin), parse_mode="HTML")


@dp.callback_query(BroadcastStates.selecting_target_type, F.data.in_(SUPER_TARGETS | OWN_TARGETS))
async def process_broadcast_target_type(callback: types.CallbackQuery, state: FSMContext):
    admin = get_admin_info(callback.from_user.id)
    is_super = bool(admin and admin["role"] == "super_admin")
    if not admin or (callback.data in SUPER_TARGETS) != is_super:
        await callback.answer("Ruxsat yo'q", show_alert=True)
        return
    await callback.answer()
    target = callback.data

    if target == "bc_target_all":
        await state.update_data(filter_type="all", target_faculty=None, target_specialty=None)
        await ask_for_message(callback, state, describe_target("all"))
    elif target in ("bc_target_faculty", "bc_target_specialty"):
        mode = "faculty_only" if target == "bc_target_faculty" else "specialty_step"
        await state.update_data(select_mode=mode)
        await state.set_state(BroadcastStates.selecting_target_faculty)
        title = "Qaysi fakultetga yubormoqchisiz?" if mode == "faculty_only" \
            else "Avval yo'nalish tegishli bo'lgan fakultetni tanlang:"
        await callback.message.edit_text(title, reply_markup=faculties_keyboard("bc_fac_", "bc_back_main"))
    elif target == "bc_own_fac":
        fac_name = admin["faculty"]
        await state.update_data(filter_type="faculty", target_faculty=fac_name, target_specialty=None)
        await ask_for_message(callback, state, describe_target("faculty", fac_name))
    elif target == "bc_own_spec":
        fac_name = admin["faculty"]
        await state.update_data(target_faculty=fac_name)
        await state.set_state(BroadcastStates.selecting_target_specialty)
        await callback.message.edit_text(
            "Yo'nalishni tanlang:",
            reply_markup=specialties_keyboard(fac_name, "bc_spec_", "bc_back_main")
        )


@dp.callback_query(BroadcastStates.selecting_target_faculty, F.data.startswith("bc_fac_"))
async def process_bc_faculty(callback: types.CallbackQuery, state: FSMContext):
    if not is_super_admin(callback.from_user.id):
        await callback.answer("Ruxsat yo'q", show_alert=True)
        return
    faculty_name = pick(FACULTY_NAMES, callback.data, "bc_fac_")
    if not faculty_name:
        await callback.answer("Ro'yxat yangilangan. /broadcast ni qayta bosing.", show_alert=True)
        return
    await callback.answer()
    data = await state.get_data()
    await state.update_data(target_faculty=faculty_name)

    if data.get("select_mode") == "specialty_step":
        await state.set_state(BroadcastStates.selecting_target_specialty)
        await callback.message.edit_text(
            f"🏛 Fakultet: <b>{faculty_name}</b>\nEndi yo'nalishni tanlang:",
            reply_markup=specialties_keyboard(faculty_name, "bc_spec_", "bc_back_main"),
            parse_mode="HTML"
        )
    else:
        await state.update_data(filter_type="faculty", target_specialty=None)
        await ask_for_message(callback, state, describe_target("faculty", faculty_name))


@dp.callback_query(BroadcastStates.selecting_target_specialty, F.data.startswith("bc_spec_"))
async def process_bc_specialty(callback: types.CallbackQuery, state: FSMContext):
    data = await state.get_data()
    fac_name = data.get("target_faculty")
    specialty_name = pick(FACULTIES.get(fac_name, []), callback.data, "bc_spec_")
    if not specialty_name:
        await callback.answer("Ro'yxat yangilangan. /broadcast ni qayta bosing.", show_alert=True)
        return
    await callback.answer()
    await state.update_data(filter_type="specialty", target_specialty=specialty_name)
    await ask_for_message(callback, state, describe_target("specialty", fac_name, specialty_name))


# ---------------------------------------------------------------------------
# E'lon yuborish: xabarni qabul qilish, tasdiqlash, yuborish
# ---------------------------------------------------------------------------

album_buffer: dict[str, list[int]] = {}


async def show_preview(chat_id: int, message_ids: list[int], state: FSMContext):
    data = await state.get_data()
    filter_type = data.get("filter_type")
    faculty, specialty = data.get("target_faculty"), data.get("target_specialty")
    recipients = get_target_users(filter_type, faculty, specialty)
    target_text = describe_target(filter_type, faculty, specialty)
    await state.update_data(src_chat_id=chat_id, src_message_ids=message_ids)
    await state.set_state(BroadcastStates.confirming)

    kb = InlineKeyboardBuilder()
    if recipients:
        kb.button(text=f"✅ Yuborish ({len(recipients)} ta)", callback_data="bc_confirm")
        kb.button(text="✏️ Boshqa xabar yuborish", callback_data="bc_edit")
        text = (
            f"👆 Yuqoridagi xabar quyidagi auditoriyaga yuboriladi:\n\n"
            f"<b>{target_text}</b>\n"
            f"👥 Qabul qiluvchilar: <b>{len(recipients)}</b> ta talaba\n\n"
            f"Yuboraymi?"
        )
    else:
        kb.button(text="⬅️ Boshqa auditoriya tanlash", callback_data="bc_back_main")
        text = (
            f"⚠️ <b>{target_text}</b> bo'yicha hali ro'yxatdan o'tgan talabalar yo'q.\n"
            f"Boshqa auditoriyani tanlang."
        )
    kb.button(text="❌ Bekor qilish", callback_data="bc_cancel")
    kb.adjust(1)
    await bot.send_message(chat_id, text, reply_markup=kb.as_markup(), parse_mode="HTML")


# Bu handler fayl oxirida ro'yxatdan o'tkaziladi (barcha buyruqlardan keyin),
# shunda /stats, /admins kabi buyruqlar e'lon sifatida "yutilib" ketmaydi.
async def receive_broadcast_message(message: types.Message, state: FSMContext):
    if not get_admin_info(message.from_user.id):
        await state.clear()
        await message.answer("Sizda e'lon yuborish huquqi yo'q.")
        return
    if message.text and message.text.startswith("/"):
        await message.answer(
            "Buyruqlar e'lon sifatida yuborilmaydi. E'lon xabarini yuboring yoki /cancel bosing."
        )
        return
    if message.media_group_id:
        # Albom bir nechta alohida xabar bo'lib keladi — hammasini yig'ib olamiz
        group_id = message.media_group_id
        if group_id in album_buffer:
            album_buffer[group_id].append(message.message_id)
            return
        album_buffer[group_id] = [message.message_id]
        await asyncio.sleep(ALBUM_WAIT_SECONDS)
        message_ids = sorted(album_buffer.pop(group_id, []))
        await show_preview(message.chat.id, message_ids, state)
        return
    await show_preview(message.chat.id, [message.message_id], state)


@dp.callback_query(BroadcastStates.confirming, F.data == "bc_edit")
async def broadcast_edit(callback: types.CallbackQuery, state: FSMContext):
    await callback.answer()
    await state.set_state(BroadcastStates.waiting_for_message)
    await callback.message.edit_text(
        "✏️ Yangi e'lon xabarini yuboring:",
        reply_markup=single_button("⬅️ Orqaga", "bc_back_main")
    )


async def deliver(user_id: int, from_chat_id: int, message_ids: list[int]) -> str:
    """Bitta talabaga yuborish. Natija: 'ok', 'blocked' yoki 'failed'."""
    for _ in range(3):
        try:
            if len(message_ids) == 1:
                await bot.copy_message(chat_id=user_id, from_chat_id=from_chat_id, message_id=message_ids[0])
            else:
                await bot.copy_messages(chat_id=user_id, from_chat_id=from_chat_id, message_ids=message_ids)
            return "ok"
        except TelegramRetryAfter as e:
            await asyncio.sleep(e.retry_after + 1)
        except TelegramForbiddenError:
            # botni bloklagan yoki akkauntini o'chirgan
            set_user_active(user_id, False)
            return "blocked"
        except TelegramBadRequest as e:
            if "chat not found" in str(e).lower():
                set_user_active(user_id, False)
                return "blocked"
            logging.warning("Yuborishda xato %s: %s", user_id, e)
            return "failed"
        except Exception:
            logging.exception("Yuborishda kutilmagan xato: %s", user_id)
            return "failed"
    return "failed"


async def safe_edit(message: types.Message, text: str):
    try:
        await message.edit_text(text, parse_mode="HTML")
    except TelegramBadRequest:
        pass


@dp.callback_query(BroadcastStates.confirming, F.data == "bc_confirm")
async def broadcast_confirm(callback: types.CallbackQuery, state: FSMContext):
    admin = get_admin_info(callback.from_user.id)
    data = await state.get_data()
    filter_type = data.get("filter_type")
    faculty, specialty = data.get("target_faculty"), data.get("target_specialty")
    # Qayta bosilishning oldini olish uchun holatni darhol tozalaymiz
    await state.clear()

    if not target_allowed(admin, filter_type, faculty):
        await callback.answer("Ruxsat yo'q", show_alert=True)
        await callback.message.edit_text("⛔️ Bu auditoriyaga e'lon yuborish huquqingiz yo'q.")
        return
    await callback.answer()

    recipients = get_target_users(filter_type, faculty, specialty)
    target_text = describe_target(filter_type, faculty, specialty)
    if not recipients:
        await callback.message.edit_text("Tanlangan auditoriyada ro'yxatdan o'tgan talabalar topilmadi.")
        return

    src_chat_id, src_ids = data["src_chat_id"], data["src_message_ids"]
    total = len(recipients)
    status = callback.message
    await safe_edit(status, f"⏳ E'lon yuborilmoqda: 0 / {total}")

    counts = {"ok": 0, "blocked": 0, "failed": 0}
    for batch_no, i in enumerate(range(0, total, BATCH_SIZE), start=1):
        batch = recipients[i:i + BATCH_SIZE]
        results = await asyncio.gather(*(deliver(uid, src_chat_id, src_ids) for uid in batch))
        for r in results:
            counts[r] += 1
        done = min(i + BATCH_SIZE, total)
        if batch_no % PROGRESS_EVERY_BATCHES == 0 and done < total:
            await safe_edit(status, f"⏳ E'lon yuborilmoqda: {done} / {total}")
        if done < total:
            await asyncio.sleep(1)

    log_broadcast(callback.from_user.id, target_text, total, counts["ok"], counts["blocked"], counts["failed"])
    report = (
        f"✅ <b>E'lon yuborish yakunlandi!</b>\n\n"
        f"<b>{target_text}</b>\n"
        f"📨 Yetib bordi: <b>{counts['ok']}</b>\n"
        f"🚫 Botni bloklagan: <b>{counts['blocked']}</b>"
    )
    if counts["failed"]:
        report += f"\n⚠️ Xatolik tufayli yetmadi: <b>{counts['failed']}</b>"
    await safe_edit(status, report)


# ---------------------------------------------------------------------------
# Statistika
# ---------------------------------------------------------------------------

@dp.message(Command("stats"))
async def cmd_stats(message: types.Message):
    admin = get_admin_info(message.from_user.id)
    if not admin:
        await message.answer("Sizda bu buyruq uchun huquq yo'q.")
        return
    counts = count_by_specialty()

    if admin["role"] == "super_admin":
        total = sum(counts.values())
        inactive = conn.execute("SELECT COUNT(*) FROM users WHERE is_active = 0").fetchone()[0]
        bc_count, last_bc = conn.execute("SELECT COUNT(*), MAX(created_at) FROM broadcasts").fetchone()
        lines = [
            "📊 <b>Umumiy statistika</b>\n",
            f"👥 Faol talabalar: <b>{total}</b>",
            f"🚫 Botni bloklaganlar: <b>{inactive}</b>",
            f"👤 Adminlar: <b>{len(list_admins())}</b>",
            f"📨 Yuborilgan e'lonlar: <b>{bc_count}</b>" + (f" (oxirgisi: {last_bc} UTC)" if last_bc else ""),
            "",
            "<b>Fakultetlar bo'yicha:</b>",
        ]
        for fac in FACULTY_NAMES:
            fac_total = sum(n for (f, _), n in counts.items() if f == fac)
            lines.append(f"🏛 {fac}: <b>{fac_total}</b>")
    else:
        fac = admin["faculty"]
        fac_total = sum(n for (f, _), n in counts.items() if f == fac)
        lines = [f"📊 <b>{fac}</b>\n", f"👥 Faol talabalar: <b>{fac_total}</b>", "", "<b>Yo'nalishlar bo'yicha:</b>"]
        for spec in FACULTIES.get(fac, []):
            lines.append(f"📚 {spec}: <b>{counts.get((fac, spec), 0)}</b>")
    await message.answer("\n".join(lines), parse_mode="HTML")


# ---------------------------------------------------------------------------
# Adminlarni boshqarish (faqat super admin)
# ---------------------------------------------------------------------------

async def notify_new_admin(user_id: int, role_text: str) -> bool:
    try:
        await bot.send_message(
            user_id,
            f"Sizga <b>{escape(role_text)}</b> huquqi berildi.\n"
            f"E'lon yuborish uchun /broadcast, statistika uchun /stats buyrug'ini bosing.",
            parse_mode="HTML"
        )
        return True
    except Exception:
        return False


@dp.callback_query(F.data == "adm_cancel")
async def admin_add_cancel(callback: types.CallbackQuery, state: FSMContext):
    await callback.answer("Bekor qilindi")
    await state.clear()
    await callback.message.edit_text("❌ Admin qo'shish bekor qilindi.")


ADD_ADMIN_PROMPT = (
    "👤 Yangi adminning <b>Telegram ID raqamini</b> yoki <b>@username</b> ini yuboring.\n\n"
    "<i>Tezroq usul: <code>/addadmin 123456789</code>\n"
    "Username bo'yicha faqat botda ro'yxatdan o'tgan foydalanuvchilar topiladi. "
    "ID raqamni @userinfobot orqali bilish mumkin.</i>"
)


@dp.callback_query(F.data == "adm_add")
async def admin_add_start(callback: types.CallbackQuery, state: FSMContext):
    if not is_super_admin(callback.from_user.id):
        await callback.answer("Ruxsat yo'q", show_alert=True)
        return
    await callback.answer()
    await state.clear()
    await state.set_state(AdminStates.waiting_for_user)
    await callback.message.edit_text(
        ADD_ADMIN_PROMPT,
        reply_markup=single_button("⬅️ Orqaga", "bc_back_main"),
        parse_mode="HTML"
    )


async def ask_admin_role(message: types.Message, state: FSMContext, raw: str):
    new_id = find_user_id(raw)
    if new_id is None:
        await message.answer(
            "Foydalanuvchi topilmadi. ID raqam yuboring yoki foydalanuvchi avval botda /start bosgan bo'lishi kerak."
        )
        return
    if new_id == SUPER_ADMIN_ID:
        await state.clear()
        await message.answer("Bu asosiy super admin, uning huquqini o'zgartirib bo'lmaydi.")
        return
    await state.update_data(new_admin_id=new_id)
    await state.set_state(AdminStates.selecting_role)
    user = get_user(new_id)
    label = user_label(user and user["full_name"], user and user["username"], new_id)
    current = get_admin_info(new_id)
    current_text = ""
    if current:
        current_text = "\nHozirgi rol: " + (
            "super admin" if current["role"] == "super_admin" else f"{escape(current['faculty'] or '')} admini"
        )
    kb = InlineKeyboardBuilder()
    kb.button(text="🏛 Fakultet admini", callback_data="adm_role_faculty")
    kb.button(text="⭐️ Super admin", callback_data="adm_role_super")
    kb.button(text="❌ Bekor qilish", callback_data="adm_cancel")
    kb.adjust(1)
    await message.answer(
        f"Foydalanuvchi: {label}{current_text}\n\nRolni tanlang:",
        reply_markup=kb.as_markup(),
        parse_mode="HTML"
    )


@dp.message(Command("addadmin"))
async def cmd_add_admin(message: types.Message, state: FSMContext, command: CommandObject):
    if not is_super_admin(message.from_user.id):
        await message.answer("Sizda bu buyruq uchun huquq yo'q.")
        return
    await state.clear()
    if command.args:
        await ask_admin_role(message, state, command.args)
        return
    await state.set_state(AdminStates.waiting_for_user)
    await message.answer(
        ADD_ADMIN_PROMPT,
        reply_markup=single_button("❌ Bekor qilish", "adm_cancel"),
        parse_mode="HTML"
    )


@dp.callback_query(AdminStates.selecting_role, F.data.in_({"adm_role_faculty", "adm_role_super"}))
async def admin_add_role(callback: types.CallbackQuery, state: FSMContext):
    if not is_super_admin(callback.from_user.id):
        await callback.answer("Ruxsat yo'q", show_alert=True)
        return
    await callback.answer()
    data = await state.get_data()
    new_id = data["new_admin_id"]
    if callback.data == "adm_role_super":
        add_admin(new_id, "super_admin")
        await state.clear()
        await refresh_commands(new_id)
        notified = await notify_new_admin(new_id, "super admin")
        text = f"✅ <code>{new_id}</code> endi <b>super admin</b>."
        if not notified:
            text += "\n\n⚠️ Foydalanuvchiga xabar yuborilmadi (u botni hali ishga tushirmagan)."
        await callback.message.edit_text(text, parse_mode="HTML")
        return
    await state.set_state(AdminStates.selecting_faculty)
    await callback.message.edit_text(
        "Qaysi fakultet admini bo'ladi?",
        reply_markup=faculties_keyboard("adm_fac_", "adm_cancel", "❌ Bekor qilish")
    )


@dp.callback_query(AdminStates.selecting_faculty, F.data.startswith("adm_fac_"))
async def admin_add_faculty(callback: types.CallbackQuery, state: FSMContext):
    if not is_super_admin(callback.from_user.id):
        await callback.answer("Ruxsat yo'q", show_alert=True)
        return
    faculty_name = pick(FACULTY_NAMES, callback.data, "adm_fac_")
    if not faculty_name:
        await callback.answer("Ro'yxat yangilangan. /addadmin ni qayta bosing.", show_alert=True)
        return
    await callback.answer()
    data = await state.get_data()
    new_id = data["new_admin_id"]
    add_admin(new_id, "faculty_admin", faculty_name)
    await state.clear()
    await refresh_commands(new_id)
    notified = await notify_new_admin(new_id, f"{faculty_name} admini")
    text = f"✅ <code>{new_id}</code> endi <b>{faculty_name}</b> admini."
    if not notified:
        text += "\n\n⚠️ Foydalanuvchiga xabar yuborilmadi (u botni hali ishga tushirmagan)."
    await callback.message.edit_text(text, parse_mode="HTML")


def admins_list_view(viewer_id: int):
    admins = list_admins()
    lines = ["👥 <b>Adminlar ro'yxati</b>\n"]
    kb = InlineKeyboardBuilder()
    for n, a in enumerate(admins, start=1):
        role = "⭐️ Super admin" if a["role"] == "super_admin" else f"🏛 {escape(a['faculty'] or '')}"
        lines.append(f"{n}. {role} — {user_label(a['full_name'], a['username'], a['user_id'])}")
        if a["user_id"] not in (SUPER_ADMIN_ID, viewer_id):
            kb.button(text=f"🗑 {n}-adminni olib tashlash", callback_data=f"adm_del_{a['user_id']}")
    kb.adjust(1)
    return "\n".join(lines), kb.as_markup()


@dp.message(Command("admins"))
async def cmd_admins(message: types.Message):
    if not is_super_admin(message.from_user.id):
        await message.answer("Sizda bu buyruq uchun huquq yo'q.")
        return
    text, markup = admins_list_view(message.from_user.id)
    await message.answer(text, reply_markup=markup, parse_mode="HTML")


async def do_remove_admin(target_id: int, actor_id: int) -> str:
    if target_id == SUPER_ADMIN_ID:
        return "Asosiy super adminni olib tashlab bo'lmaydi."
    if target_id == actor_id:
        return "O'zingizni adminlikdan olib tashlay olmaysiz."
    if not remove_admin(target_id):
        return "Bu foydalanuvchi admin emas."
    await refresh_commands(target_id)
    return f"✅ <code>{target_id}</code> adminlikdan olib tashlandi."


@dp.message(Command("removeadmin"))
async def cmd_remove_admin(message: types.Message, command: CommandObject):
    if not is_super_admin(message.from_user.id):
        await message.answer("Sizda bu buyruq uchun huquq yo'q.")
        return
    if not command.args:
        await message.answer(
            "Foydalanish: <code>/removeadmin 123456789</code> yoki <code>/removeadmin @username</code>\n"
            "Yoki /admins ro'yxatidagi tugmalardan foydalaning.",
            parse_mode="HTML"
        )
        return
    target_id = find_user_id(command.args)
    if target_id is None:
        await message.answer("Foydalanuvchi topilmadi.")
        return
    await message.answer(await do_remove_admin(target_id, message.from_user.id), parse_mode="HTML")


@dp.callback_query(F.data.startswith("adm_del_"))
async def admin_delete_button(callback: types.CallbackQuery):
    if not is_super_admin(callback.from_user.id):
        await callback.answer("Ruxsat yo'q", show_alert=True)
        return
    raw = callback.data[len("adm_del_"):]
    if not raw.isdigit():
        await callback.answer()
        return
    result = await do_remove_admin(int(raw), callback.from_user.id)
    await callback.answer(result.replace("<code>", "").replace("</code>", ""), show_alert=True)
    text, markup = admins_list_view(callback.from_user.id)
    try:
        await callback.message.edit_text(text, reply_markup=markup, parse_mode="HTML")
    except TelegramBadRequest:
        pass


@dp.message(AdminStates.waiting_for_user, F.text)
async def admin_add_user(message: types.Message, state: FSMContext):
    if not is_super_admin(message.from_user.id):
        await state.clear()
        return
    await ask_admin_role(message, state, message.text)


dp.message.register(receive_broadcast_message, BroadcastStates.waiting_for_message)


# ---------------------------------------------------------------------------
# Qolgan xabarlar va eskirgan tugmalar
# ---------------------------------------------------------------------------

@dp.message()
async def fallback_message(message: types.Message, state: FSMContext):
    if await state.get_state() is not None:
        await message.answer("Iltimos, yuqoridagi tugmalardan birini tanlang yoki /cancel buyrug'ini bosing.")
    elif get_user(message.from_user.id):
        await message.answer(
            "Men e'lonlarni yetkazib beruvchi botman — sizga tegishli e'lonlar shu yerga keladi.\n"
            "Buyruqlar ro'yxati: /help"
        )
    else:
        await message.answer("Avval ro'yxatdan o'ting: /start")


@dp.callback_query()
async def stale_callback(callback: types.CallbackQuery):
    await callback.answer(
        "Sessiya eskirgan. /start yoki /broadcast buyrug'ini qayta bosing.",
        show_alert=True
    )


async def main():
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    await bot.set_my_commands(USER_COMMANDS)
    for admin in list_admins():
        await refresh_commands(admin["user_id"])
    logging.info("UniXabar bot ishga tushdi")
    await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())


if __name__ == "__main__":
    asyncio.run(main())
