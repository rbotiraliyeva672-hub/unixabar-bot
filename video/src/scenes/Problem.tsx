import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { C, fontFamily, SMOOTH } from "../theme";
import { Kicker, useCount, WordReveal, Glass } from "../components";
import { Icon } from "../icons";

const PAINS = [
  "Hammaga bir xil xabar — kimga tegishli, noma'lum",
  "Kim o'qiganini hech kim bilmaydi",
  "Muhim e'lon yuzlab xabarlar ostida qoladi",
];

export const Problem: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const n = useCount(2487, 8, 55);
  const numS = spring({ frame: f - 5, fps, config: SMOOTH });
  const qS = spring({ frame: f - 128, fps, config: SMOOTH });

  return (
    <AbsoluteFill style={{ padding: "120px 140px", flexDirection: "row", gap: 100, alignItems: "center" }}>
      <div style={{ flex: 1 }}>
        <Kicker text="Muammo" />
        <div
          style={{
            fontFamily, fontWeight: 700, fontSize: 210, color: C.red, lineHeight: 1, marginTop: 30, letterSpacing: -6,
            opacity: numS, transform: `translateY(${(1 - numS) * 40}px)`, fontVariantNumeric: "tabular-nums",
          }}
        >
          {n.toLocaleString("ru-RU")}
        </div>
        <WordReveal text="o'qilmagan xabar bitta guruhda" delay={30} size={50} weight={500} color={C.mist} />
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 24 }}>
        {PAINS.map((p, i) => {
          const s = spring({ frame: f - 45 - i * 12, fps, config: SMOOTH });
          return (
            <Glass key={i} style={{ padding: "28px 32px", display: "flex", gap: 24, alignItems: "center", opacity: s, transform: `translateX(${(1 - s) * 120}px)` }}>
              <div style={{ width: 56, height: 56, borderRadius: 14, background: "rgba(240,86,106,0.14)", border: "1px solid rgba(240,86,106,0.35)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Icon name="x" size={28} color={C.red} stroke={2.2} />
              </div>
              <div style={{ fontFamily, fontSize: 34, fontWeight: 500, color: C.white }}>{p}</div>
            </Glass>
          );
        })}
      </div>
      {f > 125 && (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-end", paddingBottom: 80 }}>
          <div style={{ fontFamily, fontSize: 56, fontWeight: 600, color: C.teal, opacity: qS, transform: `translateY(${(1 - qS) * 30}px)`, letterSpacing: -1 }}>
            Yechim bormi?
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
