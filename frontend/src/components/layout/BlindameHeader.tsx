"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ProfilePicker } from "@/components/profile/ProfilePicker";
import { Icon } from "./Icon";

const TABS = [
  { href: "/recomendador", label: "Recomendador", match: ["/recomendador"] },
  { href: "/stress", label: "Stress test", match: ["/stress"] },
  { href: "/reglas", label: "Reglas", match: ["/reglas"] },
  { href: "/modulos", label: "Módulos", match: ["/modulos"] },
  { href: "/trazas", label: "Trazas", match: ["/trazas", "/traza"] },
];

/** Rutas que viven dentro de la sección Blindame de la sidebar. */
export const BLINDAME_PREFIXES = TABS.flatMap((t) => t.match);

export const isBlindamePath = (pathname: string) =>
  BLINDAME_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** Encabezado de la sección: título, perfil (#59) y las pestañas de los módulos. */
export function BlindameHeader() {
  const pathname = usePathname();
  return (
    <div className="mb-6 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[30px] font-medium tracking-tight text-navy">Blindame</h1>
          <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-primary to-[#8f6bff] px-2 py-0.5 text-[11px] font-bold text-white">
            <Icon name="sparkles" className="size-3" />
            IA + datos de IOL
          </span>
        </div>
        <ProfilePicker tone="light" />
      </div>
      <p className="text-sm text-muted">
        Contale cuánto tenés, para cuándo lo necesitás y qué te preocupa. Compara con datos reales de IOL y ejecuta solo con tu
        OK.
      </p>
      <nav aria-label="Blindame" className="mt-2 flex gap-7 overflow-x-auto border-b border-line">
        {TABS.map((tab) => {
          const active = tab.match.some((m) => pathname === m || pathname.startsWith(`${m}/`));
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`-mb-px shrink-0 border-b-2 pb-2.5 pt-1 text-sm transition-colors ${
                active ? "border-primary font-medium text-navy" : "border-transparent text-muted hover:text-navy"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
