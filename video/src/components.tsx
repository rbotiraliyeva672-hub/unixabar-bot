import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { C, fontFamily, SMOOTH } from "./theme";

/** Butun video ortidagi fon: gradient, sekin suzuvchi nurli dog'lar, nozik setka. */
export const Background: React.FC = () => {
  const f = useCurrentFrame();
  const blob = (x: number, y: number, r: number, color: string, speed: number, phase: number) => (
    <div
      style={{
        position: "absolute",
        left: x + Math.sin(f / speed + phase) * 100 - r,
        top: y + Math.cos(f / (speed * 1.3) + phase) * 70 - r,
        width: r * 2, height: r * 2, borderRadius: "50%", background: color, filter: "blur(130px)", opacity: 0.45,
      }}
    />
  );
  return (
    <AbsoluteFill style={{ background: `linear-gradient(135deg, ${C.blue} 0%, ${C.navy} 70%)`, overflow: "hidden" }}>
      {blob(300, 250, 320, "#1C6FA8", 90, 0)}
      {blob(1600, 850, 380, "#0F8F86", 110, 2)}
      {blob(1500, 200, 220, "#2A4F9E", 80, 4)}
      <AbsoluteFill
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          backgroundPosition: `${(f * 0.4) % 64}px ${(f * 0.4) % 64}px`,
        }}
      />
    </AbsoluteFill>
  );
};

/** So'zma-so'z paydo bo'ladigan sarlavha (sokin: siljish + xiralikdan aniqlik). */
export const WordReveal: React.FC<{
  text: string; delay?: number; size?: number; color?: string; weight?: number; stagger?: number;
  style?: React.CSSProperties; highlight?: string[];
}> = ({ text, delay = 0, size = 72, color = C.white, weight = 700, stagger = 3, style, highlight = [] }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(" ");
  return (
    <div style={{ fontFamily, fontSize: size, fontWeight: weight, color, lineHeight: 1.15, letterSpacing: -size * 0.02, ...style }}>
      {words.map((w, i) => {
        const s = spring({ frame: f - delay - i * stagger, fps, config: SMOOTH });
        const hl = highlight.includes(w.replace(/[.,!?…]/g, ""));
        return (
          <span
            key={i}
            style={{
              display: "inline-block", marginRight: size * 0.24,
              transform: `translateY(${(1 - s) * size * 0.45}px)`,
              opacity: s, filter: `blur(${(1 - s) * 6}px)`,
              color: hl ? C.teal : undefined,
            }}
          >
            {w}
          </span>
        );
      })}
    </div>
  );
};

/** Shisha effektli karta. */
export const Glass: React.FC<{ style?: React.CSSProperties; children: React.ReactNode }> = ({ style, children }) => (
  <div
    style={{
      background: "rgba(255,255,255,0.055)", border: "1px solid rgba(255,255,255,0.12)",
      borderRadius: 20, backdropFilter: "blur(12px)", boxShadow: "0 24px 60px rgba(0,0,0,0.3)",
      ...style,
    }}
  >
    {children}
  </div>
);

/** Kichik bo'lim yorlig'i. */
export const Kicker: React.FC<{ text: string; delay?: number }> = ({ text, delay = 0 }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f - delay, fps, config: SMOOTH });
  return (
    <div
      style={{
        fontFamily, fontSize: 22, fontWeight: 600, letterSpacing: 5, color: C.teal,
        textTransform: "uppercase", opacity: s, display: "flex", alignItems: "center", gap: 16,
      }}
    >
      <div style={{ width: 56 * s, height: 2, background: C.teal }} />
      {text}
    </div>
  );
};

/** Raqamni sanab chiqish. */
export const useCount = (to: number, start: number, end: number) => {
  const f = useCurrentFrame();
  return Math.round(
    interpolate(f, [start, end], [0, to], {
      extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic),
    }),
  );
};

/** Bosish effekti: kengayuvchi halqa. */
export const Tap: React.FC<{ x: number; y: number; at: number }> = ({ x, y, at }) => {
  const f = useCurrentFrame();
  const t = f - at;
  if (t < 0 || t > 18) return null;
  const p = t / 18;
  return (
    <div
      style={{
        position: "absolute", left: x - 34, top: y - 34, width: 68, height: 68, borderRadius: "50%",
        border: `3px solid ${C.teal}`, transform: `scale(${0.4 + p * 1.2})`, opacity: 1 - p,
      }}
    />
  );
};
