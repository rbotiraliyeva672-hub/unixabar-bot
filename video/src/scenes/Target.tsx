import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { C, fontFamily, SMOOTH } from "../theme";
import { Kicker, WordReveal, Glass, Tap } from "../components";
import { Icon, IconName } from "../icons";

const COLS = 8;
const ROWS = 5;
const CELL = 104;
const GRID_X = 1010;
const GRID_Y = 300;
const FAC = new Set([0, 1, 2, 3, 8, 9, 10, 11, 16, 17, 18, 19, 24, 25, 26, 27, 32, 33]);
const SPEC = new Set([1, 2, 9, 10, 17, 18, 25, 26, 33]);
const COURSE = new Set([2, 10, 17, 25, 33]);

const CHIPS: { icon: IconName; text: string; at: number }[] = [
  { icon: "building", text: "Aniq fanlar", at: 34 },
  { icon: "book", text: "Sun'iy intellekt", at: 56 },
  { icon: "cap", text: "2-kurs", at: 78 },
];
const SEND_AT = 104;

export const Target: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const card = spring({ frame: f - 4, fps, config: SMOOTH });
  const btn = spring({ frame: f - 92, fps, config: SMOOTH });

  const active = (i: number) => {
    if (f >= CHIPS[2].at + 6) return COURSE.has(i);
    if (f >= CHIPS[1].at + 6) return SPEC.has(i);
    if (f >= CHIPS[0].at + 6) return FAC.has(i);
    return true;
  };
  const count = Array.from({ length: COLS * ROWS }, (_, i) => i).filter(active).length;
  const origin = { x: 760, y: 690 };

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 140, top: 90 }}>
        <Kicker text="Admin uchun" />
        <WordReveal text="Faqat kerakli talabalarga" delay={4} size={76} weight={700} style={{ marginTop: 18 }} highlight={["kerakli"]} />
      </div>

      <Glass style={{ position: "absolute", left: 140, top: 300, width: 680, padding: 36, opacity: card, transform: `translateX(${(1 - card) * -120}px)` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily, fontSize: 20, fontWeight: 600, color: C.teal, letterSpacing: 3 }}>
          <Icon name="send" size={22} color={C.teal} /> YANGI E'LON
        </div>
        <div style={{ fontFamily, fontSize: 38, fontWeight: 600, color: C.white, marginTop: 14 }}>Imtihon jadvali o'zgardi</div>
        <div style={{ fontFamily, fontSize: 23, color: C.mist, marginTop: 8 }}>Matematik tahlil — 12-dekabr, 09:00, 214-xona</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 28, minHeight: 56 }}>
          {CHIPS.map((c, i) => {
            const s = spring({ frame: f - c.at, fps, config: SMOOTH });
            return (
              <div
                key={i}
                style={{
                  display: "flex", alignItems: "center", gap: 10, padding: "11px 20px", borderRadius: 10,
                  background: "rgba(94,224,207,0.12)", border: `1px solid ${C.teal}`,
                  fontFamily, fontSize: 22, fontWeight: 500, color: C.white, opacity: s, transform: `translateY(${(1 - s) * 12}px)`,
                }}
              >
                <Icon name={c.icon} size={22} color={C.teal} />
                {c.text}
              </div>
            );
          })}
        </div>
        <div
          style={{
            marginTop: 30, padding: "18px 0", borderRadius: 12, textAlign: "center",
            background: C.teal, fontFamily, fontSize: 28, fontWeight: 600, color: C.navy,
            opacity: btn, transform: `scale(${f >= SEND_AT && f < SEND_AT + 5 ? 0.97 : 1})`,
            display: "flex", alignItems: "center", justifyContent: "center", gap: 12,
          }}
        >
          <Icon name="send" size={26} color={C.navy} stroke={2.2} /> Yuborish · {count} ta talaba
        </div>
      </Glass>
      <Tap x={origin.x - 280} y={origin.y + 16} at={SEND_AT} />

      {Array.from({ length: COLS * ROWS }, (_, i) => {
        const col = i % COLS;
        const row = Math.floor(i / COLS);
        const appear = spring({ frame: f - 8 - (col + row) * 1.2, fps, config: SMOOTH });
        const on = active(i);
        const hit = COURSE.has(i) && f >= SEND_AT + 26;
        return (
          <div
            key={i}
            style={{
              position: "absolute", left: GRID_X + col * CELL, top: GRID_Y + row * CELL, width: 76, height: 76, borderRadius: 38,
              background: hit ? C.teal : on ? "rgba(94,224,207,0.16)" : "rgba(255,255,255,0.04)",
              border: `1.5px solid ${on ? C.teal : "rgba(255,255,255,0.12)"}`,
              opacity: appear * (on ? 1 : 0.45), transform: `scale(${0.8 + appear * 0.2})`,
              boxShadow: hit ? `0 0 28px rgba(94,224,207,0.6)` : "none",
              display: "flex", alignItems: "center", justifyContent: "center",
            }}
          >
            <Icon name={hit ? "mail" : "user"} size={34} color={hit ? C.navy : on ? C.teal : C.dim} stroke={hit ? 2.2 : 1.8} />
          </div>
        );
      })}

      {[...COURSE].map((i, k) => {
        const tx = GRID_X + (i % COLS) * CELL + 38;
        const ty = GRID_Y + Math.floor(i / COLS) * CELL + 38;
        const p = interpolate(f, [SEND_AT + 4 + k * 3, SEND_AT + 26], [0, 1], {
          extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic),
        });
        if (p <= 0 || p >= 1) return null;
        const x = origin.x + (tx - origin.x) * p;
        const y = origin.y + (ty - origin.y) * p - Math.sin(p * Math.PI) * 140;
        return (
          <div key={k} style={{ position: "absolute", left: x - 9, top: y - 9, width: 18, height: 18, borderRadius: 9, background: C.teal, boxShadow: `0 0 18px ${C.teal}, 0 0 40px ${C.teal}` }} />
        );
      })}

      {f > SEND_AT + 34 && (() => {
        const s = spring({ frame: f - SEND_AT - 34, fps, config: SMOOTH });
        const acks = Math.round(interpolate(f, [SEND_AT + 50, SEND_AT + 90], [0, 4], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
        const stat = (icon: IconName, label: string, value: string) => (
          <Glass style={{ padding: "16px 26px", display: "flex", alignItems: "center", gap: 14, fontFamily, fontSize: 28, fontWeight: 500, color: C.white }}>
            <Icon name={icon} size={28} color={C.teal} /> {label} <span style={{ color: C.teal, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{value}</span>
          </Glass>
        );
        return (
          <div style={{ position: "absolute", left: GRID_X, top: GRID_Y + ROWS * CELL + 30, display: "flex", gap: 20, opacity: s, transform: `translateY(${(1 - s) * 20}px)` }}>
            {stat("mail", "Yetib bordi", "5 / 5")}
            {stat("eye", "Tanishdi", `${acks} / 5`)}
          </div>
        );
      })()}
    </AbsoluteFill>
  );
};
