"use client";

import { marketViewApi } from "@/lib/api/marketView";
import { formatDate, formatQuote } from "@/lib/format";
import type { CurveSlope, MarketView } from "@/lib/modules/market-view";
import { useLoad } from "@/lib/useLoad";
import { Badge, Card, ErrorNote, Spinner } from "@/components/ui";

const num = (n: number, digits = 1) => n.toLocaleString("es-AR", { maximumFractionDigits: digits });

const SLOPE_TONE: Record<CurveSlope, "info" | "neutral" | "warn"> = { positiva: "info", plana: "neutral", invertida: "warn" };

/**
 * "Lo que el mercado espera hoy" (#91): al lado del escenario histórico, lo que descuentan los
 * precios de hoy. Volatilidad implícita de GGAL y pendiente de la curva de tasa fija en pesos.
 */
export function MarketImpliedView() {
  const state = useLoad(() => marketViewApi.getMarketView(), []);

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-primary">Lo que el mercado espera hoy</h2>
        {state.status === "ok" && <span className="text-xs text-muted">Precios del {formatDate(state.data.asOf)}</span>}
      </div>
      {state.status === "loading" && <Spinner label="Leyendo opciones y curva de tasas…" />}
      {state.status === "error" && <ErrorNote error={state.error} />}
      {state.status === "ok" && <MarketViewBody view={state.data} />}
    </Card>
  );
}

function MarketViewBody({ view }: { view: MarketView }) {
  const { options, curve } = view;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-lg border border-line px-4 py-3">
          <p className="text-sm text-muted">Movimiento esperado de {options.underlying} a 30 días</p>
          <p className="tabular text-3xl font-bold text-navy">±{num(options.impliedMove30dPct)}%</p>
          <p className="text-xs text-muted">
            Volatilidad implícita {num(options.impliedVolPct)}% anual · strike {formatQuote(options.atmStrike)} (spot{" "}
            {formatQuote(options.spot)}) · vence {formatDate(options.expiration)}
          </p>
        </div>
        <div className="flex flex-col gap-1 rounded-lg border border-line px-4 py-3">
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
            Curva de tasa fija en pesos <Badge tone={SLOPE_TONE[curve.slope]}>Pendiente {curve.slope}</Badge>
          </p>
          <p className="tabular text-3xl font-bold text-navy">
            {num(curve.shortRatePct)}% <span className="text-xl text-muted" aria-hidden>→</span> {num(curve.longRatePct)}%
          </p>
          <p className="text-xs text-muted">
            TIR de {curve.points[0]?.ticker} ({curve.points[0]?.days} días) a {curve.points.at(-1)?.ticker} (
            {curve.points.at(-1)?.days} días)
          </p>
          <CurveSparkline points={curve.points} />
        </div>
      </div>

      {/* La primera lectura a la vista; el resto y la fuente, plegados. */}
      {view.readout[0] && <p className="text-sm text-ink">{view.readout[0]}</p>}
      <details className="text-sm">
        <summary className="cursor-pointer select-none font-semibold text-primary hover:text-primary-dark">Ver más</summary>
        <div className="mt-2 flex flex-col gap-1.5">
          {view.readout.length > 1 && (
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-ink">
              {view.readout.slice(1).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">
            Fuente: IOL · <code>{options.source}</code> ({options.underlying}) y <code>{curve.source}</code> ({curve.label}). Es lo
            que descuentan los precios, no una predicción.
          </p>
        </div>
      </details>
    </>
  );
}

/** La curva en chiquito: TIR por plazo, con el plazo en escala logarítmica para que se vean los cortos. */
function CurveSparkline({ points }: { points: MarketView["curve"]["points"] }) {
  if (points.length < 2) return null;
  const W = 240;
  const H = 48;
  const xs = points.map((p) => Math.log(Math.max(p.days, 1)));
  const ys = points.map((p) => p.tirPct);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const sx = (x: number) => (x1 === x0 ? W / 2 : 4 + ((x - x0) / (x1 - x0)) * (W - 8));
  const sy = (y: number) => (y1 === y0 ? H / 2 : H - 4 - ((y - y0) / (y1 - y0)) * (H - 8));
  const path = points.map((p, i) => `${i ? "L" : "M"}${sx(xs[i]!).toFixed(1)},${sy(p.tirPct).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 h-12 w-full max-w-60" role="img" aria-label="Curva de TIR por plazo">
      <path d={path} fill="none" stroke="var(--color-primary)" strokeWidth={2} strokeLinejoin="round" />
      {points.map((p, i) => (
        <circle key={p.ticker} cx={sx(xs[i]!)} cy={sy(p.tirPct)} r={2.5} fill="var(--color-primary)">
          <title>{`${p.ticker} · ${p.days} días · ${num(p.tirPct, 2)}%`}</title>
        </circle>
      ))}
    </svg>
  );
}
