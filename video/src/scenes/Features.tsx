import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { C, fontFamily, SMOOTH } from "../theme";
import { Kicker, WordReveal, Glass, useCount } from "../components";
import { IconTile, IconName } from "../icons";

const CARDS: { icon: IconName; title: string; desc: string }[] = [
  { icon: "clock", title: "Rejalashtirish", desc: "Toshkent vaqti bilan, oldindan" },
  { icon: "eye", title: "O'qilganlik", desc: "«Tanishdim» — foizda ko'rinadi" },
  { icon: "trash", title: "Qaytarib olish", desc: "Xato e'lonni hammadan o'chirish" },
  { icon: "message", title: "Savol-javob", desc: "Talaba va fakultet admini" },
  { icon: "globe", title: "Uch til", desc: "O'zbekcha · Русский · English" },
  { icon: "chart", title: "Statistika", desc: "Fakultet, kurs bo'yicha va CSV" },
];

export const Features: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sent = useCount(1000, 160, 235);
  const bar = interpolate(f, [160, 235], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const barIn = spring({ frame: f - 150, fps, config: SMOOTH });

  return (
    <AbsoluteFill style={{ padding: "84px 140px" }}>
      <Kicker text="Imkoniyatlar" />
      <WordReveal text="Admin uchun hammasi bir joyda" delay={4} size={72} weight={700} style={{ marginTop: 16 }} highlight={["hammasi"]} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 28, marginTop: 50 }}>
        {CARDS.map((c, i) => {
          const s = spring({ frame: f - 18 - i * 7, fps, config: SMOOTH });
          const glow = interpolate(f, [60 + i * 12, 75 + i * 12, 95 + i * 12], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          return (
            <Glass
              key={i}
              style={{
                padding: "32px 32px", height: 220, opacity: s,
                transform: `translateY(${(1 - s) * 50}px)`,
                borderColor: `rgba(94,224,207,${0.12 + glow * 0.6})`,
              }}
            >
              <IconTile name={c.icon} size={66} />
              <div style={{ fontFamily, fontSize: 34, fontWeight: 600, color: C.white, marginTop: 20, letterSpacing: -0.5 }}>{c.title}</div>
              <div style={{ fontFamily, fontSize: 23, fontWeight: 400, color: C.mist, marginTop: 6 }}>{c.desc}</div>
            </Glass>
          );
        })}
      </div>
      <div style={{ marginTop: 46, opacity: barIn, transform: `translateY(${(1 - barIn) * 20}px)` }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontFamily, fontSize: 28, fontWeight: 500, color: C.white }}>
          <span>Ommaviy yuborish — fon rejimida, Telegram limitlariga mos</span>
          <span style={{ color: C.teal, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{sent.toLocaleString("ru-RU")} talaba · ≈ 40 soniya</span>
        </div>
        <div style={{ height: 8, borderRadius: 4, background: "rgba(255,255,255,0.1)", marginTop: 16, overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${bar * 100}%`, borderRadius: 4, background: C.teal }} />
        </div>
      </div>
    </AbsoluteFill>
  );
};
