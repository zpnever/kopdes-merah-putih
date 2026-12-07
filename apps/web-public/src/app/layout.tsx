import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Transparansi Harga — Kopdes Merah Putih",
  description: "Portal publik transparansi harga komoditas Koperasi Desa Merah Putih.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
