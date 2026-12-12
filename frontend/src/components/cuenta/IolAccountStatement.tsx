"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api/client";
import { loadHoldingsArs } from "@/lib/holdings";
import { describeError } from "@/lib/api/errors";
import type { Balance, Option, Profile, RecommendResponse, StressResponse } from "@/lib/contracts";
import { PROFILES } from "@/lib/contracts";
import { checkPolicy } from "@/lib/policy";
import { formatARS, formatChange, formatDate, formatMoney, formatQuote, formatRate, formatUSD } from "@/lib/format";
import { useProfile } from "@/components/profile/ProfileProvider";

/**
 * Estado de Cuenta de IOL (versión clásica) con Blindame integrado, para la demo de HackaIOL.
 * Calca la estructura y la paleta de la pantalla; las funciones nuevas van en "Te recomendamos".
 * No tiene login ni pide datos: los saldos son los de la cuenta del simulador.
 */

const P = {
  purple: "#6439ff",
  purpleDark: "#3e14d7",
  ink: "#06083f",
  muted: "#5b5c8c",
  lavender: "#eceefb",
  lavenderSoft: "#f4f4ff",
  line: "#dde1e6",
  gain: "#0e8a5f",
  loss: "#d6293e",
};

/** Importe con centavos y sin símbolo, como lo muestra IOL: "10.000.000,00". */
const num2 = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const DEFAULT_HEADLINE = "Se repite un resultado electoral como el de las PASO 2019";

type Load<T> = { status: "loading" } | { status: "ok"; data: T } | { status: "error"; error: unknown };

