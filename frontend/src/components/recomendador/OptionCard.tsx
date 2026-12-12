"use client";

import type { Option, RiskLevel } from "@/lib/contracts";
import { formatMoney, formatRate } from "@/lib/format";
import { Badge, Card, Delta } from "@/components/ui";
import { Disclaimer } from "@/components/Disclaimer";
import { ExecuteButton } from "@/components/execute/ExecuteButton";
import { useProfile } from "@/components/profile/ProfileProvider";
import { checkPolicy } from "@/lib/policy";
import { formatDays, formatDollarQuote, formatSignedMoney } from "./format";

const RISK_TONE: Record<RiskLevel, "gain" | "warn" | "loss"> = {
  bajo: "gain",
  medio: "warn",
  alto: "loss",
};

/** Cuándo podés volver a tener la plata. Sale del tipo de instrumento y del plazo de liquidación (#71). */
function liquidity(option: Option): string {
  if (option.order.type === "caucion") return `Bloqueada ${formatDays(option.termDays)}, hasta el vencimiento`;
  if (option.kind === "fci") return "Rescate en el día";
  const settle = option.order.settlementTerm === "t0" ? "contado inmediato" : "en 24 hs";
  if (option.kind === "lecap" || option.kind === "bono_ars" || option.kind === "bono_usd") {
    return `Se liquida ${settle}; podés vender antes, al precio de ese día`;
  }
  return `Se liquida ${settle}`;
}

/** Una opción del ranking. La primera va resaltada como "Mejor opción". */
export function OptionCard({ option, rank, mep }: { option: Option; rank: number; mep: number }) {
  const { profile } = useProfile();
  // El botón Ejecutar queda: al tocarlo se ve el bloqueo explicado (#77).
  const allowed = checkPolicy(profile, option).allowed;
  // Una opción que tu perfil no permite nunca se marca como la mejor.
  const best = rank === 1 && allowed;
  const headingId = `opcion-${option.id}`;
  // El resultado neto solo es una ganancia comparable si está en la misma moneda que lo que pusiste.
  const sameCurrency = option.netResult.currency === option.amount.currency;
  const net = option.netResult.amount;

  return (
    <Card className={best ? "ring-2 ring-primary" : ""}>
      <article aria-labelledby={headingId} className="flex flex-col gap-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              {best ? <Badge tone="info">#1 · Mejor opción</Badge> : <Badge>Opción {rank}</Badge>}
              <Badge tone={RISK_TONE[option.riskLevel]}>Riesgo {option.riskLevel}</Badge>
              {!allowed && <Badge tone="loss">No permitido para tu perfil</Badge>}
            </div>
            <h3 id={headingId} className="text-xl font-bold text-navy">
              {option.title}
            </h3>
            <p className="text-sm text-muted">
              <span className="font-mono">{option.instrument}</span> · {formatDays(option.termDays)}
            </p>
          </div>
        </header>

        <div className="grid gap-5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="rounded-lg bg-canvas p-4">
            <p className="text-sm text-muted">Al final tenés</p>
            <p className="tabular text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              {formatMoney(option.finalAmount)}
            </p>
            <p className="mt-1 text-xs text-muted">
              Pusiste {formatMoney(option.amount)}. Neto de comisiones, antes de impuestos.
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-1">
            <div>
              <dt className="text-muted">{sameCurrency ? (net < 0 ? "Pérdida neta" : "Ganancia neta") : "Resultado en pesos"}</dt>
              <dd className="text-lg">
                {sameCurrency ? (
                  <Delta value={net}>{formatSignedMoney(option.netResult)}</Delta>
                ) : (
                  <span className="text-sm text-ink">Depende del dólar cuando vuelvas a pesos</span>
                )}
              </dd>
            </div>
            {option.tna != null && (
              <div>
                <dt className="text-muted">Tasa nominal anual (TNA)</dt>
                <dd className="tabular text-lg font-semibold text-ink">{formatRate(option.tna)}</dd>
              </div>
            )}
            <div className="col-span-2 sm:col-span-1">
              <dt className="text-muted">Liquidez</dt>
              <dd className="font-medium text-ink">{liquidity(option)}</dd>
            </div>
            <div>
              <dt className="text-muted">Comisiones</dt>
              <dd className="tabular text-lg font-semibold text-ink">{formatMoney(option.fees)}</dd>
            </div>
          </dl>
        </div>

        <p className="text-ink">{option.explanation}</p>

        {option.breakevenMep != null && (
          <p className="rounded-lg bg-primary-soft px-4 py-3 text-sm text-primary-dark">
            Si el dólar MEP supera <strong className="tabular">{formatDollarQuote(option.breakevenMep)}</strong>, te convenía
            pasarte a dólares. Hoy está a <span className="tabular">{formatDollarQuote(mep)}</span>.
          </p>
        )}

        {option.risks.length > 0 && (
          <div>
            <h4 className="text-sm font-semibold text-ink">Qué puede salir mal</h4>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm text-muted marker:text-warn">
              {option.risks.map((risk) => (
                <li key={risk}>{risk}</li>
              ))}
            </ul>
          </div>
        )}

        <footer className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Disclaimer />
          <ExecuteButton option={option} />
        </footer>
      </article>
    </Card>
  );
}
