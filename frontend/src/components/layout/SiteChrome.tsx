"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppHeader } from "@/components/layout/AppHeader";

/** Rutas que se ven dentro de la pantalla de IOL y traen su propio encabezado. */
const BARE_PREFIXES = ["/cuenta"];

export function SiteChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (BARE_PREFIXES.some((p) => pathname.startsWith(p))) return <>{children}</>;
  return (
    <>
      <AppHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <footer className="border-t border-line bg-surface py-4 text-center text-sm text-muted">
        Equipo ChurroDolar · HackaIOL 2026 · Opera sobre el simulador de IOL
      </footer>
    </>
  );
}
