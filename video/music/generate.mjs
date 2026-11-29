// UniXabar promo uchun original musiqa va ovoz effektlari — to'liq kod bilan sintez qilinadi.
// Natija: public/music.wav (44.1 kHz, stereo, 16-bit, 45 s). Bog'liqliklarsiz.
// Sahna vaqtlari video/src/Main.tsx bilan mos (30 fps).
import fs from "node:fs";
import path from "node:path";

const SR = 44100;
const DUR = 45;
const N = SR * DUR;
const L = new Float32Array(N);
const R = new Float32Array(N);
const sendL = new Float32Array(N); // reverb shinasi
const sendR = new Float32Array(N);

// Deterministik shovqin
let seed = 1234567;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const lpA = (fc) => 1 - Math.exp((-2 * Math.PI * fc) / SR);

function put(i, l, r, rev = 0) {
  if (i < 0 || i >= N) return;
  L[i] += l; R[i] += r;
  if (rev) { sendL[i] += l * rev; sendR[i] += r * rev; }
}
const panLR = (pan) => [Math.cos(((pan + 1) * Math.PI) / 4), Math.sin(((pan + 1) * Math.PI) / 4)];

// ----------------------------- asboblar ------------------------------------

function kick(t, g = 1) {
  const s = Math.floor(t * SR), len = Math.floor(0.45 * SR);
  let ph = 0;
  for (let k = 0; k < len; k++) {
    const x = k / SR;
    const f = 45 + 95 * Math.exp(-x * 28);
    ph += (2 * Math.PI * f) / SR;
    const v = Math.sin(ph) * Math.exp(-x * 7) + (k < 200 ? rnd() * 0.25 * (1 - k / 200) : 0);
    put(s + k, v * g * 0.9, v * g * 0.9);
  }
}

function clap(t, g = 1) {
  const s = Math.floor(t * SR), len = Math.floor(0.25 * SR);
  let lp = 0, lp2 = 0;
  for (let k = 0; k < len; k++) {
    const x = k / SR;
    const burst = x < 0.03 ? (Math.floor(x / 0.01) % 2 ? 0.5 : 1) : 1;
    const n = rnd();
    lp += lpA(2500) * (n - lp);
    lp2 += lpA(700) * (lp - lp2);
    const v = (lp - lp2) * 2.2 * Math.exp(-x * 18) * burst * g * 0.55;
    put(s + k, v * 0.9, v, 0.35);
  }
}

function hat(t, g = 1, open = false, pan = 0.3) {
  const s = Math.floor(t * SR), len = Math.floor((open ? 0.2 : 0.05) * SR);
  let lp = 0;
  const [pl, pr] = panLR(pan);
  for (let k = 0; k < len; k++) {
    const n = rnd();
    lp += lpA(6000) * (n - lp);
    const v = (n - lp) * Math.exp((-k / SR) * (open ? 14 : 70)) * g * 0.22;
    put(s + k, v * pl, v * pr, 0.1);
  }
}

function bass(t, dur, midi, g = 1) {
  const s = Math.floor(t * SR), len = Math.floor(dur * SR);
  const f = mtof(midi);
  let ph = 0, y = 0, y2 = 0;
  for (let k = 0; k < len; k++) {
    ph = (ph + f / SR) % 1;
    const saw = ph * 2 - 1;
    const sub = Math.sin(2 * Math.PI * ph);
    const env = Math.min(1, k / 200) * Math.exp((-k / SR) * 2.5) * (k > len - 400 ? (len - k) / 400 : 1);
    y += lpA(420) * (saw - y);
    y2 += lpA(420) * (y - y2);
    const v = (y2 * 0.7 + sub * 0.6) * env * g * 0.42;
    put(s + k, v, v);
  }
}

