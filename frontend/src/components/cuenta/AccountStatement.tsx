"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api/client";
import type { Balance, Option, RecommendResponse, StressResponse } from "@/lib/contracts";
import { checkPolicy } from "@/lib/policy";
import { formatARS, formatChange, formatDate, formatMoney, formatQuote, formatUSD } from "@/lib/format";
import { useProfile } from "@/components/profile/ProfileProvider";
import { Badge, Card, Delta, ErrorNote, Spinner } from "@/components/ui";

/** Titular que usamos para el chequeo rápido de la cartera. */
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

/**
 * Concepto: el estado de cuenta de IOL con las funciones de Blindame integradas.
 * Sigue la estructura de la pantalla (saldo, recomendaciones, detalle de saldos),
 * con la identidad de Blindame. No es un sitio de IOL.
 */
export function AccountStatement() {
  const { profile } = useProfile();
  const balance = useLoad(() => api.getBalance(), []);
  const ars = balance.status === "ok" ? balance.data.ars : null;

  const reco = useLoad<RecommendResponse | null>(
    () => (ars && ars > 0 ? api.recommend({ text: `Tengo ${formatARS(ars)} para 30 días`, profile }) : Promise.resolve(null)),
    [ars, profile],
  );
  const stress = useLoad(() => api.stress({ headline: DEFAULT_HEADLINE, profile }), [profile]);

  const mep = reco.status === "ok" && reco.data ? reco.data.mep : null;

  return (
    <div className="flex flex-col gap-6">
      <p role="note" className="rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn">
        <strong>Concepto de HackaIOL:</strong> así se vería Blindame integrado en el estado de cuenta. No es un sitio oficial
        de IOL. Los saldos son los de la cuenta de prueba.
      </p>

      <header className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-3xl font-bold tracking-tight text-navy">Estado de cuenta</h1>
        <p className="text-sm text-muted">
          {balance.status === "ok" ? `Saldo al ${formatDate(balance.data.asOf)}` : "Consultando saldo…"} · Cuenta del
          simulador
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <BalanceCard balance={balance} mep={mep} />
        <ShieldCard stress={stress} />
      </div>

      <section aria-labelledby="recomendamos" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="recomendamos" className="text-xl font-bold text-navy">
            Te recomendamos
          </h2>
          <Badge tone="info">Según tu perfil {profile}</Badge>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <IdleMoneyCard reco={reco} ars={ars} />
          <MepCard mep={mep} />
          <AutoInvestCard />
        </div>
      </section>

      <Collapsible title="Detalle de saldos">
        {balance.status === "ok" ? <BalanceDetail balance={balance.data} /> : <Spinner label="Consultando saldo…" />}
      </Collapsible>

      <Collapsible title="Cómo decidimos">
        <p className="text-sm text-muted">
          Cada recomendación y cada orden deja una traza: qué datos de IOL se consultaron, qué alternativas se descartaron y
          quién confirmó. La encontrás con el botón &ldquo;Ver cómo decidimos&rdquo; en cada resultado.
        </p>
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          {reco.status === "ok" && reco.data && (
            <Link className="font-semibold text-primary hover:underline" href={`/traza/${reco.data.traceId}`}>
              Traza de &ldquo;tu plata parada&rdquo; →
            </Link>
          )}
          {stress.status === "ok" && (
            <Link className="font-semibold text-primary hover:underline" href={`/traza/${stress.data.traceId}`}>
              Traza del chequeo de tu cartera →
            </Link>
          )}
        </div>
      </Collapsible>
    </div>
  );
}

function BalanceCard({ balance, mep }: { balance: Load<Balance>; mep: number | null }) {
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-ink">Cuenta de inversión Argentina</h2>
        {mep && <span className="text-xs text-muted">Dólar MEP {formatQuote(mep)}</span>}
      </div>
      {balance.status === "loading" && <Spinner label="Consultando tu saldo…" />}
      {balance.status === "error" && <ErrorNote error={balance.error} />}
      {balance.status === "ok" && (
        <dl className="grid gap-2">
          <Row label="Pesos disponibles" value={formatARS(balance.data.ars)} />
          <Row label="Dólares disponibles" value={formatUSD(balance.data.usd)} />
          {mep && (
            <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-line pt-3">
              <dt className="text-sm font-semibold">Saldo total valorizado</dt>
              <dd className="tabular text-2xl font-bold text-navy">{formatARS(balance.data.ars + balance.data.usd * mep)}</dd>
            </div>
          )}
        </dl>
      )}
      <div className="mt-auto flex flex-wrap gap-3">
        <Link
          href="/recomendador"
          className="inline-flex flex-1 items-center justify-center rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-dark"
        >
          Poner mi plata a rendir
        </Link>
        <Link
          href="/stress"
          className="inline-flex flex-1 items-center justify-center rounded-full border border-line px-5 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
        >
          ¿Y si pasa algo?
        </Link>
      </div>
    </Card>
  );
}

function ShieldCard({ stress }: { stress: Load<StressResponse> }) {
  return (
    <Card className="flex flex-col gap-4 border-primary/30">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-ink">Blindaje de tu cartera</h2>
        <Badge tone="info">Nuevo</Badge>
      </div>
      {stress.status === "loading" && <Spinner label="Probando tu cartera contra una crisis…" />}
      {stress.status === "error" && <ErrorNote error={stress.error} />}
      {stress.status === "ok" && <ShieldSummary data={stress.data} />}
      <Link href="/stress" className="mt-auto text-sm font-semibold text-primary hover:underline">
        Probar con otro titular →
      </Link>
    </Card>
  );
}

