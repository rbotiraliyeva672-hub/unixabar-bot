import { loadFont } from "@remotion/google-fonts/Inter";

export const { fontFamily } = loadFont("normal", {
  weights: ["400", "500", "600", "700"],
  subsets: ["latin", "cyrillic"],
});

export const C = {
  navy: "#081F38",
  navy2: "#0B2A4A",
  blue: "#12466E",
  teal: "#5EE0CF",
  teal2: "#22B5A3",
  white: "#FFFFFF",
  mist: "#B8C9D9",
  dim: "#7F96AB",
  red: "#F0566A",
  chat: "#17212B",
  chat2: "#1E2C3A",
  bubble: "#2B5278",
};

// Bir xil, sokin harakat uchun prujina sozlamalari
export const SMOOTH = { damping: 200, stiffness: 120 };
export const SOFT = { damping: 26, stiffness: 140 };

export const FPS = 30;
export const W = 1920;
export const H = 1080;
