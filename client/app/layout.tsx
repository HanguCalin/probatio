import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import "./globals.css";

const sans = Atkinson_Hyperlegible_Next({
  variable: "--font-atkinson",
  subsets: ["latin"],
  weight: ["400", "600", "800"],
});

export const metadata: Metadata = {
  title: "Probatio",
  description: "Errare humanum est. A few short tests that look for the imperfections only people make.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FFCC00",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // Some browsers (e.g. Chrome on iOS) inject attributes on <html> before React loads; ignore those, here only.
    <html lang="en" className={`${sans.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-dvh flex flex-col">{children}</body>
    </html>
  );
}
