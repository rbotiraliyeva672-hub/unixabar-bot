import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { C, fontFamily, SMOOTH, SOFT } from "../theme";

const PARTICLES = Array.from({ length: 36 }, (_, i) => {
  const a = (i / 36) * Math.PI * 2 + (i % 3) * 0.3;
  return { a, dist: 380 + ((i * 53) % 420), size: 3 + ((i * 7) % 5), delay: (i * 5) % 14 };
});

export const Reveal: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const logo = spring({ frame: f - 6, fps, config: SOFT });
  const flash = interpolate(f, [0, 4, 16], [0, 0.6, 0], { extrapolateRight: "clamp" });

  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      {[0, 10, 20].map((d) => {
        const p = interpolate(f - d, [0, 70], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
        return (
          <div key={d} style={{ position: "absolute", width: 300, height: 300, borderRadius: "50%", border: `1.5px solid ${C.teal}`, transform: `scale(${0.6 + p * 4})`, opacity: (1 - p) * 0.6 }} />
        );
      })}
      {PARTICLES.map((p, i) => {
        const t = interpolate(f - p.delay, [0, 60], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.quad) });
        return (
          <div
            key={i}
            style={{
              position: "absolute", width: p.size, height: p.size, borderRadius: "50%", background: C.teal,
              transform: `translate(${Math.cos(p.a) * p.dist * t}px, ${Math.sin(p.a) * p.dist * t - 80}px)`,
              opacity: t > 0 ? (1 - t) * 0.8 : 0,
            }}
          />
        );
      })}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", transform: "translateY(-30px)" }}>
        <div
          style={{
            width: 320, height: 320, borderRadius: "50%", overflow: "hidden",
            transform: `scale(${0.7 + logo * 0.3})`, opacity: logo,
            boxShadow: `0 0 ${70 * logo}px rgba(94,224,207,0.4), 0 30px 80px rgba(0,0,0,0.5)`,
          }}
        >
          <Img src={staticFile("logo-mark.svg")} style={{ width: "100%", height: "100%" }} />
        </div>
        <div style={{ display: "flex", marginTop: 44 }}>
          {"UniXabar".split("").map((ch, i) => {
            const s = spring({ frame: f - 28 - i * 2, fps, config: SMOOTH });
            return (
              <span
                key={i}
                style={{
                  fontFamily, fontSize: 140, fontWeight: 700, letterSpacing: -4,
                  color: ch === "X" ? C.teal : C.white, display: "inline-block",
                  transform: `translateY(${(1 - s) * 50}px)`, opacity: s, filter: `blur(${(1 - s) * 8}px)`,
                }}
              >
                {ch}
              </span>
            );
          })}
        </div>
        <div
          style={{
            fontFamily, fontSize: 40, fontWeight: 500, color: C.mist, marginTop: 14,
            opacity: interpolate(f, [60, 80], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            letterSpacing: interpolate(f, [60, 100], [12, 2], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}
        >
          Har bir e'lon — <span style={{ color: C.teal, fontWeight: 600 }}>o'z egasiga</span>
        </div>
      </div>
      <AbsoluteFill style={{ background: "#fff", opacity: flash }} />
    </AbsoluteFill>
  );
};