function pluck(t, midi, g = 1, pan = 0, bright = 2200) {
  const s = Math.floor(t * SR), len = Math.floor(0.42 * SR);
  const f = mtof(midi);
  let p1 = 0, p2 = 0, y = 0;
  const [pl, pr] = panLR(pan);
  for (let k = 0; k < len; k++) {
    p1 = (p1 + f / SR) % 1;
    p2 = (p2 + (f * 1.006) / SR) % 1;
    const x = k / SR;
    const raw = (p1 * 2 - 1) * 0.5 + (p2 * 2 - 1) * 0.5;
    y += lpA(bright * Math.exp(-x * 6) + 300) * (raw - y);
    const v = y * Math.exp(-x * 9) * Math.min(1, k / 60) * g * 0.16;
    put(s + k, v * pl, v * pr, 0.45);
  }
}

function pad(t0, t1, midis, g = 1, cutoff = 900) {
  const s = Math.floor(t0 * SR), len = Math.floor((t1 - t0) * SR);
  const voices = [];
  for (const m of midis) for (const d of [-0.07, 0, 0.07]) voices.push({ f: mtof(m + d), ph: (rnd() + 1) / 2 });
  let yl = 0, yr = 0;
  const att = 0.6 * SR, rel = 0.8 * SR;
  for (let k = 0; k < len; k++) {
    let a = 0, b = 0;
    voices.forEach((v, i) => {
      v.ph = (v.ph + v.f / SR) % 1;
      const w = v.ph * 2 - 1;
      if (i % 2) a += w; else b += w;
    });
    yl += lpA(cutoff) * (a - yl);
    yr += lpA(cutoff) * (b - yr);
    const env = Math.min(1, k / att) * Math.min(1, (len - k) / rel);
    const sc = (g * 0.05 * env) / Math.sqrt(voices.length);
    put(s + k, yl * sc, yr * sc, 0.6);
  }
}

function bell(t, midi, g = 1, pan = 0) {
  const s = Math.floor(t * SR), len = Math.floor(2.2 * SR);
  const f = mtof(midi);
  const [pl, pr] = panLR(pan);
  for (let k = 0; k < len; k++) {
    const x = k / SR;
    const v = (Math.sin(2 * Math.PI * f * x) * Math.exp(-x * 2.2) +
      0.35 * Math.sin(2 * Math.PI * f * 2.76 * x) * Math.exp(-x * 5) +
      0.2 * Math.sin(2 * Math.PI * f * 5.4 * x) * Math.exp(-x * 9)) * Math.min(1, k / 30) * g * 0.16;
    put(s + k, v * pl, v * pr, 0.6);
  }
}

function click(t, g = 1) {
  const s = Math.floor(t * SR), len = Math.floor(0.035 * SR);
  for (let k = 0; k < len; k++) {
    const x = k / SR;
    const v = Math.sin(2 * Math.PI * 1900 * x) * Math.exp(-x * 140) * g * 0.22;
    put(s + k, v, v, 0.2);
  }
}

function whoosh(t, dur = 0.6, g = 1, dir = 1) {
  const s = Math.floor((t - dur / 2) * SR), len = Math.floor(dur * SR);
  let lp = 0, lp2 = 0;
  for (let k = 0; k < len; k++) {
    const p = k / len;
    const fc = 300 + 5000 * Math.sin(Math.PI * p) ** 2;
    const n = rnd();
    lp += lpA(fc) * (n - lp);
    lp2 += lpA(fc * 0.35) * (lp - lp2);
    const band = lp - lp2;
    const env = Math.sin(Math.PI * p) ** 1.5;
    const pan = dir * (p * 2 - 1) * 0.8;
    const [pl, pr] = panLR(pan);
    const v = band * env * g * 0.5;
    put(s + k, v * pl, v * pr, 0.3);
  }
}

function riser(t0, t1, g = 1) {
  const s = Math.floor(t0 * SR), len = Math.floor((t1 - t0) * SR);
  let lp = 0, ph = 0;
  for (let k = 0; k < len; k++) {
    const p = k / len;
    const n = rnd();
    lp += lpA(200 + 7000 * p * p) * (n - lp);
    ph += (2 * Math.PI * (110 + 660 * p * p)) / SR;
    const v = (lp * 0.6 + Math.sin(ph) * 0.15) * p ** 2 * g * 0.5;
    put(s + k, v, v, 0.4);
  }
}

