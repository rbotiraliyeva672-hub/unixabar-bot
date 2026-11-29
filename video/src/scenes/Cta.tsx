import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { C, fontFamily, SMOOTH } from "../theme";
import { Icon } from "../icons";

export const Cta: React.FC = () => {
  const f = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const logo = spring({ frame: f, fps, config: SMOOTH });
  const pill = spring({ frame: f - 20, fps, config: SMOOTH });
  const fadeOut = interpolate(f, [durationInFrames - 18, durationInFrames], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const appear = (d: number) => interpolate(f, [d, d + 15], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const glow = 30 + Math.sin(f / 8) * 12;

  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{ width: 200, height: 200, borderRadius: "50%", overflow: "hidden", opacity: logo, transform: `scale(${0.85 + logo * 0.15})`, boxShadow: `0 0 60px rgba(94,224,207,0.35)` }}>
          <Img src={staticFile("logo-mark.svg")} style={{ width: "100%", height: "100%" }} />
        </div>
        <div style={{ fontFamily, fontSize: 50, fontWeight: 600, color: C.white, marginTop: 40, opacity: appear(12), letterSpacing: -1 }}>
          Telegramda hoziroq sinab ko'ring
        </div>
        <div
          style={{
            marginTop: 34, padding: "24px 60px", borderRadius: 18, opacity: pill, transform: `translateY(${(1 - pill) * 20}px)`,
            background: C.teal, fontFamily, fontSize: 76, fontWeight: 700, color: C.navy, letterSpacing: -2,
            display: "flex", alignItems: "center", gap: 24, boxShadow: `0 0 ${glow}px rgba(94,224,207,0.5)`,
          }}
        >
          @UniXabar_bot <Icon name="arrow" size={60} color={C.navy} stroke={2.4} />
        </div>
        <div style={{ display: "flex", gap: 46, marginTop: 44 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, fontFamily, fontSize: 28, fontWeight: 500, color: C.mist, opacity: appear(40) }}>
            <Icon name="globe" size={30} color={C.teal} /> O'zbekcha · Русский · English
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, fontFamily, fontSize: 28, fontWeight: 500, color: C.mist, opacity: appear(50) }}>
            <Icon name="headset" size={30} color={C.teal} /> Texnik yordam: <span style={{ color: C.white }}>@btrlvxlll12 · @whiiyh</span>
          </div>
        </div>
        <div style={{ fontFamily, fontSize: 38, fontWeight: 600, color: C.white, marginTop: 56, opacity: appear(70), letterSpacing: -0.5 }}>
          UniXabar — har bir e'lon <span style={{ color: C.teal }}>o'z egasiga</span>
        </div>
      </div>
      <AbsoluteFill style={{ background: C.navy, opacity: fadeOut }} />
    </AbsoluteFill>
  );
};
