import React from "react";
import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { C, fontFamily, SMOOTH } from "../theme";
import { WordReveal } from "../components";
import { IconTile, IconName } from "../icons";

const BADGES: { icon: IconName; title: string; sub: string }[] = [
  { icon: "bolt", title: "24/7", sub: "uzluksiz ishlaydi" },
  { icon: "cloud", title: "0 so'm", sub: "server xarajati" },
  { icon: "shield", title: "34 test", sub: "avtomatik tekshiruv" },
  { icon: "lock", title: "Himoya", sub: "huquqlar serverda tekshiriladi" },
];

export const Trust: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 70 }}>
      <WordReveal text="Ishonchli. Bepul. Uzluksiz." size={92} weight={700} stagger={6} highlight={["Bepul"]} style={{ textAlign: "center" }} />
      <div style={{ display: "flex", gap: 28 }}>
        {BADGES.map((b, i) => {
          const s = spring({ frame: f - 14 - i * 5, fps, config: SMOOTH });
          return (
            <div
              key={i}
              style={{
                width: 340, padding: "34px 28px", borderRadius: 20,
                background: "rgba(255,255,255,0.05)", border: "1px solid rgba(94,224,207,0.3)",
                opacity: s, transform: `translateY(${(1 - s) * 40}px)`,
              }}
            >
              <IconTile name={b.icon} size={64} />
              <div style={{ fontFamily, fontSize: 48, fontWeight: 700, color: C.white, marginTop: 20, letterSpacing: -1 }}>{b.title}</div>
              <div style={{ fontFamily, fontSize: 23, fontWeight: 400, color: C.mist, marginTop: 4 }}>{b.sub}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
