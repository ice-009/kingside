import type { ReactNode } from "react";

/** Only the glyphs the shell itself needs; the icon set is a later issue. */
function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      className="ks-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const MoreIcon = () => (
  <Svg>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Svg>
);

export const CollapseIcon = ({ collapsed }: { collapsed: boolean }) => (
  <Svg>
    <path d={collapsed ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"} />
  </Svg>
);
