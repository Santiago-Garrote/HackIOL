import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DM_Sans, Geist_Mono } from "next/font/google";
import { SiteChrome } from "@/components/layout/SiteChrome";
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
          <SiteChrome>{children}</SiteChrome>
        </ProfileProvider>
      </body>
    </html>
  );
}
