import type { Metadata } from "next";
import { Barlow_Condensed, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-barlow-condensed",
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plus-jakarta-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Kopdes Merah Putih — Transparansi Harga Pangan Nusantara",
  description:
    "Portal publik transparansi harga komoditas Koperasi Desa/Kelurahan Merah Putih dibanding harga pasar PIHPS dan harga acuan resmi pemerintah (HET).",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" className={`${barlowCondensed.variable} ${plusJakartaSans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
