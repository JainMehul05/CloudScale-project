export const colors = {
  background: {
    primary: "#1b1a17",
    secondary: "#211e19",
    tertiary: "#23211c",
    elevated: "#2a2721",
    card: "#23211c",
  },
  border: {
    subtle: "rgba(255,255,255,0.04)",
    default: "rgba(255,255,255,0.08)",
    strong: "rgba(255,255,255,0.15)",
    focus: "#ff9d78",
    accent: "rgba(255,157,120,0.3)",
  },
  text: {
    primary: "#FFFFFF",
    secondary: "#bbb1a3",
    muted: "#a9a296",
    inverse: "#171613",
    link: "#ff9d78",
    accent: "#ff9d78",
  },
  accent: {
    primary: {
      400: "#ff9d78",
      500: "#f18460",
      600: "#c45b3a",
    },
    secondary: {
      400: "#df6946",
      500: "#bc5033",
      600: "#923c2a",
    },
    purple: {
      400: "#d8b798",
      500: "#ce9778",
      600: "#af7759",
    },
    success: {
      400: "#a5dcae",
      500: "#81bb8e",
      600: "#659773",
    },
    danger: {
      400: "#ffa397",
      500: "#ec8076",
      600: "#b9564e",
    },
  },
  gradients: {
    primary: "linear-gradient(135deg, #ff9d78 0%, #df6946 50%, #ce9778 100%)",
    primaryHover: "linear-gradient(135deg, #f18460 0%, #bc5033 50%, #af7759 100%)",
    subtle: "linear-gradient(135deg, rgba(255,157,120,0.08) 0%, rgba(223,105,70,0.04) 100%)",
    card: "linear-gradient(135deg, rgba(255,255,255,0.02) 0%, rgba(255,255,255,0.01) 100%)",
    glow: "radial-gradient(ellipse at center, rgba(255,157,120,0.12) 0%, transparent 70%)",
    glowStrong: "radial-gradient(ellipse at center, rgba(255,157,120,0.2) 0%, transparent 60%)",
    mesh: "linear-gradient(135deg, rgba(255,157,120,0.06) 0%, rgba(223,105,70,0.03) 50%, rgba(206,151,120,0.02) 100%)",
    cyan: "linear-gradient(135deg, #ff9d78 0%, #f18460 100%)",
    purple: "linear-gradient(135deg, #ce9778 0%, #d8b798 100%)",
  },
  shadows: {
    sm: "0 1px 2px 0 rgba(0,0,0,0.4)",
    md: "0 4px 8px -2px rgba(0,0,0,0.5), 0 2px 4px -2px rgba(0,0,0,0.3)",
    lg: "0 12px 16px -4px rgba(0,0,0,0.5), 0 4px 6px -4px rgba(0,0,0,0.4)",
    xl: "0 24px 32px -8px rgba(0,0,0,0.6), 0 8px 12px -6px rgba(0,0,0,0.5)",
    glow: "0 0 24px -6px rgba(255,157,120,0.35)",
    glowStrong: "0 0 48px -12px rgba(255,157,120,0.45)",
    inner: "inset 0 1px 0 0 rgba(255,255,255,0.05)",
    card: "0 0 0 1px rgba(255,255,255,0.04), 0 12px 16px -4px rgba(0,0,0,0.5)",
    cardHover: "0 0 0 1px rgba(255,157,120,0.3), 0 20px 40px -12px rgba(255,157,120,0.2)",
  },
  status: {
    deployed: {
      bg: "rgba(165,220,174,0.12)",
      text: "#a5dcae",
      border: "rgba(165,220,174,0.25)",
      dot: "#a5dcae",
    },
    building: {
      bg: "rgba(237,195,134,0.12)",
      text: "#edc386",
      border: "rgba(237,195,134,0.25)",
      dot: "#edc386",
    },
    pending: {
      bg: "rgba(255,157,120,0.12)",
      text: "#ff9d78",
      border: "rgba(255,157,120,0.25)",
      dot: "#ff9d78",
    },
    failed: {
      bg: "rgba(255,163,151,0.12)",
      text: "#ffa397",
      border: "rgba(255,163,151,0.25)",
      dot: "#ffa397",
    },
    stopped: {
      bg: "rgba(107,114,128,0.12)",
      text: "#9CA3AF",
      border: "rgba(107,114,128,0.25)",
      dot: "#9CA3AF",
    },
  },
};

export const spacing = {
  0: "0",
  1: "0.25rem",
  2: "0.5rem",
  3: "0.75rem",
  4: "1rem",
  5: "1.25rem",
  6: "1.5rem",
  8: "2rem",
  10: "2.5rem",
  12: "3rem",
  16: "4rem",
  20: "5rem",
  24: "6rem",
};

export const borderRadius = {
  none: "0",
  sm: "0.25rem",
  md: "0.375rem",
  lg: "0.5rem",
  xl: "0.75rem",
  "2xl": "1rem",
  "3xl": "1.5rem",
  full: "9999px",
};

