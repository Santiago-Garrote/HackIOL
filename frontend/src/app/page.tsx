"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/lib/api/client";
import type { Option, Profile, RecommendResponse, StressResponse } from "@/lib/contracts";
import { checkPolicy } from "@/lib/policy";
import { formatARS, formatChange, formatMoney, formatRate, formatUSD } from "@/lib/format";
import { useLoad, type Load } from "@/lib/useLoad";
import { loadHoldingsArs } from "@/lib/holdings";
import { useProfile } from "@/components/profile/ProfileProvider";
import { Disclaimer } from "@/components/Disclaimer";
import { Icon } from "@/components/layout/Icon";
import { ErrorNote, Spinner } from "@/components/ui";

/**
 * Inicio de la nueva web de IOL, con Blindame metido donde suma: la pregunta
 * "¿Qué hago con mi plata?", una recomendación más y el blindaje de la cartera.
 * Lo que es de IOL replica app.invertironline.com/arg/home; lo nuevo va marcado "Nuevo".
 */

const SHIELD_HEADLINE = "Se repite un resultado electoral como el de las PASO 2019";
const EXAMPLES = ["Tengo $500.000 que no uso hasta marzo", "Quiero pasar pesos a dólares"];

export default function Home() {
  const { profile } = useProfile();
  const balance = useLoad(() => api.getBalance(), []);
  const holdings = useLoad(() => loadHoldingsArs(), []);
  const ars = balance.status === "ok" ? balance.data.ars : null;
  const reco = useLoad<RecommendResponse | null>(
    () => (ars && ars > 0 ? api.recommend({ text: `Tengo ${formatARS(ars)} para 30 días`, profile }) : Promise.resolve(null)),
    [ars, profile],
  );
  const stress = useLoad(() => api.stress({ headline: SHIELD_HEADLINE, profile }), [profile]);

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[30px] font-medium tracking-tight text-navy">Inicio</h1>
        <div className="flex gap-2" title="En IOL">
          <FakeButton>Ingresar dinero</FakeButton>
          <FakeButton>Retirar dinero</FakeButton>
        </div>
      </div>

      <section aria-labelledby="estado" className="flex flex-col gap-2.5">
        <h2 id="estado" className="text-base font-medium">
          Estado de cuenta
        </h2>
        <div className="grid gap-3.5 lg:grid-cols-[1.6fr_1fr]">
          <div className="grid gap-5 rounded-[var(--radius-card)] bg-surface p-4 shadow-[var(--shadow-card)] sm:grid-cols-2">
            <div>
              <p className="border-b border-line pb-2.5 text-sm font-medium">Total en Argentina</p>
              <p className="tabular mt-3 text-[28px] font-medium">
                {balance.status === "ok" ? formatARS(balance.data.ars + (holdings.status === "ok" ? holdings.data : 0)) : "—"}
              </p>
              {balance.status === "ok" && (
                <p className="mt-1 text-xs text-muted">
                  {holdings.status === "ok"
                    ? `Efectivo ${formatARS(balance.data.ars)} + títulos ${formatARS(holdings.data)}`
                    : holdings.status === "loading"
                      ? "Valuando tus títulos…"
                      : "Solo efectivo: no pudimos valuar tus títulos."}
                </p>
              )}
              {balance.status === "loading" && <Spinner label="Consultando tu saldo…" />}
              {balance.status === "error" && <ErrorNote error={balance.error} />}
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-xs">Disponible para invertir:</p>
              <Row label="Pesos" value={balance.status === "ok" ? formatARS(balance.data.ars) : "—"} />
              <Row label="Dólares" value={balance.status === "ok" ? formatUSD(balance.data.usd) : "—"} />
            </div>
          </div>
          <div className="rounded-[var(--radius-card)] bg-surface p-4 shadow-[var(--shadow-card)]">
            <p className="text-xs text-muted">Activa ahora tu cuenta de</p>
            <p className="text-[22px] font-medium">Estados Unidos</p>
            <p className="text-xs text-primary">Sin costos de mantenimiento</p>
          </div>
        </div>
      </section>

      <AskCard />

      <section aria-labelledby="recos" className="flex flex-col gap-2.5">
        <h2 id="recos" className="text-base font-medium">
          Recomendaciones
        </h2>
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <IolReco title="El Merval en un solo activo" text="El primer ETF argentino ya está disponible en IOL." action="Operar" />
          <IolReco title="Dólar MEP" text="Comprá dólares con tus pesos, sin límite mensual." action="Operar" />
          <IolReco title="Portafolio Sugerido" text="Descubrí la recomendación para vos este mes." action="Revisar" />
          <IdleMoneyCard reco={reco} ars={ars} profile={profile} />
        </div>
      </section>

      <section aria-labelledby="blindaje" className="flex flex-col gap-2.5">
        <h2 id="blindaje" className="text-base font-medium">
          Resumen de Mis inversiones
        </h2>
        <ShieldCard stress={stress} />
        <Link href="/cuenta" className="self-start text-sm font-medium text-primary hover:underline">
          Ver cómo queda en la web clásica de IOL ›
        </Link>
      </section>
    </div>
  );
}

