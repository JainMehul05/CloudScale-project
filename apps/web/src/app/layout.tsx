import type { Metadata } from "next";
import { headers } from "next/headers";
import { ClerkProvider } from "@clerk/nextjs";
import { AuthModeProvider } from "@/components/auth/AuthModeContext";
import { clerkAppearance } from "@/components/auth/clerk-appearance";
import { getClerkPublishableKey, isClerkConfigured, isClerkMode } from "@/lib/auth-mode";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "CloudScale | From source to service", template: "%s | CloudScale" },
  description:
    "Self-host GitHub-to-Docker deployments, monitor releases, investigate failures with your local AI Copilot, and approve eligible rollbacks in CloudScale.",
  icons: {
    icon: "/favicon.svg",
  },
  manifest: "/site.webmanifest",
};

const PREFS_INIT_SCRIPT = `(function(){try{var r=localStorage.getItem("cloudscale.ui-preferences.v1");var d=document.documentElement;var t="system";if(r){var p=JSON.parse(r);if(p.theme==="light"||p.theme==="dark"||p.theme==="system")t=p.theme;if(typeof p.compactMode==="boolean")d.dataset.workspaceCompact=String(p.compactMode);}var eff=t==="system"?(window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):t;d.dataset.workspaceTheme=eff;d.dataset.workspaceThemePreference=t;}catch(e){}})();`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const managedIdentity = isClerkMode();
  const clerkConfigured = managedIdentity && isClerkConfigured();
  const publishableKey = clerkConfigured ? getClerkPublishableKey() : null;

  const content = (
    <AuthModeProvider value={{ managedIdentity, clerkConfigured }}>
      {children}
    </AuthModeProvider>
  );

  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: PREFS_INIT_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        {publishableKey ? (
          <ClerkProvider
            dynamic
            publishableKey={publishableKey}
            appearance={clerkAppearance}
            signInUrl="/auth/clerk/sign-in"
            signUpUrl="/auth/clerk/sign-up"
            signInFallbackRedirectUrl="/dashboard"
            signUpFallbackRedirectUrl="/dashboard"
          >
            {content}
          </ClerkProvider>
        ) : (
          content
        )}
      </body>
    </html>
  );
}
