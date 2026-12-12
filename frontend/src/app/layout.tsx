import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DM_Sans, Geist_Mono } from "next/font/google";
import { AppHeader } from "@/components/layout/AppHeader";
import { ProfileProvider } from "@/components/profile/ProfileProvider";
import "./globals.css";

const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Blindame",
  description: "De un titular a tu cobertura, en segundos. Hecho sobre el MCP de IOL.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="es-AR" className={`${dmSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <ProfileProvider>
          <AppHeader />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
          <footer className="border-t border-line bg-surface py-4 text-center text-sm text-muted">
            Equipo ChurroDolar · HackaIOL 2026 · Opera sobre el simulador de IOL
          </footer>
        </ProfileProvider>
      </body>
    </html>
  );
}
