"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { BlindameHeader, isBlindamePath } from "@/components/layout/BlindameHeader";
import { IolShell } from "@/components/layout/IolShell";

/** Rutas que calcan otra pantalla de IOL (la web clásica) y traen su propio encabezado. */
const BARE_PREFIXES = ["/cuenta"];

export function SiteChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (BARE_PREFIXES.some((p) => pathname.startsWith(p))) return <>{children}</>;
  return (
    <IolShell>
      {isBlindamePath(pathname) && <BlindameHeader />}
      {children}
    </IolShell>
  );
}
