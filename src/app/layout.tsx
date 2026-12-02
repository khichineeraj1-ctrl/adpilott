import type { Metadata } from "next";
import { Google_Sans } from "next/font/google";
import "./globals.css";

const appFont = Google_Sans({ variable: "--font-app", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "AdPilot — Google Ads & Meta Ads for agencies",
  description: "Manage and optimise Google Ads and Meta Ads across every client, with senior-level recommendations.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${appFont.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
