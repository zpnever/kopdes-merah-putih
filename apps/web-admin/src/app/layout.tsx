import type { Metadata } from "next";
import { Barlow_Condensed, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { AuthProvider } from "../lib/auth-context.tsx";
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
  title: "Panel Pengawasan & Pengurus — Kopdes Merah Putih",
  description:
    "Portal internal terautentikasi untuk pengelolaan Koperasi Desa Merah Putih dan pengawasan anggaran pemerintah.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" className={`${barlowCondensed.variable} ${plusJakartaSans.variable}`}>
      <body className="selection:bg-brand selection:text-white">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