function ShieldSummary({ data }: { data: StressResponse }) {
  const worst = [...data.impacts].sort((a, b) => a.impact.amount - b.impact.amount).slice(0, 3);
  return (
    <>
      <p className="text-sm text-muted">
        Si mañana pasara lo mismo que en {data.analog ? <strong className="text-ink">{data.analog.name}</strong> : "una crisis"}
        , tu cartera se movería:
      </p>
      <p className="flex flex-wrap items-baseline gap-3">
        <Delta value={data.total.amount.amount}>
          <span className="text-3xl">{formatMoney(data.total.amount)}</span>
        </Delta>
        <Delta value={data.total.pct}>{formatChange(data.total.pct)}</Delta>
      </p>
      <ul className="grid gap-1.5 text-sm">
        {worst.map((p) => (
          <li key={p.label} className="flex justify-between gap-3">
            <span>
              {p.symbol ?? p.label} <span className="text-muted">· {p.assetClass}</span>
            </span>
            <Delta value={p.impact.amount}>{formatChange(p.shockPct)}</Delta>
          </li>
        ))}
      </ul>
    </>
  );
}

function bestAllowed(options: Option[], profile: Parameters<typeof checkPolicy>[0]): Option | undefined {
  return options.find((o) => o.netResult.currency === "ARS" && checkPolicy(profile, o).allowed);
}

function IdleMoneyCard({ reco, ars }: { reco: Load<RecommendResponse | null>; ars: number | null }) {
  const { profile } = useProfile();
  const best = reco.status === "ok" && reco.data ? bestAllowed(reco.data.options, profile) : undefined;
  return (
    <SuggestionCard eyebrow="Tu plata parada" href="/recomendador" cta="Ver opciones">
      {reco.status === "loading" && <Spinner label="Buscando dónde rinde más…" />}
      {reco.status === "error" && <ErrorNote error={reco.error} />}
      {reco.status === "ok" && !best && <p className="text-sm text-muted">No tenés pesos sin invertir. ¡Bien ahí!</p>}
      {best && ars && (
        <>
          <p className="text-sm text-muted">Tenés {formatARS(ars)} sin invertir. En 30 días podrían ganar</p>
          <p className="tabular text-2xl font-bold text-gain">+{formatMoney(best.netResult)}</p>
          <p className="text-sm text-muted">
            con {best.title}
            {best.tna ? `, ${formatChange(best.tna).replace("+", "")} anual` : ""}, neto de comisiones.
          </p>
        </>
      )}
    </SuggestionCard>
  );
}

function MepCard({ mep }: { mep: number | null }) {
  return (
    <SuggestionCard eyebrow="Dólar MEP" href="/recomendador" cta="Comparar con pesos">
      <p className="text-sm text-muted">Último precio</p>
      <p className="tabular text-2xl font-bold">{mep ? `$ ${formatQuote(mep)}` : "—"}</p>
      <p className="text-sm text-muted">Te decimos a partir de qué dólar convenía más pasarse que quedarse en pesos.</p>
    </SuggestionCard>
  );
}

function AutoInvestCard() {
  return (
    <SuggestionCard eyebrow="Auto inversor" href="/recomendador" cta="Probar">
      <p className="text-sm text-muted">
        Elegís una opción y la ejecutamos por vos en IOL: validamos antes, respetamos tu perfil y nada sale sin tu
        confirmación.
      </p>
    </SuggestionCard>
  );
}

function SuggestionCard({ eyebrow, href, cta, children }: { eyebrow: string; href: string; cta: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-2 bg-primary-soft/40">
      <p className="text-sm font-semibold text-primary">{eyebrow}</p>
      {children}
      <Link
        href={href}
        className="mt-auto self-start rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-dark"
      >
        {cta}
      </Link>
    </Card>
  );
}

function BalanceDetail({ balance }: { balance: Balance }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-muted">
          <th className="py-2 font-medium">Moneda</th>
          <th className="py-2 text-right font-medium">Disponible</th>
          <th className="py-2 text-right font-medium">Comprometido</th>
          <th className="py-2 text-right font-medium">Total</th>
        </tr>
      </thead>
      <tbody className="tabular">
        <tr className="border-t border-line">
          <td className="py-2">Pesos</td>
          <td className="py-2 text-right">{formatARS(balance.ars)}</td>
          <td className="py-2 text-right">{formatARS(0)}</td>
          <td className="py-2 text-right font-semibold">{formatARS(balance.ars)}</td>
        </tr>
        <tr className="border-t border-line">
          <td className="py-2">Dólares</td>
          <td className="py-2 text-right">{formatUSD(balance.usd)}</td>
          <td className="py-2 text-right">{formatUSD(0)}</td>
          <td className="py-2 text-right font-semibold">{formatUSD(balance.usd)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="tabular font-semibold">{value}</dd>
    </div>
  );
}

function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-[var(--radius-card)] border border-line bg-surface p-5">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-navy">
        <span className="transition-transform group-open:rotate-90" aria-hidden>
          ›
        </span>
        {title}
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}
