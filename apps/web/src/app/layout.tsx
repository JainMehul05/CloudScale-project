import type { Metadata } from "next";
import "./globals.css";


export const metadata: Metadata = {
  title: { default: "CloudScale | From source to service", template: "%s | CloudScale" },
  description:
    "Deploy GitHub repositories as Docker workloads on infrastructure you control. Monitor releases, stream logs, and manage your deployments in CloudScale.",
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
