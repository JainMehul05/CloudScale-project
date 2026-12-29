import type { ComponentProps } from "react";
import type { SignIn } from "@clerk/nextjs";

// Supported Clerk appearance tokens aligned with CloudScale's Liquid Champagne Glass surface.
export const clerkAppearance = {
  variables: {
    colorPrimary: "#ebd09d",
    colorPrimaryForeground: "#17130d",
    colorBackground: "transparent",
    colorForeground: "#f6f2eb",
    colorMuted: "rgba(255, 250, 240, 0.06)",
    colorMutedForeground: "#c2bbb0",
    colorInput: "rgba(8, 8, 7, 0.44)",
    colorInputForeground: "#faf6ef",
    colorBorder: "rgba(255, 250, 240, 0.14)",
    colorRing: "#ebd09d",
    colorDanger: "#ffb9b0",
    colorSuccess: "#a7e8be",
    fontFamily: "var(--font-body), system-ui, sans-serif",
    fontSize: "0.875rem",
    borderRadius: "0.7rem",
  },
  elements: {
    rootBox: "cloudscale-clerk-root",
    cardBox: "cloudscale-clerk-cardbox",
    card: "cloudscale-clerk-card",
    headerTitle: "cloudscale-clerk-title",
    headerSubtitle: "cloudscale-clerk-subtitle",
    formButtonPrimary: "cloudscale-clerk-button",
    formFieldInput: "cloudscale-clerk-input",
    formFieldInputShowPasswordButton: "cloudscale-clerk-eye",
    formFieldInputShowPasswordIcon: "cloudscale-clerk-eye-icon",
    formFieldLabel: "cloudscale-clerk-label",
    socialButtonsBlockButton: "cloudscale-clerk-social",
    dividerLine: "cloudscale-clerk-divider-line",
    dividerText: "cloudscale-clerk-divider-text",
    footer: "cloudscale-clerk-footer",
    footerAction: "cloudscale-clerk-footer-action",
    footerActionLink: "cloudscale-clerk-link",
    badge: "cloudscale-clerk-badge",
  },
} satisfies NonNullable<ComponentProps<typeof SignIn>["appearance"]>;