function FakeButton({ children }: { children: ReactNode }) {
  return (
    <span className="cursor-default rounded-md border border-primary bg-surface px-4 py-2 text-sm font-medium text-primary">{children}</span>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex justify-between rounded-lg bg-row px-2.5 py-1.5 text-sm">
      <span className="text-muted">{label}</span>
      <span className="tabular">{value}</span>
    </p>
  );
}

/** Marca de "esto lo agrega Blindame": borde punteado y la etiqueta Nuevo, como en los mocks. */
function NewBlock({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`relative rounded-[10px] outline-2 outline-offset-4 outline-primary outline-dashed ${className}`}>
      <span className="absolute -top-3.5 right-2.5 z-10 rounded-full bg-primary px-2 text-[11px] font-semibold leading-5 text-white">Nuevo</span>
      {children}
    </div>
  );
}

function AskCard() {
  const router = useRouter();
  const [text, setText] = useState("");
  const go = (q: string) => router.push(`/recomendador?q=${encodeURIComponent(q)}`);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (text.trim()) go(text.trim());
  }
  return (
    <NewBlock>
      <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[#d6c3ff] bg-gradient-to-r from-primary-soft to-[#ece6ff] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[17px] font-semibold">
            <Icon name="shield" className="size-5 text-primary" />
            ¿Qué hago con mi plata?
          </h2>
          <Disclaimer />
        </div>
        <p className="text-sm text-muted">
          Decinos cuánto tenés y para cuándo. Comparamos caución, LECAP y dólar MEP con los precios de IOL de hoy, netos de
          comisiones.
        </p>
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="home-ask" className="sr-only">
            Tu pregunta
          </label>
          <input
            id="home-ask"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ej.: tengo $1.000.000 para 30 días"
            className="h-[52px] w-full min-w-0 rounded-md border sm:flex-1 border-[#d6d6e2] bg-surface px-4 text-[17px] placeholder:text-muted/70 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary-soft"
          />
          <button
            type="submit"
            disabled={!text.trim()}
            className="h-[52px] rounded-md bg-primary px-6 font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:bg-[#d9dde0]"
          >
            Comparar opciones
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted">Probá:</span>
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" onClick={() => go(ex)} className="rounded-full border border-line bg-surface px-2.5 py-1 hover:border-primary">
              {ex}
            </button>
          ))}
          <Link href="/stress" className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 hover:border-primary">
            <Icon name="flame" className="size-3.5 text-loss" />
            ¿Y si el dólar salta 30%?
          </Link>
        </div>
      </div>
    </NewBlock>
  );
}

