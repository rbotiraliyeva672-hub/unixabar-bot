import React from "react";

// Chiziqli (outline) ikonalar — 24×24, bir xil uslubda.
const PATHS: Record<string, React.ReactNode> = {
  clock: (<><circle cx="12" cy="12" r="9.5" /><path d="M12 6.5V12l3.5 2" /></>),
  eye: (<><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>),
  trash: (<><path d="M3.5 6h17" /><path d="M8.5 6V4h7v2" /><path d="M18.5 6l-1 14h-11l-1-14" /><path d="M10 10.5v6M14 10.5v6" /></>),
  message: (<path d="M20.5 15a2 2 0 0 1-2 2H8l-4.5 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z" />),
  globe: (<><circle cx="12" cy="12" r="9.5" /><path d="M2.5 12h19" /><path d="M12 2.5a14.5 14.5 0 0 1 0 19M12 2.5a14.5 14.5 0 0 0 0 19" /></>),
  chart: (<><path d="M3.5 3.5v17h17" /><path d="M8 16v-4M12.5 16V8M17 16v-7" /></>),
  bolt: (<path d="M13 2.5L4 14h7.5l-1 7.5L20 10h-7.5z" />),
  cloud: (<path d="M17.5 19H8a5.5 5.5 0 1 1 1.4-10.8A6 6 0 0 1 21 11.5 3.8 3.8 0 0 1 17.5 19z" />),
  shield: (<><path d="M12 21.5s7.5-3.6 7.5-9.5V5.3L12 2.5 4.5 5.3V12c0 5.9 7.5 9.5 7.5 9.5z" /><path d="M8.8 12l2.2 2.2 4.3-4.4" /></>),
  lock: (<><rect x="4" y="10.5" width="16" height="11" rx="2" /><path d="M7.5 10.5V7a4.5 4.5 0 0 1 9 0v3.5" /></>),
  mail: (<><rect x="2.5" y="4.5" width="19" height="15" rx="2" /><path d="M3 6.5l9 6.5 9-6.5" /></>),
  user: (<><circle cx="12" cy="8" r="4" /><path d="M4.5 21v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1" /></>),
  users: (<><circle cx="9" cy="8" r="3.8" /><path d="M2.5 20.5v-.8a5.7 5.7 0 0 1 5.7-5.7h1.6a5.7 5.7 0 0 1 5.7 5.7v.8" /><path d="M16 4.3a3.8 3.8 0 0 1 0 7.4M21.5 20.5v-.8a5.7 5.7 0 0 0-3.6-5.3" /></>),
  x: (<path d="M17.5 6.5l-11 11M6.5 6.5l11 11" />),
  check: (<path d="M20 6.5L9 17.5 4 12.5" />),
  building: (<><path d="M3 21h18" /><path d="M5 21V9l7-5.5L19 9v12" /><path d="M9.5 21v-5.5h5V21" /></>),
  book: (<><path d="M4.5 19.5a2.5 2.5 0 0 1 2.5-2.5h12.5V3H7a2.5 2.5 0 0 0-2.5 2.5z" /><path d="M4.5 19.5A2.5 2.5 0 0 0 7 22h12.5v-5" /></>),
  cap: (<><path d="M22 9.5L12 4.5 2 9.5l10 5z" /><path d="M6 11.5v5c3.3 2.2 8.7 2.2 12 0v-5" /></>),
  send: (<><path d="M21.5 2.5L10.5 13.5" /><path d="M21.5 2.5l-7 19-4-8-8-4z" /></>),
  alert: (<><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4.5M12 17.2v.1" /></>),
  headset: (<><path d="M3.5 15v-3a8.5 8.5 0 0 1 17 0v3" /><rect x="2.5" y="14" width="4.5" height="6.5" rx="1.5" /><rect x="17" y="14" width="4.5" height="6.5" rx="1.5" /></>),
  arrow: (<path d="M4 12h16M14 6l6 6-6 6" />),
};

export type IconName = keyof typeof PATHS;

export const Icon: React.FC<{ name: IconName; size?: number; color?: string; stroke?: number; style?: React.CSSProperties }> = ({
  name, size = 32, color = "currentColor", stroke = 1.8, style,
}) => (
  <svg
    width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke}
    strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, ...style }}
  >
    {PATHS[name]}
  </svg>
);

/** Ikona uchun yumshoq kvadrat fon. */
export const IconTile: React.FC<{ name: IconName; size?: number; color?: string; bg?: string }> = ({
  name, size = 72, color = "#5EE0CF", bg = "rgba(94,224,207,0.12)",
}) => (
  <div
    style={{
      width: size, height: size, borderRadius: size * 0.28, background: bg,
      border: `1px solid ${color}33`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
    }}
  >
    <Icon name={name} size={size * 0.5} color={color} />
  </div>
);
