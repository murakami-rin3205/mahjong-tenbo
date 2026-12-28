import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "点棒ノート｜麻雀の点数と成績をみんなで共有",
  description: "麻雀の点棒のやり取りと成績を、URL を知っている仲間と同じ画面で確認できるアプリです。",
  robots: { index: false, follow: false },
  // ホーム画面に追加した時に、アプリのように（ブラウザーの枠なしで）開く
  manifest: "/manifest.webmanifest",
  applicationName: "点棒ノート",
  appleWebApp: { capable: true, title: "点棒ノート", statusBarStyle: "black" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#17181A",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