function impact(t, g = 1) {
  const s = Math.floor(t * SR), len = Math.floor(2.5 * SR);
  let ph = 0, lp = 0;
  for (let k = 0; k < len; k++) {
    const x = k / SR;
    ph += (2 * Math.PI * (32 + 70 * Math.exp(-x * 10))) / SR;
    const n = rnd();
    lp += lpA(1800 * Math.exp(-x * 3) + 100) * (n - lp);
    const v = (Math.sin(ph) * Math.exp(-x * 1.6) * 1.1 + lp * Math.exp(-x * 4) * 0.7) * g;
    put(s + k, v * 0.8, v * 0.8, 0.5);
  }
}

// ----------------------------- kompozitsiya --------------------------------

const BPM = 120;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
// Am – F – C – G (har biri 1 takt)
const CHORDS = [
  { root: 45, notes: [57, 60, 64] }, // Am
  { root: 41, notes: [53, 57, 60] }, // F
  { root: 48, notes: [55, 60, 64] }, // C
  { root: 43, notes: [55, 59, 62] }, // G
];
const chordAt = (t) => CHORDS[Math.floor(t / BAR) % 4];

// Sahna boshlanishlari (soniya) — Main.tsx: 0, 150, 297, 447, 657, 867, 1107, 1197 kadr
const SC = [0, 5.0, 9.9, 14.9, 21.9, 28.9, 36.9, 39.9];
const REVEAL = SC[2];
const GROOVE_END = SC[7]; // ritm "Ishonchli" sahnasi oxirigacha davom etadi

// 1) Kirish: zo'riqish (0 – 9.9 s)
pad(0, REVEAL + 0.4, [45, 52, 57], 1.2, 500);
for (let t = 0; t < REVEAL - 0.3; t += BEAT / 2) hat(t, 0.35 + 0.4 * (t / REVEAL), false, Math.sin(t) * 0.5); // soat chiqillashi
for (let t = 0; t < REVEAL - 0.5; t += BEAT) kick(t, 0.25 + 0.35 * (t / REVEAL)); // yurak urishi
for (let t = SC[1]; t < REVEAL - 0.5; t += BEAT / 2) bass(t, BEAT / 2 - 0.02, 33, 0.5 + 0.4 * ((t - SC[1]) / 5));
riser(REVEAL - 3.2, REVEAL, 1.1);

// 2) Logotip: zarba (9.9 s)
impact(REVEAL, 1.2);
bell(REVEAL + 0.05, 69, 1.0, -0.2);
bell(REVEAL + 0.05, 76, 0.7, 0.3);

// 3) Asosiy ritm (≈11.9 – 36.9 s)
const grooveStart = REVEAL + BAR; // logotipdan keyin bir takt nafas
for (let t = REVEAL + 0.4; t < GROOVE_END; t += BAR) {
  const c = chordAt(t - REVEAL);
  pad(t, Math.min(t + BAR + 0.3, GROOVE_END + 1.2), c.notes, 1.0, t < SC[5] ? 1100 : 1600);
}
for (let t = grooveStart; t < GROOVE_END - 0.01; t += BEAT) {
  const beatIdx = Math.round((t - grooveStart) / BEAT);
  const c = chordAt(t - REVEAL);
  kick(t, 0.9);
  if (beatIdx % 2 === 1) clap(t, t > SC[4] ? 0.9 : 0.7);
  hat(t + BEAT / 2, 0.8, beatIdx % 4 === 3, 0.35);
  if (t > SC[4]) hat(t + BEAT / 4, 0.4, false, -0.35), hat(t + (3 * BEAT) / 4, 0.4, false, -0.35);
  bass(t, BEAT * 0.45, c.root, 1);
  bass(t + BEAT / 2, BEAT * 0.4, c.root + (beatIdx % 2 ? 12 : 0), 0.7);
  // arpedjio: 16-liklar, sahna o'sgan sari yorqinroq
  const bright = t < SC[4] ? 1600 : t < SC[5] ? 2600 : 3600;
  const arp = [...c.notes, c.notes[1] + 12];
  for (let q = 0; q < 4; q++) {
    pluck(t + (q * BEAT) / 4, arp[(beatIdx * 4 + q) % arp.length] + 12, 0.9, q % 2 ? 0.45 : -0.45, bright);
  }
}
// Imkoniyatlar sahnasidagi "yangi kartalar" uchun yengil qo'ng'iroqlar
[0.6, 0.83, 1.07, 1.3, 1.53, 1.77].forEach((d, i) => bell(SC[5] + d, [76, 79, 81, 84, 81, 88][i], 0.35, i % 2 ? 0.4 : -0.4));

