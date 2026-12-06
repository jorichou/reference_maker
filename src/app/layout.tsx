import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Reference Maker — 参考文献を、整える。",
  description:
    "書籍・論文・Webサイトから参考文献を作成。ハーバード、バンクーバー、SIST 02、APA、IEEE、MLA、Chicago、カスタム書式とBibTeXに対応。",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
