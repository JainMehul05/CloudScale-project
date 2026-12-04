import type { Metadata } from "next";
import "./globals.css";


export const metadata: Metadata = {
  title: "CloudScale | Deploy Applications Automatically",
  description:
    "CloudScale is a cloud-native deployment platform that builds Docker containers, manages deployments, and provides AI-powered debugging.",
  icons: {
    icon: "/favicon.ico",
    shortcut: "/favicon-16x16.png",
    apple: "/apple-touch-icon.png",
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
        className="bg-black font-sans text-white antialiased selection:bg-blue-500/30"
      >
        {children}
      </body>
    </html>
  );
}