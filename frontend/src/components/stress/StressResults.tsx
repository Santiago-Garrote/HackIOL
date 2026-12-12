import Link from "next/link";
import type { CrisisAnalog, StressResponse } from "@/lib/contracts";
import { formatARS, formatChange, formatMoney } from "@/lib/format";
import { recommendHrefForStress } from "@/lib/riskContext";
import { Disclaimer } from "@/components/Disclaimer";
import { Card, Delta } from "@/components/ui";
import { TraceDisclosure } from "@/components/trace/TraceDisclosure";
import { ImpactBreakdown } from "./ImpactBreakdown";
import { MarketImpliedView } from "./MarketImpliedView";
import { allNoData, formatDay, OutlookCard, ScenarioCards, ScenarioTable, splitReason } from "./ScenarioComparison";

export function StressResults({ result, comparingOptions = false }: { result: StressResponse; comparingOptions?: boolean }) {
  const scenarios = result.scenarios ?? [];
  const hasScenarios = !result.noPrecedent && scenarios.length > 0;
  return (
    <div className="flex flex-col gap-6">
      {hasScenarios ? (
        <>
          {/* El veredicto con "¿Cómo me protejo?" (va al Recomendador con este escenario, #84 y #87). */}
          {result.outlook && (
            <OutlookCard
              outlook={result.outlook}
              scope={result.scope}
              portfolioValue={result.portfolioValue}
              count={scenarios.length}
              noData={allNoData(scenarios)}
              protectHref={recommendHrefForStress(result)}
            />
          )}
          <ScenarioCards scenarios={scenarios} />
          {scenarios[0].impacts.length > 0 && (
            <ScenarioTable scenarios={scenarios} outlook={result.outlook} comparingOptions={comparingOptions} />
          )}
        </>
      ) : result.noPrecedent || !result.analog ? (
        <NoPrecedent headline={result.headline} reason={result.noPrecedentReason} />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <AnalogCard analog={result.analog} headline={result.headline} />
            <TotalImpact total={result.total} analogName={result.analog.name} />
          </div>
          {result.impacts.length > 0 && <ImpactBreakdown impacts={result.impacts} />}
          {/* #84: el Recomendador ordena y explica teniendo en cuenta este análogo. */}
          <Link
            href={recommendHrefForStress(result)}
            className="self-start rounded-full border border-primary px-5 py-2.5 text-base font-semibold text-primary transition-colors hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-primary"
          >
            Recomendar teniendo en cuenta este escenario <span aria-hidden>→</span>
          </Link>
        </>
      )}

      {/* Al lado del escenario histórico, lo que descuentan los precios de hoy (#91). */}
      <MarketImpliedView />

      <div className="flex flex-col gap-0.5">
        <p className="text-xs text-muted">No es una predicción: es lo que pasó en situaciones parecidas.</p>
        <Disclaimer />
      </div>

      <TraceDisclosure traceId={result.traceId} />

      {/* Lleva el id de esta traza: la recomendación queda enlazada a este stress test (#87). Con
          situaciones ya está el "¿Cómo me protejo?" de arriba: no se repite. */}
      {!(hasScenarios && result.outlook) && (
        <Link
          href={`/recomendador?desde=${encodeURIComponent(result.traceId)}`}
          className="group flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] bg-navy px-6 py-5 text-white transition-colors hover:bg-ink"
        >
          <span className="text-lg font-semibold">¿Querés proteger tu plata?</span>
          <span className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-navy transition-colors group-hover:bg-primary-soft">
            Ver opciones para cubrirme <span aria-hidden>→</span>
          </span>
        </Link>
      )}
    </div>
  );
}

function AnalogCard({ analog, headline }: { analog: CrisisAnalog; headline: string }) {
  return (
    <Card className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Tu titular: <span className="font-medium text-ink">“{headline}”</span>
      </p>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-primary">Lo más parecido que pasó</h2>
      <p className="text-2xl font-bold text-navy sm:text-3xl">
        {analog.name} <span className="tabular font-semibold text-muted">· {formatDay(analog.date)}</span>
      </p>
      <p className="text-ink">{splitReason(analog.reason).text}</p>
    </Card>
  );
}

function TotalImpact({ total, analogName }: { total: StressResponse["total"]; analogName: string }) {
  const { pct, amount } = total;
  // El backend manda el total y el porcentaje; de ahí sale el valor de la cartera hoy.
  const before = pct !== 0 ? amount.amount / pct : null;
  const after = before !== null ? before + amount.amount : null;
  const verdict = amount.amount < 0 ? "Perderías" : amount.amount > 0 ? "Ganarías" : "Quedaría igual";

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-primary">Si se repite {analogName}</h2>
      {before !== null && after !== null && amount.currency === "ARS" && (
        <p className="text-ink">
          Tu cartera pasaría de <span className="tabular font-semibold">{formatARS(before)}</span> a{" "}
          <span className="tabular font-semibold">{formatARS(after)}</span>.
        </p>
      )}
      <p className="text-sm font-medium text-muted">{verdict}</p>
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-4xl sm:text-5xl">
        <Delta value={pct}>{formatChange(pct)}</Delta>
        <span className="text-2xl text-muted sm:text-3xl" aria-hidden>
          ·
        </span>
        <span className="text-2xl sm:text-3xl">
          <Delta value={amount.amount}>
            {amount.amount > 0 ? "+" : ""}
            {formatMoney(amount)}
          </Delta>
        </span>
      </p>
    </Card>
  );
}

function NoPrecedent({ headline, reason }: { headline: string; reason?: string }) {
  return (
    <Card className="flex flex-col gap-3 border-warn-soft bg-warn-soft/40">
      <p className="text-sm text-muted">
        Tu titular: <span className="font-medium text-ink">“{headline}”</span>
      </p>
      <h2 className="text-xl font-bold text-navy">Sin antecedentes parecidos</h2>
      <p className="text-ink" title={reason}>
        {(reason ?? "No encontramos una crisis parecida").replace(/\.$/, "")}: no inventamos números.
      </p>
      <p className="text-sm text-muted">Probá con algo que ya pasó: elecciones, una corrida cambiaria o un salto del dólar.</p>
    </Card>
  );
}
