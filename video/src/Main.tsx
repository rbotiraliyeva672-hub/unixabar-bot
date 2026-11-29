import React from "react";
import { AbsoluteFill, Audio, staticFile } from "remotion";
import { TransitionSeries, linearTiming, springTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { slide } from "@remotion/transitions/slide";
import { wipe } from "@remotion/transitions/wipe";
import { flip } from "@remotion/transitions/flip";
import { clockWipe } from "@remotion/transitions/clock-wipe";
import { Background } from "./components";
import { W, H } from "./theme";
import { Hook } from "./scenes/Hook";
import { Problem } from "./scenes/Problem";
import { Reveal } from "./scenes/Reveal";
import { Register } from "./scenes/Register";
import { Target } from "./scenes/Target";
import { Features } from "./scenes/Features";
import { Trust } from "./scenes/Trust";
import { Cta } from "./scenes/Cta";

// Sahnalar va o'tishlar (kadrlarda, 30 fps). Jami: 1458 - 108 = 1350 kadr = 45 soniya.
export const SCENES = [165, 165, 165, 225, 225, 255, 105, 153];
export const TRANSITIONS = [15, 18, 15, 15, 15, 15, 15];
export const TOTAL = SCENES.reduce((a, b) => a + b, 0) - TRANSITIONS.reduce((a, b) => a + b, 0);

export const Main: React.FC = () => (
  <AbsoluteFill>
    {/* Original musiqa va effektlar: music/generate.mjs (npm run music) */}
    <Audio src={staticFile("music.wav")} />
    <Background />
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={SCENES[0]}><Hook /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={slide({ direction: "from-right" })} timing={springTiming({ config: { damping: 200 }, durationInFrames: TRANSITIONS[0] })} />
      <TransitionSeries.Sequence durationInFrames={SCENES[1]}><Problem /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={clockWipe({ width: W, height: H })} timing={linearTiming({ durationInFrames: TRANSITIONS[1] })} />
      <TransitionSeries.Sequence durationInFrames={SCENES[2]}><Reveal /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={slide({ direction: "from-bottom" })} timing={springTiming({ config: { damping: 200 }, durationInFrames: TRANSITIONS[2] })} />
      <TransitionSeries.Sequence durationInFrames={SCENES[3]}><Register /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={wipe({ direction: "from-left" })} timing={linearTiming({ durationInFrames: TRANSITIONS[3] })} />
      <TransitionSeries.Sequence durationInFrames={SCENES[4]}><Target /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={flip({ direction: "from-right" })} timing={springTiming({ config: { damping: 200 }, durationInFrames: TRANSITIONS[4] })} />
      <TransitionSeries.Sequence durationInFrames={SCENES[5]}><Features /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={slide({ direction: "from-left" })} timing={springTiming({ config: { damping: 200 }, durationInFrames: TRANSITIONS[5] })} />
      <TransitionSeries.Sequence durationInFrames={SCENES[6]}><Trust /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: TRANSITIONS[6] })} />
      <TransitionSeries.Sequence durationInFrames={SCENES[7]}><Cta /></TransitionSeries.Sequence>
    </TransitionSeries>
  </AbsoluteFill>
);
