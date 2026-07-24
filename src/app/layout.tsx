import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { Space_Grotesk, DM_Sans, JetBrains_Mono } from "next/font/google";
import { BRAND } from "../lib/brand";
import "./globals.css";

const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display" });
const body = DM_Sans({ subsets: ["latin"], variable: "--font-body" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: BRAND.name,
  description: `${BRAND.name} — upload meeting transcripts and ask questions. ${BRAND.tagline}`,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const brandVars: CSSProperties = {};
  if (BRAND.accent) Object.assign(brandVars, { "--brand-accent": BRAND.accent });
  if (BRAND.accentDark) Object.assign(brandVars, { "--brand-accent-dark": BRAND.accentDark });

  return (
    <html
      lang="en"
      style={brandVars}
      className={`${display.variable} ${body.variable} ${mono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
