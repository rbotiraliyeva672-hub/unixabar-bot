import React from "react";
import { Composition } from "remotion";
import { Main, TOTAL } from "./Main";
import { FPS, W, H } from "./theme";

export const RemotionRoot: React.FC = () => (
  <Composition id="Main" component={Main} durationInFrames={TOTAL} fps={FPS} width={W} height={H} />
);
