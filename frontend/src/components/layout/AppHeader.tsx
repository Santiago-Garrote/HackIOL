"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { API_MODE } from "@/lib/api/client";
import { ProfilePicker } from "@/components/profile/ProfilePicker";

const LINKS = [
  { href: "/", label: "Inicio" },
  { href: "/recomendador", label: "¿Dónde pongo mi plata?" },
  { href: "/stress", label: "¿Y si pasa esto?" },
  { href: "/reglas", label: "Reglas" },
  { href: "/modulos", label: "Módulos" },
  { href: "/cuenta", label: "Así se ve en IOL" },
];

/**
 * En el celular: marca y perfil arriba, navegación abajo con scroll horizontal.
 * Desde `md`: todo en una fila.
 */
export function AppHeader() {
  const pathname = usePathname();
  return (
    <header className="bg-navy text-white">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6 md:flex-nowrap">
        <Link href="/" className="shrink-0 text-xl font-bold tracking-tight">
          Blindame
        </Link>
        {API_MODE === "mock" && (
          <span className="shrink-0 rounded-full bg-warn-soft px-2.5 py-1 text-xs font-semibold text-warn md:order-last">
            Datos de prueba
          </span>
        )}
        <div className="ml-auto md:order-3 md:ml-0">
          <ProfilePicker />
        </div>
        <nav
          aria-label="Secciones"
          className="order-last -mx-4 flex w-[calc(100%+2rem)] gap-1 overflow-x-auto px-4 md:order-2 md:mx-0 md:w-auto md:flex-1 md:px-0"
        >
          {LINKS.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition-colors ${
                  active ? "bg-white text-navy" : "text-white/80 hover:bg-white/10 hover:text-white"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
