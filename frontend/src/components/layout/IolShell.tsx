"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { API_MODE } from "@/lib/api/client";
import { Icon, type IconName } from "./Icon";

/**
 * Shell de la nueva web de IOL (app.invertironline.com): topbar blanca y sidebar violeta.
 * Blindame entra como un ítem más de la sidebar, marcado "Nuevo", igual que IOL marca lo suyo.
 * Las secciones de IOL que no son parte de la demo se ven pero no navegan.
 */

type Item = { key: string; label: string; icon: IconName; href?: string; isNew?: boolean; match?: string[] };

const MAIN: Item[] = [
  { key: "inicio", label: "Inicio", icon: "home", href: "/", match: ["/"] },
  { key: "invertir", label: "Invertir", icon: "trend" },
  { key: "inversiones", label: "Mis inversiones", icon: "pie" },
  { key: "dinero", label: "Mi dinero", icon: "wallet" },
  { key: "actividad", label: "Actividad", icon: "file", href: "/actividad", match: ["/actividad"] },
  {
    key: "blindame",
    label: "Blindame",
    icon: "shield",
    href: "/recomendador",
    isNew: true,
    match: ["/recomendador", "/stress", "/reglas", "/modulos", "/trazas", "/traza"],
  },
];

const SECONDARY: Item[] = [
  { key: "estrategias", label: "Estrategias de inversión", icon: "coin" },
  { key: "academy", label: "IOL Academy", icon: "cap" },
  { key: "perfil", label: "Mi perfil", icon: "user" },
];

function isActive(item: Item, pathname: string) {
  return (item.match ?? []).some((m) => (m === "/" ? pathname === "/" : pathname === m || pathname.startsWith(`${m}/`)));
}

export function IolShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="flex min-h-full flex-1 flex-col pb-[62px] md:pb-0">
      <TopBar />
      <div className="flex flex-1">
        <nav aria-label="Menú principal" className="sticky top-[58px] hidden h-[calc(100dvh-58px)] w-[96px] shrink-0 flex-col items-center gap-1.5 overflow-y-auto bg-primary py-5 md:flex">
          {MAIN.map((item) => (
            <SideItem key={item.key} item={item} active={isActive(item, pathname)} />
          ))}
          <hr className="my-2 w-[64px] border-white/45" />
          {SECONDARY.map((item) => (
            <SideItem key={item.key} item={item} active={false} />
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <main className="mx-auto w-full max-w-[1000px] flex-1 px-4 pb-14 pt-6 sm:px-6 md:pt-8">{children}</main>
          <Footer />
        </div>
      </div>
      <MobileNav pathname={pathname} />
    </div>
  );
}

function SideItem({ item, active }: { item: Item; active: boolean }) {
  const body = (
    <>
      <span className={`relative grid h-9 w-14 place-items-center rounded-lg transition-colors ${active ? "bg-primary-dark" : item.isNew ? "bg-white/15 ring-1 ring-white/50" : "group-hover:bg-white/10"}`}>
        <Icon name={item.icon} className="size-[22px]" />
        {item.isNew && (
          <span className="absolute -right-4 -top-2 rounded-full bg-mint px-1.5 text-[10px] font-bold leading-4 text-navy">Nuevo</span>
        )}
      </span>
      <span>{item.label}</span>
    </>
  );
  const cls = "group flex w-[90px] flex-col items-center gap-1.5 py-1.5 text-center text-[13px] font-medium leading-tight text-white";
  if (!item.href) {
    return (
      <span className={`${cls} cursor-default`} title="Sección de IOL fuera de esta demo">
        {body}
      </span>
    );
  }
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className={`${cls} focus-visible:outline-2 focus-visible:outline-white`}>
      {body}
    </Link>
  );
}

function TopBar() {
  return (
    <header className="sticky top-0 z-30 flex h-[58px] items-center gap-5 bg-surface px-3.5 shadow-[var(--shadow-card)]">
      <Link href="/" className="flex shrink-0 items-center gap-1.5 text-[15px] text-primary">
        <span className="grid size-[26px] place-items-center rounded-full bg-primary text-[11px] font-bold text-white">iOl</span>
        <span>
          <strong className="font-semibold">invertir</strong>online
        </span>
      </Link>
      <div aria-hidden className="hidden h-8 w-[315px] items-center justify-between rounded-md border border-[#d6d6e2] px-2.5 text-[13px] text-[#8a8aa6] lg:flex">
        Buscar por nombre o por símbolo <Icon name="search" className="size-4 text-primary" />
      </div>
      <div className="ml-auto flex items-center gap-2">
        {API_MODE === "mock" && (
          <span className="rounded-full bg-warn-soft px-2.5 py-1 text-xs font-semibold text-warn">Datos de prueba</span>
        )}
        {(["bell", "headset", "chart", "star", "alarm"] as const).map((name) => (
          <span key={name} aria-hidden className="hidden size-8 place-items-center rounded-md bg-lavender text-primary sm:grid">
            <Icon name={name} className="size-[17px]" />
          </span>
        ))}
        <span className="hidden h-8 items-center gap-2 rounded-md bg-lavender px-2.5 text-[13px] font-medium text-primary sm:flex">
          Activá EE.UU. <Icon name="right" className="size-4" />
        </span>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="bg-navy py-6 text-xs text-white">
      <div className="mx-auto flex w-full max-w-[1000px] flex-wrap items-center gap-x-5 gap-y-2 px-4 sm:px-6">
        <span className="flex items-center gap-1.5 text-sm">
          <span className="grid size-[22px] place-items-center rounded-full bg-primary text-[10px] font-bold">iOl</span>
          <span>
            <strong className="font-semibold">invertir</strong>online
          </span>
        </span>
        <span className="opacity-85">Tarifas</span>
        <span className="opacity-85">Productos</span>
        <span className="opacity-85">Servicios</span>
        <span className="ml-auto opacity-70">Blindame · equipo ChurroDolar · HackaIOL 2026 · opera sobre el simulador de IOL</span>
      </div>
    </footer>
  );
}

/** En el celular la sidebar no entra: los destinos de la demo van en una barra abajo. */
function MobileNav({ pathname }: { pathname: string }) {
  const items = MAIN.filter((i) => i.href);
  return (
    <nav aria-label="Menú principal" className="fixed inset-x-0 bottom-0 z-30 flex justify-around bg-primary py-1.5 md:hidden">
      {items.map((item) => {
        const active = isActive(item, pathname);
        return (
          <Link
            key={item.key}
            href={item.href!}
            aria-current={active ? "page" : undefined}
            className={`flex flex-col items-center gap-0.5 rounded-md px-4 py-1 text-[11px] font-medium text-white ${active ? "bg-primary-dark" : ""}`}
          >
            <Icon name={item.icon} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
