<p align="center">
  <img src="branding/logo.png" width="180" alt="UniXabar logo">
</p>

<h1 align="center">UniXabar — universitet e'lonlari boti</h1>

<p align="center">
  <b>Har bir e'lon — o'z egasiga.</b><br>
  Telegram bot: universitet e'lonlarini fakultet, yo'nalish va kurs bo'yicha aynan kerakli talabalarga yetkazadi.
</p>

<p align="center">
  <a href="https://t.me/UniXabar_bot">🤖 @UniXabar_bot</a> ·
  <a href="https://unixabar-uz.cyphora.workers.dev">🌐 Sayt</a> ·
  <a href="https://unixabar.cyphora.workers.dev/health">🟢 Holat</a>
</p>

---

## Muammo

Muhim xabarlar (dars jadvali o'zgarishi, imtihonlar, tadbirlar) umumiy guruhlarda yuzlab xabarlar ostida yo'qoladi,
hammaga bir xil yuboriladi va kim o'qiganini hech kim bilmaydi.

## Yechim

**Talabalar uchun**
- 3 qadamda ro'yxatdan o'tish: fakultet → yo'nalish → kurs
- Bildirishnoma mavzulari: Muhim (hammaga), dars jadvali va imtihonlar, tanlovlar va «Zakovat», tadbirlar, stipendiya — keraksizini o'chirish mumkin
- Faqat o'ziga tegishli e'lonlar; «So'nggi e'lonlar» arxivi (30 kun)
- Fakultet adminiga savol yuborish, javob botga keladi
- 3 til: O'zbekcha · Русский · English

**Adminlar uchun** (`/admin`)
- Auditoriya: hamma / fakultet / yo'nalish + kurs va mavzu filtri; matn, rasm, albom, fayl, video
- Yuborishdan oldin ko'rib chiqish, ovozsiz rejim, «Tanishdim» tugmasi
- Rejalashtirish (Toshkent vaqti), tarix, o'qilganlik foizi
- Xato e'lonni 48 soat ichida barcha talabalardan o'chirish
- Statistika (fakultet, yo'nalish, kurs) va CSV eksport
- Rollar: super admin va fakultet admini (huquqlar serverda tekshiriladi)

## Arxitektura

```
Telegram ──webhook──▶ Cloudflare Worker ──▶ Durable Object (SQLite)
                                              └─ Bot mantig'i · migratsiyalar · fon yuborish (alarm)
```

- **Cloudflare Workers + Durable Objects** — server kerak emas, bepul tarifda 24/7 ishlaydi
- Ommaviy yuborish fon rejimida, Telegram limitlariga mos (≈25 xabar/s, 429 da kutish)
- Versiyalangan DB migratsiyalari, takroriy update'lardan himoya, webhook maxfiy kaliti
- **42 avtomatik test** (Node `node:test` + `node:sqlite`, tashqi bog'liqliksiz)

## Loyiha tuzilmasi

| Papka | Tavsif |
|---|---|
| [`cloudflare/`](cloudflare/) | Ishlab turgan bot (JavaScript): `src/bot.js`, `src/db.js`, `src/i18n.js`, testlar |
| [`docs/MVP_pasport.md`](docs/MVP_pasport.md) | Актуальный паспорт MVP: стек, ИИ, результаты проверки, изменения с 30.11 |
| [`site/`](site/) | O'zbek tilidagi sayt (Cloudflare Workers Static Assets): `cd site && npx wrangler deploy` |
| [`video/`](video/) | 45 soniyalik promo-video (Remotion) va original musiqa generatori |
| [`branding/`](branding/) | Logotip (SVG/PNG) |
| [`unix.py`](unix.py), [`deploy/`](deploy/) | Dastlabki Python (aiogram) versiyasi va VPS uchun skriptlar |

## Ishga tushirish

```bash
cd cloudflare
npm test                              # testlar (Node ≥ 22.5)
npx wrangler secret put BOT_TOKEN     # @BotFather tokeni
npx wrangler secret put WEBHOOK_SECRET
npm run deploy                        # testlar + deploy
curl -X POST -H "X-Setup-Secret: <WEBHOOK_SECRET>" https://<worker>.workers.dev/setup
```

Batafsil: [`cloudflare/README.md`](cloudflare/README.md).

## Texnik yordam

@btrlvxlll12 · @whiiyh