export const typography = {
  fontFamilies: {
    sans: "var(--font-body), system-ui, sans-serif",
    display: "var(--font-display), system-ui, sans-serif",
    mono: "var(--font-mono), 'JetBrains Mono', 'Fira Code', monospace",
  },
  fontSizes: {
    xs: "0.75rem",
    sm: "0.875rem",
    base: "1rem",
    lg: "1.125rem",
    xl: "1.25rem",
    "2xl": "1.5rem",
    "3xl": "1.875rem",
    "4xl": "2.25rem",
    "5xl": "3rem",
    "6xl": "3.75rem",
  },
  fontWeights: {
    normal: "400",
    medium: "500",
    semibold: "600",
    bold: "700",
  },
  lineHeights: {
    tight: "1.1",
    normal: "1.5",
    relaxed: "1.625",
  },
  letterSpacing: {
    tight: "-0.02em",
    normal: "0",
    wide: "0.02em",
    wider: "0.04em",
    widest: "0.1em",
  },
};

export const transitions = {
  fast: "120ms ease",
  normal: "200ms ease",
  slow: "300ms ease",
  spring: "400ms cubic-bezier(0.16, 1, 0.3, 1)",
};

export const breakpoints = {
  sm: "640px",
  md: "768px",
  lg: "1024px",
  xl: "1280px",
  "2xl": "1536px",
};

export const zIndex = {
  base: 0,
  dropdown: 100,
  sticky: 200,
  fixed: 300,
  modalBackdrop: 400,
  modal: 500,
  popover: 600,
  tooltip: 700,
  toast: 800,
};

export const componentStyles = {
  card: {
    base: "bg-card text-card-foreground border border-[#4f463b] rounded-md",
    hover: "hover:border-[#76604f] transition-colors duration-150",
    elevated: "shadow-[0_8px_24px_#0002]",
    interactive: "bg-card border border-[#4f463b] rounded-md hover:bg-[#302820] hover:border-[#76604f] transition-colors cursor-pointer",
    glass: "bg-[#26221d] border border-[#4f463b] rounded-md",
    glassHover: "hover:border-[#76604f] hover:bg-[#302820] transition-colors duration-150",
  },
  button: {
    primary: "inline-flex min-h-10 items-center justify-center gap-2 rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-[#ffb194] disabled:opacity-50 disabled:cursor-not-allowed",
    secondary: "inline-flex min-h-10 items-center justify-center gap-2 rounded-sm border border-border bg-[#2b251e] px-4 py-2 text-sm font-medium text-[#f1e7d8] transition-colors hover:bg-[#443124]",
    ghost: "inline-flex min-h-10 items-center justify-center gap-2 rounded-sm px-3 py-2 text-sm font-medium text-zinc-400 transition-colors hover:text-white hover:bg-white/5",
    danger: "inline-flex min-h-10 items-center justify-center gap-2 rounded-sm border border-[#a96f65] bg-[#492e28] px-4 py-2 text-sm font-semibold text-[#ffd3cb] transition-colors hover:bg-[#62392d]",
    icon: "inline-flex size-10 items-center justify-center rounded-sm border border-border bg-[#2b251e] text-zinc-300 transition-colors hover:text-white hover:bg-[#443124]",
    glass: "inline-flex min-h-10 items-center justify-center gap-2 rounded-sm border border-border bg-[#2b251e] px-4 py-2 text-sm font-medium text-[#f1e7d8] transition-colors hover:bg-[#443124]",
  },
  input: {
    base: "w-full min-w-0 min-h-11 rounded-sm border border-input bg-[#191713] px-3 py-2.5 text-sm text-[#f4eee1] placeholder:text-[#a99d90] focus-visible:border-ring transition-colors",
    error: "border-[#ffa397] focus-visible:border-[#ffa397]",
    disabled: "opacity-50 cursor-not-allowed",
  },
  badge: {
    base: `
      inline-flex items-center gap-1.5
      px-2.5 py-1 rounded-full text-[11px] font-medium border
    `,
    dot: "w-1.5 h-1.5 rounded-full",
  },
  modal: {
    overlay: `
      fixed inset-0 z-50 bg-black/70 backdrop-blur-sm
      animate-in fade-in duration-200
    `,
    content: `
      fixed left-1/2 top-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2 p-4
      animate-in zoom-in-95 fade-in duration-200
    `,
  },
  scrollbar: `
    &::-webkit-scrollbar { width: 8px; height: 8px; }
    &::-webkit-scrollbar-track { background: transparent; }
    &::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 4px; }
    &::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.2); }
  `,
};

export function getStatusStyles(status: keyof typeof colors.status) {
  return colors.status[status] || colors.status.pending;
}

export function cn(...classes: (string | undefined | null | false)[]) {
  return classes.filter(Boolean).join(" ");
}