/** Carga asíncrona; mientras el resultado no corresponda a los deps actuales, está "loading". */
function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): Load<T> {
  const key = JSON.stringify(deps);
  const [state, setState] = useState<{ key: string; result: Load<T> } | null>(null);
  useEffect(() => {
    let alive = true;
    fn().then(
      (data) => alive && setState({ key, result: { status: "ok", data } }),
      (error) => alive && setState({ key, result: { status: "error", error } }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state && state.key === key ? state.result : { status: "loading" };
}

export function IolAccountStatement() {
  const { profile } = useProfile();
  const balance = useLoad(() => api.getBalance(), []);
  const holdings = useLoad(() => loadHoldingsArs(), []);
  const ars = balance.status === "ok" ? balance.data.ars : null;
  const reco = useLoad<RecommendResponse | null>(
    () => (ars && ars > 0 ? api.recommend({ text: `Tengo ${formatARS(ars)} para 30 días`, profile }) : Promise.resolve(null)),
    [ars, profile],
  );
  const stress = useLoad(() => api.stress({ headline: DEFAULT_HEADLINE, profile }), [profile]);
  const mep = reco.status === "ok" && reco.data ? reco.data.mep : null;

  return (
    <>
      <IolHeader />
      <main className="mx-auto w-full max-w-[1140px] flex-1 px-4 pb-16 sm:px-6">
        <p className="mt-4 rounded-sm border border-[#b6e0ea] bg-[#d9f0f6] px-4 py-2 text-xs text-[#0c5460]">
          <strong>Transferencias:</strong> recuerde que solo se permiten transferencias desde cuentas propias de los
          titulares.
        </p>

        <div className="mt-6 flex flex-wrap items-end justify-between gap-2">
          <h1 className="text-[28px] font-semibold" style={{ color: P.purple }}>
            Estado de cuenta
          </h1>
          <p className="text-xs" style={{ color: P.muted }}>
            Saldo al {balance.status === "ok" ? formatDate(balance.data.asOf) : "…"}
          </p>
        </div>

        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <ArgentinaAccount balance={balance} holdings={holdings} mep={mep} />
          <UsAccount />
        </div>

        <section className="mt-8">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold">Te recomendamos</h2>
            <ProfileSwitch />
          </div>
          <div className="mt-3 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <MepSimpleCard mep={mep} />
            <ShieldCard stress={stress} />
            <IdleMoneyCard reco={reco} ars={ars} />
            <BlindamePromo />
          </div>
        </section>

        <Collapsible title="Detalle de saldos">
          {balance.status === "ok" ? <BalanceDetail balance={balance.data} /> : <Loading text="Consultando saldos…" />}
        </Collapsible>
        <Collapsible title="Estadisticas">
          <p className="text-sm" style={{ color: P.muted }}>
            Cada sugerencia de esta pantalla deja una traza: qué datos de IOL se consultaron, qué alternativas se
            descartaron y por qué.
          </p>
          <div className="mt-2 flex flex-wrap gap-4 text-sm font-semibold">
            {reco.status === "ok" && reco.data && (
              <Link href={`/traza/${reco.data.traceId}`} style={{ color: P.purple }} className="hover:underline">
                Cómo calculamos &ldquo;Tu plata parada&rdquo; ›
              </Link>
            )}
            {stress.status === "ok" && (
              <Link href={`/traza/${stress.data.traceId}`} style={{ color: P.purple }} className="hover:underline">
                Cómo calculamos el blindaje ›
              </Link>
            )}
          </div>
        </Collapsible>
      </main>
      <footer className="py-3 text-center text-[11px] text-white" style={{ background: P.ink }}>
        Demo de HackaIOL · equipo ChurroDolar · datos del simulador de IOL
      </footer>
    </>
  );
}

/* ---------- Encabezado ---------- */

const NAV = [
  { label: "Mi Cuenta", caret: true },
  { label: "Portafolio" },
  { label: "Operar", caret: true },
  { label: "Cotizaciones" },
  { label: "Herramientas", caret: true },
  { label: "Estrategias de Inversión" },
  { label: "IOL Academy" },
];

function IolHeader() {
  return (
    <header>
      <div className="border-b" style={{ borderColor: P.line }}>
        <div className="mx-auto flex max-w-[1140px] items-center gap-4 px-4 py-2.5 sm:px-6">
          <Link href="/cuenta" className="flex shrink-0 items-center gap-1.5" aria-label="invertironline">
            <span
              className="grid size-8 place-items-center rounded-full text-[11px] font-bold text-white"
              style={{ background: P.purple }}
              aria-hidden
            >
              IOL
            </span>
            <span className="text-lg font-semibold tracking-tight" style={{ color: P.ink }}>
              invertir<span style={{ color: P.purple }}>online</span>
            </span>
          </Link>
          <div className="mx-auto hidden w-full max-w-sm items-center rounded border px-3 py-1.5 text-xs md:flex" style={{ borderColor: P.line, color: P.muted }}>
            Buscar Cotizaciones, Títulos o Empresas
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
          <span
            className="shrink-0 rounded px-2.5 py-1 text-[11px] font-bold text-white"
            style={{ background: P.purple }}
            title="Esta pantalla es una demo hecha para HackaIOL"
          >
            DEMO HACKAIOL
          </span>
          </div>
        </div>
      </div>
      <nav aria-label="Menú de IOL" style={{ background: P.purple }}>
        <ul className="mx-auto flex max-w-[1140px] gap-1 overflow-x-auto px-4 text-sm text-white sm:px-6">
          {NAV.map((n) => (
            <li key={n.label} className="shrink-0 whitespace-nowrap px-3 py-2.5 text-white/90">
              {n.label}
              {n.caret && <span aria-hidden> ▾</span>}
            </li>
          ))}
          <li className="shrink-0">
            <Link href="/" className="flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 font-semibold text-white hover:bg-white/10">
              Blindame
              <span className="rounded-full bg-white px-1.5 text-[10px] font-bold" style={{ color: P.purple }}>
                NUEVO
              </span>
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}

/* ---------- Cuentas ---------- */

type Valuation = "tradicional" | "mep";

function ArgentinaAccount({ balance, holdings, mep }: { balance: Load<Balance>; holdings: Load<number>; mep: number | null }) {
  const [valuation, setValuation] = useState<Valuation>("tradicional");
  const b = balance.status === "ok" ? balance.data : null;
  // Títulos valuados con el precio de IOL; si la cartera no carga, el total es solo efectivo y se aclara.
  const titles = holdings.status === "ok" ? holdings.data : 0;
  return (
    <div className="flex flex-col gap-4 rounded p-5" style={{ background: P.lavender }}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Flag colors={["#74acdf", "#fff", "#74acdf"]} /> Cuenta de inversión de Argentina
        </h2>
        <label className="text-xs">
          <span className="sr-only">Valuación</span>
          <select
            value={valuation}
            onChange={(e) => setValuation(e.target.value as Valuation)}
            className="rounded border bg-white px-2 py-1"
            style={{ borderColor: P.line }}
          >
            <option value="tradicional">Tradicional</option>
            <option value="mep" disabled={!mep}>
              Dólar MEP
            </option>
          </select>
        </label>
      </div>
      {balance.status === "loading" && <Loading text="Consultando saldo…" />}
      {balance.status === "error" && <ErrorText error={balance.error} />}
      {b && (
        <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
          <dt className="row-span-2 self-start font-semibold">Saldo total valorizado</dt>
          {valuation === "mep" && mep ? (
            <>
              <dd className="tabular text-right font-semibold">{formatUSD(b.usd + (b.ars + titles) / mep)}</dd>
              <dd className="tabular text-right text-xs" style={{ color: P.muted }}>
                a dólar MEP {formatQuote(mep)}
              </dd>
            </>
          ) : (
            <>
              <dd className="tabular text-right font-semibold">AR$ {num2(b.ars + titles)}</dd>
              <dd className="tabular text-right font-semibold">US$ {num2(b.usd)}</dd>
            </>
          )}
          <dt className="mt-2 text-xs" style={{ color: P.muted }}>Efectivo en pesos</dt>
          <dd className="tabular mt-2 text-right text-xs" style={{ color: P.muted }}>AR$ {num2(b.ars)}</dd>
          <dt className="text-xs" style={{ color: P.muted }}>Títulos (valuados por IOL)</dt>
          <dd className="tabular text-right text-xs" style={{ color: P.muted }}>
            {holdings.status === "ok" ? `AR$ ${num2(holdings.data)}` : holdings.status === "loading" ? "…" : "sin datos"}
          </dd>
        </dl>
      )}
      <div className="mt-auto grid grid-cols-2 gap-3 text-sm">
        <Link href="/stress" className="rounded border bg-white py-2 text-center font-medium" style={{ borderColor: P.purple, color: P.purple }}>
          Mi Portafolio
        </Link>
        <Link href="/recomendador" className="rounded py-2 text-center font-medium text-white" style={{ background: P.purple }}>
          Invertir mis pesos
        </Link>
      </div>
    </div>
  );
}

function UsAccount() {
  return (
    <div className="flex flex-col items-center gap-3 rounded p-5" style={{ background: P.lavender }}>
      <h2 className="flex items-center gap-2 self-start font-semibold">
        <UsFlag /> Cuenta de inversión de Estados Unidos
      </h2>
      <p className="mt-2 text-sm font-semibold">¡Activala gratis! Sin costo de mantenimiento.</p>
      <span className="w-full max-w-xs rounded py-2 text-center text-sm font-medium text-white opacity-60" style={{ background: P.purple }}>
        Activar ahora
      </span>
    </div>
  );
}

function Flag({ colors }: { colors: [string, string, string] }) {
  return (
    <span className="inline-flex h-4 w-6 flex-col overflow-hidden rounded-sm border" style={{ borderColor: P.line }} aria-hidden>
      {colors.map((c, i) => (
        <span key={i} className="flex-1" style={{ background: c }} />
      ))}
    </span>
  );
}

function UsFlag() {
  return (
    <span
      className="relative inline-block h-4 w-6 overflow-hidden rounded-sm border"
      style={{ borderColor: P.line, background: "repeating-linear-gradient(#b22234 0 2px, #fff 2px 4px)" }}
      aria-hidden
    >
      <span className="absolute left-0 top-0 h-2 w-2.5" style={{ background: "#3c3b6e" }} />
    </span>
  );
}

/* ---------- Te recomendamos ---------- */

function RecoCard({ icon, title, badge, children, actions }: { icon: string; title: string; badge?: string; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded p-4" style={{ background: P.lavender }}>
      <div className="flex items-center gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white text-base" aria-hidden>
          {icon}
        </span>
        <h3 className="font-semibold leading-tight">{title}</h3>
        {badge && (
          <span className="ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: P.gain }}>
            {badge}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 text-xs" style={{ color: P.ink }}>
        {children}
      </div>
      <div className="mt-2 flex justify-end gap-2 text-xs">{actions}</div>
    </div>
  );
}

function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="rounded px-4 py-1.5 font-medium text-white" style={{ background: P.purple }}>
      {children}
    </Link>
  );
}

function OutlineLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="rounded border bg-white px-4 py-1.5 font-medium" style={{ borderColor: P.purple, color: P.purple }}>
      {children}
    </Link>
  );
}

function MepSimpleCard({ mep }: { mep: number | null }) {
  return (
    <RecoCard
      icon="💵"
      title="Dólar MEP Simple"
      actions={
        <>
          <OutlineLink href="/recomendador">Vender</OutlineLink>
          <PrimaryLink href="/recomendador">Comprar</PrimaryLink>
        </>
      }
    >
      <p>Antes de comprar, te mostramos a partir de qué dólar conviene más que dejar los pesos en caución o LECAP.</p>
      <p className="mt-auto pt-2">
        Ult. precio: <strong>{mep ? `AR$ ${num2(mep)}` : "—"}</strong>
      </p>
    </RecoCard>
  );
}

function ShieldCard({ stress }: { stress: Load<StressResponse> }) {
  return (
    <RecoCard icon="🛡️" title="Blindaje de tu cartera" badge="NUEVO" actions={<PrimaryLink href="/stress">Probar otro titular</PrimaryLink>}>
      {stress.status === "loading" && <Loading text="Probando tu cartera…" />}
      {stress.status === "error" && <ErrorText error={stress.error} />}
      {stress.status === "ok" && <ShieldSummary data={stress.data} />}
    </RecoCard>
  );
}

function ShieldSummary({ data }: { data: StressResponse }) {
  const worst = [...data.impacts].sort((a, b) => a.impact.amount - b.impact.amount).slice(0, 2);
  const tone = data.total.amount.amount < 0 ? P.loss : P.gain;
  return (
    <>
      <p>Si mañana se repite {data.analog ? <strong>{data.analog.name}</strong> : "una crisis"}, tu cartera:</p>
      <p className="tabular text-lg font-bold" style={{ color: tone }}>
        {formatMoney(data.total.amount)} <span className="text-sm">({formatChange(data.total.pct)})</span>
      </p>
      {worst.map((p) => (
        <p key={p.label} className="flex justify-between">
          <span>{p.symbol ?? p.label}</span>
          <span className="tabular font-semibold" style={{ color: P.loss }}>
            {formatChange(p.shockPct)}
          </span>
        </p>
      ))}
    </>
  );
}

function bestAllowed(options: Option[], profile: Profile): Option | undefined {
  return options.find((o) => o.netResult.currency === "ARS" && checkPolicy(profile, o).allowed);
}

function IdleMoneyCard({ reco, ars }: { reco: Load<RecommendResponse | null>; ars: number | null }) {
  const { profile } = useProfile();
  const best = reco.status === "ok" && reco.data ? bestAllowed(reco.data.options, profile) : undefined;
  return (
    <RecoCard icon="💤" title="Tu plata parada" badge="NUEVO" actions={<PrimaryLink href="/recomendador">Ponerla a rendir</PrimaryLink>}>
      {reco.status === "loading" && <Loading text="Buscando dónde rinde más…" />}
      {reco.status === "error" && <ErrorText error={reco.error} />}
      {reco.status === "ok" && !best && <p>No tenés pesos sin invertir.</p>}
      {best && ars && (
        <>
          <p>Tenés AR$ {num2(ars)} sin invertir. En 30 días podrían ganar</p>
          <p className="tabular text-lg font-bold" style={{ color: P.gain }}>
            +{formatMoney(best.netResult)}
          </p>
          <p>
            con {best.title}
            {best.tna ? ` (TNA ${formatRate(best.tna)})` : ""}, neto de comisiones.
          </p>
        </>
      )}
    </RecoCard>
  );
}

function BlindamePromo() {
  return (
    <div className="flex flex-col gap-2 rounded border-2 p-4" style={{ borderColor: P.purple, background: P.lavenderSoft }}>
      <span className="self-end rounded-full px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: P.gain }}>
        ¡Acceso exclusivo!
      </span>
      <p className="text-xs font-semibold" style={{ color: P.muted }}>
        DESCUBRÍ
      </p>
      <p className="text-lg font-bold leading-tight" style={{ color: P.purpleDark }}>
        Blindame: de un titular a tu cobertura
      </p>
      <p className="text-xs">
        Escribí una noticia y te mostramos qué le pasó a tu cartera en la crisis más parecida, y cómo cubrirte. Nada se
        ejecuta sin tu confirmación.
      </p>
      <Link href="/stress" className="mt-auto self-start rounded px-4 py-1.5 text-xs font-medium text-white" style={{ background: P.purple }}>
        Conocer ahora ›
      </Link>
    </div>
  );
}

function ProfileSwitch() {
  const { profile, setProfile } = useProfile();
  return (
    <div role="radiogroup" aria-label="Tu perfil de inversor" className="flex overflow-hidden rounded-full border text-xs" style={{ borderColor: P.purple }}>
      {PROFILES.map((p) => (
        <button
          key={p}
          role="radio"
          aria-checked={profile === p}
          onClick={() => setProfile(p)}
          className="px-3 py-1 capitalize"
          style={profile === p ? { background: P.purple, color: "#fff" } : { color: P.purple }}
        >
          {p}
        </button>
      ))}
    </div>
  );
}

/* ---------- Detalle ---------- */

function BalanceDetail({ balance }: { balance: Balance }) {
  const rows = [
    { m: "Pesos", f: (n: number) => `AR$ ${num2(n)}`, v: balance.ars },
    { m: "Dólares", f: (n: number) => `US$ ${num2(n)}`, v: balance.usd },
  ];
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs" style={{ color: P.muted }}>
          <th className="py-2 font-medium">Moneda</th>
          <th className="py-2 text-right font-medium">Disponible para operar</th>
        </tr>
      </thead>
      <tbody className="tabular">
        {rows.map((r) => (
          <tr key={r.m} className="border-t" style={{ borderColor: P.line }}>
            <td className="py-2">{r.m}</td>
            <td className="py-2 text-right font-semibold">{r.f(r.v)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group mt-6">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-lg font-semibold">
        {title}
        <span className="text-sm transition-transform group-open:rotate-180" style={{ color: P.purple }} aria-hidden>
          ▼
        </span>
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

function Loading({ text }: { text: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-xs" style={{ color: P.muted }}>
      <span className="size-3.5 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: P.purple, borderTopColor: "transparent" }} aria-hidden />
      {text}
    </span>
  );
}

function ErrorText({ error }: { error: unknown }) {
  const { kind, message } = describeError(error);
  if (kind === "unavailable") return <p className="text-xs" style={{ color: P.muted }}>No disponible todavía.</p>;
  return <p className="text-xs" style={{ color: kind === "input" ? P.muted : P.loss }}>{kind === "input" ? message : `No pudimos cargar esto: ${message}`}</p>;
}