function IolReco({ title, text, action }: { title: string; text: string; action: string }) {
  return (
    <div className="flex min-h-[112px] flex-col justify-between rounded-[var(--radius-card)] bg-surface p-4 shadow-[var(--shadow-card)]">
      <div>
        <h3 className="text-[13px] font-semibold">{title}</h3>
        <p className="mt-1 text-xs text-muted">{text}</p>
      </div>
      <span className="mt-2 cursor-default text-sm font-medium text-primary" title="En IOL">
        {action} ›
      </span>
    </div>
  );
}

function bestAllowed(options: Option[], profile: Profile): Option | undefined {
  return options.find((o) => o.netResult.currency === "ARS" && checkPolicy(profile, o).allowed);
}

function IdleMoneyCard({ reco, ars, profile }: { reco: Load<RecommendResponse | null>; ars: number | null; profile: Profile }) {
  const best = reco.status === "ok" && reco.data ? bestAllowed(reco.data.options, profile) : undefined;
  return (
    <NewBlock>
      <div className="flex min-h-[112px] flex-col justify-between gap-2 rounded-[var(--radius-card)] bg-surface p-4 shadow-[var(--shadow-card)]">
        <div className="text-xs text-muted">
          <h3 className="mb-1 text-[13px] font-semibold text-navy">Tu plata parada</h3>
          {reco.status === "loading" && <Spinner label="Buscando dónde rinde más…" />}
          {reco.status === "error" && <p>No pudimos calcularlo ahora.</p>}
          {reco.status === "ok" && !best && <p>No tenés pesos sin invertir.</p>}
          {best && ars && (
            <p>
              Tus {formatARS(ars)} podrían ganar{" "}
              <strong className="tabular text-gain">+{formatMoney(best.netResult)}</strong> en 30 días con {best.title}
              {best.tna ? ` (TNA ${formatRate(best.tna)})` : ""}.
            </p>
          )}
        </div>
        <Link href="/recomendador" className="text-sm font-medium text-primary hover:underline">
          Ponerla a rendir ›
        </Link>
      </div>
    </NewBlock>
  );
}

function ShieldCard({ stress }: { stress: Load<StressResponse> }) {
  return (
    <NewBlock>
      <div className="grid gap-5 rounded-[var(--radius-card)] bg-surface p-5 shadow-[var(--shadow-card)] md:grid-cols-[1fr_1.4fr]">
        <div className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 font-semibold">
            <Icon name="flame" className="size-5 text-loss" />
            Blindaje de tu cartera
          </h3>
          {stress.status === "loading" && <Spinner label="Probando tu cartera…" />}
          {stress.status === "error" && <ErrorNote error={stress.error} />}
          {stress.status === "ok" && (
            <>
              <p className="text-sm text-muted">
                Si se repite {stress.data.analog ? <strong className="text-navy">{stress.data.analog.name}</strong> : "una crisis"}, tu cartera:
              </p>
              <p className={`tabular text-[28px] font-medium ${stress.data.total.amount.amount < 0 ? "text-loss" : "text-gain"}`}>
                {formatChange(stress.data.total.pct)} · {formatMoney(stress.data.total.amount)}
              </p>
              <p className="text-xs text-muted">Es un escenario con precios de lo que ya pasó, no una predicción.</p>
            </>
          )}
          <Link href="/stress" className="mt-1 self-start rounded-md border border-primary px-4 py-2 text-sm font-medium text-primary hover:bg-primary-soft">
            Probar otro titular
          </Link>
        </div>
        {stress.status === "ok" && (
          <ul className="flex flex-col divide-y divide-line text-sm" aria-label="Lo que más perdería">
            {[...stress.data.impacts]
              .sort((a, b) => a.impact.amount - b.impact.amount)
              .slice(0, 5)
              .map((p) => (
                <li key={p.label} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <strong className="font-semibold">{p.symbol ?? p.label}</strong>
                    <span className="ml-2 text-xs text-muted">{p.assetClass}</span>
                  </span>
                  <span className={`tabular font-semibold ${p.shockPct < 0 ? "text-loss" : "text-gain"}`}>{formatChange(p.shockPct)}</span>
                </li>
              ))}
          </ul>
        )}
      </div>
    </NewBlock>
  );
}
