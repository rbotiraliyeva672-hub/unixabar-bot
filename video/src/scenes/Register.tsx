import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { C, fontFamily, SMOOTH } from "../theme";
import { Kicker, WordReveal, Tap } from "../components";
import { Icon, IconName } from "../icons";

type Step = { at: number; tapAt: number; icon: IconName; text: string; buttons: string[]; pick: number; grid?: number };

const STEPS: Step[] = [
  { at: 22, tapAt: 46, icon: "globe", text: "Tilni tanlang", buttons: ["O'zbekcha", "Русский", "English"], pick: 0, grid: 3 },
  { at: 56, tapAt: 84, icon: "building", text: "Fakultetingizni tanlang", buttons: ["Aniq fanlar fakulteti", "Tabiiy fanlar fakulteti", "Pedagogika fakulteti"], pick: 0 },
  { at: 94, tapAt: 122, icon: "book", text: "Yo'nalishingizni tanlang", buttons: ["Amaliy matematika", "Sun'iy intellekt", "Fizika"], pick: 1 },
  { at: 132, tapAt: 158, icon: "cap", text: "Kursingizni tanlang", buttons: ["1-kurs", "2-kurs", "3-kurs", "4-kurs"], pick: 1, grid: 2 },
];

const CHECKS = [
  { label: "Til", at: 46 },
  { label: "Fakultet va yo'nalish", at: 122 },
  { label: "Kurs", at: 158 },
];

const Bubble: React.FC<{ step: Step }> = ({ step }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f - step.at, fps, config: SMOOTH });
  const tapped = f >= step.tapAt;
  const cols = step.grid ?? 1;
  return (
    <div style={{ opacity: s, transform: `translateY(${(1 - s) * 30}px)` }}>
      <div style={{ background: C.bubble, borderRadius: "18px 18px 18px 6px", padding: "14px 18px", fontFamily, fontSize: 22, fontWeight: 500, color: C.white, display: "inline-flex", alignItems: "center", gap: 10 }}>
        <Icon name={step.icon} size={22} color={C.teal} />
        {step.text}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 8, marginTop: 8 }}>
        {step.buttons.map((b, i) => {
          const chosen = tapped && i === step.pick;
          return (
            <div
              key={i}
              style={{
                background: chosen ? C.teal2 : "rgba(255,255,255,0.08)", borderRadius: 10, padding: "12px 8px",
                textAlign: "center", fontFamily, fontSize: cols === 3 ? 18 : 20, fontWeight: 500,
                color: chosen ? C.navy : C.white,
              }}
            >
              {b}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const Register: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const phone = spring({ frame: f, fps, config: SMOOTH });
  const visible = STEPS.filter((s) => f >= s.at);
  const scroll = interpolate(f, [56, 70, 94, 108, 132, 146, 168, 182], [0, 250, 250, 520, 520, 760, 760, 900], {
    extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic),
  });
  const done = spring({ frame: f - 168, fps, config: SMOOTH });
  const taps = [
    { x: 95, y: 760, at: 46 },
    { x: 200, y: 750, at: 84 },
    { x: 200, y: 815, at: 122 },
    { x: 290, y: 760, at: 158 },
  ];

  return (
    <AbsoluteFill style={{ flexDirection: "row", alignItems: "center", padding: "0 150px", gap: 120 }}>
      <div style={{ flex: 1 }}>
        <Kicker text="Talaba uchun" />
        <WordReveal text="Ro'yxatdan o'tish — 1 daqiqa" delay={6} size={84} weight={700} style={{ marginTop: 24 }} highlight={["1", "daqiqa"]} />
        <div style={{ marginTop: 56, display: "flex", flexDirection: "column", gap: 24 }}>
          {CHECKS.map((c, i) => {
            const s = spring({ frame: f - 14 - i * 6, fps, config: SMOOTH });
            const ok = interpolate(f, [c.at, c.at + 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 22, opacity: s, transform: `translateX(${(1 - s) * -40}px)` }}>
                <div
                  style={{
                    width: 56, height: 56, borderRadius: 28, border: `2px solid ${C.teal}`, display: "flex",
                    alignItems: "center", justifyContent: "center", fontFamily, fontWeight: 600, fontSize: 24,
                    background: `rgba(94,224,207,${ok})`, color: C.teal,
                  }}
                >
                  {ok > 0.5 ? <Icon name="check" size={28} color={C.navy} stroke={2.6} /> : i + 1}
                </div>
                <div style={{ fontFamily, fontSize: 38, fontWeight: 500, color: ok > 0.5 ? C.white : C.mist }}>{c.label}</div>
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 52, fontFamily, fontSize: 32, fontWeight: 500, color: C.teal, opacity: done, transform: `translateY(${(1 - done) * 16}px)` }}>
          Endi faqat sizga tegishli e'lonlar keladi
        </div>
      </div>

      <div
        style={{
          width: 470, height: 900, borderRadius: 60, background: "#0A0F14", padding: 16,
          boxShadow: "0 50px 120px rgba(0,0,0,0.6), 0 0 0 2px rgba(255,255,255,0.12)",
          transform: `translateY(${(1 - phone) * 200}px)`, opacity: phone, position: "relative",
        }}
      >
        <div style={{ width: "100%", height: "100%", borderRadius: 46, background: C.chat, overflow: "hidden", position: "relative" }}>
          <div style={{ height: 96, background: C.chat2, display: "flex", alignItems: "center", gap: 16, padding: "20px 22px 0", position: "relative", zIndex: 2 }}>
            <Img src={staticFile("logo-mark.svg")} style={{ width: 52, height: 52, borderRadius: 26 }} />
            <div style={{ fontFamily, color: C.white }}>
              <div style={{ fontSize: 22, fontWeight: 600 }}>UniXabar</div>
              <div style={{ fontSize: 15, color: "#8FA3B5" }}>bot</div>
            </div>
          </div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 96, bottom: 0, overflow: "hidden" }}>
            <div style={{ padding: "24px 20px", display: "flex", flexDirection: "column", gap: 26, transform: `translateY(${-scroll + 520}px)` }}>
              {visible.map((s, i) => <Bubble key={i} step={s} />)}
              {f >= 168 && (
                <div style={{ opacity: done, transform: `translateY(${(1 - done) * 20}px)` }}>
                  <div style={{ background: "#173F37", border: `1.5px solid ${C.teal}`, borderRadius: 16, padding: "18px 20px", fontFamily, color: C.white, fontSize: 21, lineHeight: 1.5 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 600, marginBottom: 6 }}>
                      <Icon name="check" size={24} color={C.teal} stroke={2.4} /> Ro'yxatdan o'tdingiz
                    </div>
                    Aniq fanlar fakulteti<br />Sun'iy intellekt · 2-kurs
                  </div>
                </div>
              )}
            </div>
          </div>
          {taps.map((t, i) => <Tap key={i} x={t.x} y={t.y} at={t.at} />)}
        </div>
      </div>
    </AbsoluteFill>
  );
};
