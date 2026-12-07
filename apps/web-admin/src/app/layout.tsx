import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Panel Pengawasan & Pengurus — Kopdes Merah Putih",
  description: "Portal internal pengelolaan koperasi dan pengawasan anggaran pemerintah.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