// 4) Yakun (36.9 – 45 s)
impact(SC[7], 0.55);
pad(SC[7] - 0.4, DUR, [45, 52, 57, 60, 64], 1.3, 1300);
bass(SC[7], 4.5, 33, 0.8);
[[SC[7] + 0.0, 76], [SC[7] + 0.5, 72], [SC[7] + 1.0, 69], [SC[7] + 1.5, 64], [SC[7] + 2.4, 69], [SC[7] + 3.4, 81]]
  .forEach(([t, m], i) => bell(t, m, 0.8, i % 2 ? 0.3 : -0.3));

// 5) Ovoz effektlari: o'tishlar, bosishlar
SC.slice(1).forEach((t, i) => { if (i !== 1) whoosh(t + 0.25, 0.7, i === 0 ? 0.9 : 0.7, i % 2 ? -1 : 1); });
[46, 84, 122, 158].forEach((fr) => click(SC[3] + fr / 30, 1)); // telefon bosishlari
click(SC[4] + 104 / 30, 1.3); // "Yuborish"
[0, 1, 2, 3, 4].forEach((k) => bell(SC[4] + (104 + 26) / 30 + k * 0.05, 88 + (k % 2) * 3, 0.25, k / 3 - 0.6)); // yetib bordi

// ----------------------------- reverb va mastering -------------------------

function reverb(inp, out, offset) {
  const combs = [1557, 1617, 1491, 1422].map((d) => ({ buf: new Float32Array(d + offset), i: 0, fb: 0.78, lp: 0 }));
  const aps = [225, 556].map((d) => ({ buf: new Float32Array(d + offset), i: 0 }));
  for (let n = 0; n < N; n++) {
    const x = inp[n] * 0.25;
    let s = 0;
    for (const c of combs) {
      const y = c.buf[c.i];
      c.lp += 0.3 * (y - c.lp);
      c.buf[c.i] = x + c.lp * c.fb;
      c.i = (c.i + 1) % c.buf.length;
      s += y;
    }
    for (const a of aps) {
      const y = a.buf[a.i];
      a.buf[a.i] = s + y * 0.5;
      a.i = (a.i + 1) % a.buf.length;
      s = y - s * 0.5;
    }
    out[n] += s * 0.55;
  }
}
reverb(sendL, L, 0);
reverb(sendR, R, 23);

// umumiy kirish/chiqish va yumshoq limitlash
const fadeIn = 0.15 * SR, fadeOut = 1.6 * SR;
let peak = 0;
for (let n = 0; n < N; n++) {
  const env = Math.min(1, n / fadeIn) * Math.min(1, (N - n) / fadeOut);
  L[n] = Math.tanh(L[n] * 1.1) * env;
  R[n] = Math.tanh(R[n] * 1.1) * env;
  peak = Math.max(peak, Math.abs(L[n]), Math.abs(R[n]));
}
const norm = 0.89 / peak; // ≈ -1 dBFS

// WAV yozish
const data = Buffer.alloc(N * 4);
for (let n = 0; n < N; n++) {
  data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[n] * norm)) * 32767), n * 4);
  data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[n] * norm)) * 32767), n * 4 + 2);
}
const header = Buffer.alloc(44);
header.write("RIFF", 0); header.writeUInt32LE(36 + data.length, 4); header.write("WAVE", 8);
header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22);
header.writeUInt32LE(SR, 24); header.writeUInt32LE(SR * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34);
header.write("data", 36); header.writeUInt32LE(data.length, 40);
const out = path.resolve("public/music.wav");
fs.writeFileSync(out, Buffer.concat([header, data]));
console.log(`music.wav: ${DUR}s, peak ${peak.toFixed(2)} → normalized`);
