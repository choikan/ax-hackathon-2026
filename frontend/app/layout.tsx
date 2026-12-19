import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { dataMode } from "@/lib/access";
export const dynamic = "force-dynamic";

const pretendard = localFont({
  src: "../public/mobile-privacy/PretendardVariable.woff2",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: "영수증 관리 AI",
  description: "영수증 등록과 ERP 전표 검증",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className={pretendard.className}>
        {dataMode() === "demo" && <aside style={{padding: "10px 16px", textAlign:"center", background:"#fef3c7", color:"#713f12", fontSize:"14px"}}>가상 데이터 공개 체험용 · 실제 이름, 사번, 영수증, 카드 정보를 입력하지 마세요.</aside>}
        {dataMode() === "private" && <aside style={{padding: "8px 16px", textAlign:"center", background:"#e2e8f0", color:"#334155", fontSize:"14px"}}>사내 전용 · 개인정보가 포함된 화면을 외부에 공유하지 마세요.</aside>}
        {children}
      </body>
    </html>
  );
}
