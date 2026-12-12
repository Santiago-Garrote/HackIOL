"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { API_MODE } from "@/lib/api/client";
import { ProfilePicker } from "@/components/profile/ProfilePicker";

const LINKS = [
  { href: "/", label: "Inicio" },
  { href: "/recomendador", label: "¿Dónde pongo mi plata?" },
  { href: "/stress", label: "¿Y si pasa esto?" },
];

export function AppHeader() {
  const pathname = usePathname();
  return (
    <header className="bg-navy text-white">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
        <Link href="/" className="text-xl font-bold tracking-tight">
          Blindame
        </Link>
        <nav className="flex flex-1 flex-wrap gap-1">
          {LINKS.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-full px-3 py-1.5 text-sm transition-colors ${
                  active ? "bg-white text-navy" : "text-white/80 hover:bg-white/10 hover:text-white"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
        <ProfilePicker />
        {API_MODE === "mock" && (
          <span className="rounded-full bg-warn-soft px-2.5 py-1 text-xs font-semibold text-warn">Datos de prueba</span>
        )}
      </div>
    </header>
  );
}
