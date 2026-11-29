import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, Easing, spring, useVideoConfig } from "remotion";
import { C, fontFamily, SMOOTH } from "../theme";
import { WordReveal } from "../components";
import { Icon } from "../icons";

const NAMES = ["Aziz", "Malika", "Jasur", "Dilnoza", "Bekzod", "Sevara", "Otabek", "Nigora", "Sardor", "Kamola"];
const COLORS = ["#E07A5F", "#9C7AC9", "#4FA3C7", "#6FAF7E", "#D4A24C", "#C9668C", "#6F7FC0", "#4AA79B"];
const SPAM = [
  "Kim uyga vazifani bildi?", "Hahaha", "Ertaga dars bormi?", "+1", "Rasm yuboring", "Men ham bilmayman",
  "Bugun kechikaman", "Kim kutubxonaga boradi?", "Ok", "Qaysi auditoriya?", "Kimda konspekt bor?",
  "Ertaga ko'rishamiz", "Ha", "Telefonim o'chib qoldi", "Kim bilan guruhdamiz?", "Rahmat",
];
const IMPORTANT = 9;

export const Hook: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();

  const scroll = interpolate(f, [0, 110], [0, 2600], { extrapolateRight: "clamp", easing: Easing.in(Easing.quad) });
  const blur = interpolate(f, [80, 105], [0, 14], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const dim = interpolate(f, [80, 105], [0, 0.7], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const unread = Math.round(interpolate(f, [0, 110], [12, 2487], { extrapolateRight: "clamp", easing: Easing.in(Easing.quad) }));
  const enter = spring({ frame: f, fps, config: SMOOTH });

  const messages = Array.from({ length: 44 }, (_, i) => ({
    name: NAMES[i % NAMES.length],
    color: COLORS[(i * 3) % COLORS.length],
    text: i === IMPORTANT ? "DIQQAT! Imtihon ertaga 09:00 ga ko'chirildi" : SPAM[(i * 7) % SPAM.length],
    important: i === IMPORTANT,
  }));

  return (
    <AbsoluteFill style={{ background: "rgba(3,10,20,0.75)" }}>
      <AbsoluteFill style={{ filter: `blur(${blur}px)`, transform: `scale(${1 + dim * 0.06})`, opacity: enter }}>
        <div
          style={{
            position: "absolute", left: 510, top: 0, width: 900, height: 110, zIndex: 2,
            background: C.chat2, display: "flex", alignItems: "center", padding: "0 32px", gap: 22,
            fontFamily, color: C.white, boxShadow: "0 10px 30px rgba(0,0,0,0.4)",
          }}
        >
          <div style={{ width: 62, height: 62, borderRadius: 31, background: "#3E5A8A", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Icon name="users" size={32} color="#fff" />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 28, fontWeight: 600 }}>3-kurs · Umumiy guruh</div>
            <div style={{ fontSize: 21, color: "#8FA3B5" }}>1 248 a'zo · {Math.min(37, Math.round(f / 3) + 5)} kishi yozmoqda...</div>
          </div>
          <div style={{ minWidth: 120, padding: "8px 18px", borderRadius: 30, background: C.red, fontSize: 28, fontWeight: 700, textAlign: "center", fontVariantNumeric: "tabular-nums" }}>
            {unread.toLocaleString("ru-RU")}
          </div>
        </div>
        <div style={{ position: "absolute", left: 510, top: 110, width: 900, height: 970, background: C.chat, overflow: "hidden" }}>
          <div style={{ transform: `translateY(${-scroll}px)`, padding: "30px 40px", display: "flex", flexDirection: "column", gap: 18 }}>
            {messages.map((m, i) => (
              <div key={i} style={{ display: "flex", gap: 16, alignItems: "flex-end" }}>
                <div style={{ width: 50, height: 50, borderRadius: 25, background: m.color, flexShrink: 0, fontFamily, fontWeight: 600, fontSize: 22, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {m.name[0]}
                </div>
                <div
                  style={{
                    background: m.important ? "#35202A" : C.chat2, borderRadius: 16, padding: "13px 20px", maxWidth: 680,
                    border: m.important ? `2px solid ${C.red}` : "none", fontFamily,
                  }}
                >
                  <div style={{ fontSize: 20, fontWeight: 600, color: m.color }}>{m.name}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: m.important ? 28 : 26, color: C.white, fontWeight: m.important ? 700 : 400 }}>
                    {m.important && <Icon name="alert" size={28} color={C.red} stroke={2.2} />}
                    {m.text}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </AbsoluteFill>

      <AbsoluteFill style={{ background: `rgba(3,10,20,${dim})` }} />

      {f > 92 && (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <div style={{ textAlign: "center" }}>
            <WordReveal text="Muhim e'lon..." delay={92} size={110} weight={700} style={{ justifyContent: "center" }} />
            <WordReveal text="yana yo'qoldimi?" delay={110} size={110} weight={700} color={C.red} style={{ marginTop: 6 }} />
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
