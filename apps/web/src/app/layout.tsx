import type { Metadata } from "next";
import "./globals.css";


export const metadata: Metadata = {
  title: { default: "CloudScale | Deploy on your terms", template: "%s | CloudScale" },
  description:
    "Self-host GitHub-to-Docker deployments, monitor releases, investigate failures with your local AI Copilot, and approve eligible rollbacks in CloudScale.",
  icons: {
    icon: "/favicon.svg",
  },
  manifest: "/site.webmanifest",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="scroll-smooth">
      <body
        className="font-sans antialiased"
      >
        {children}
      </body>
    </html>
  );
}
