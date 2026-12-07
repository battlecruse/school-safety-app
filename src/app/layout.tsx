import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import { withBase } from "@/lib/base-path";
import "./globals.css";

export const metadata: Metadata = {
  title: "학교 시설 안전점검",
  description: "학교 시설 고장을 신고하고 점검합니다. 데이터는 학교 관리자의 구글 드라이브에만 저장됩니다.",
  applicationName: "학교 시설 안전점검",
  manifest: withBase("/manifest.webmanifest"),
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "안전점검", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: withBase("/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
      { url: withBase("/icons/icon-512.png"), sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: withBase("/icons/apple-touch-icon.png"), sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#3B5BFD",
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const regular = withBase("/fonts/pretendard-400.woff2");
  const semi = withBase("/fonts/pretendard-600.woff2");
  const bold = withBase("/fonts/pretendard-700.woff2");
  const noto = withBase("/fonts/noto-sans-kr-400.woff2");
  const notoBold = withBase("/fonts/noto-sans-kr-700.woff2");
  return (
    <html lang="ko" className="h-full">
      <head>
        <style>{`@font-face{font-family:Pretendard;src:url("${regular}") format("woff2");font-weight:400;font-style:normal;font-display:swap}@font-face{font-family:Pretendard;src:url("${semi}") format("woff2");font-weight:600;font-style:normal;font-display:swap}@font-face{font-family:Pretendard;src:url("${bold}") format("woff2");font-weight:700;font-style:normal;font-display:swap}@font-face{font-family:"Noto Sans KR";src:url("${noto}") format("woff2");font-weight:400;font-style:normal;font-display:swap}@font-face{font-family:"Noto Sans KR";src:url("${notoBold}") format("woff2");font-weight:700;font-style:normal;font-display:swap}`}</style>
      </head>
      <body className="min-h-full bg-background text-foreground antialiased">
        <Script src={withBase("/config.js")} strategy="beforeInteractive" />
        {children}
      </body>
    </html>
  );
}
