import type {
  Money,
  PositionImpact,
  ScenarioRange,
  ScenarioTone,
  StressOutlook,
  StressScenario,
  StressScope,
} from "@/lib/contracts";
import Link from "next/link";
import { formatChange, formatMoney } from "@/lib/format";
import { Badge, Card, Delta } from "@/components/ui";

/** true si ninguna celda de ninguna situación se pudo medir (IOL no tiene precios para esas fechas). */
export function allNoData(scenarios: StressScenario[]): boolean {
  return scenarios.length > 0 && scenarios.every((s) => s.impacts.every((i) => i.noData));
}

const scenarioNoData = (s: StressScenario) => s.impacts.length > 0 && s.impacts.every((i) => i.noData);

const NO_PRICES_TITLE = "IOL no tiene precios de estos activos para esas fechas: no lo estimamos";

function NoPrices() {
  return (
    <span title={NO_PRICES_TITLE}>
      <Badge tone="warn">sin datos</Badge>
    </span>
  );
}

/** "2019-08-12" → "12/08/2019" sin pasar por Date (evita correrse un día por la zona horaria). */
export function formatDay(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

/**
 * El backend le agrega al motivo de dónde salió el antecedente ("(antecedente buscado en
 * internet)"). En pantalla va aparte, dentro de "Ver por qué"; la traza lo guarda completo.
 */
export function splitReason(reason: string): { text: string; source?: string } {
  const m = reason.match(/\s*\((antecedente [^)]*)\)\s*$/);
  if (!m || m.index === undefined) return { text: reason };
  const raw = m[1] ?? "";
  const source = /anterior/.test(raw)
    ? "Ya encontrado en una búsqueda anterior"
    : /internet/.test(raw)
      ? "Buscado en internet"
      : raw.charAt(0).toUpperCase() + raw.slice(1);
  return { text: reason.slice(0, m.index).trim(), source };
}

const TONE: Record<ScenarioTone, { badge: "loss" | "gain" | "warn"; label: string }> = {
  negativa: { badge: "loss", label: "Negativa" },
  positiva: { badge: "gain", label: "Positiva" },
  mixta: { badge: "warn", label: "Mixta" },
};

const signed = (money: Money) => `${money.amount > 0 ? "+" : ""}${formatMoney(money)}`;

const ars = (amount: number): Money => ({ currency: "ARS", amount: Math.round(amount) });

/** "Qué veríamos hoy": el veredicto, Peor / Promedio / Mejor y el botón para protegerse. */
export function OutlookCard({
  outlook,
  scope,
  portfolioValue,
  count,
  noData = false,
  protectHref,
}: {
  outlook: StressOutlook;
  scope?: StressScope;
  portfolioValue?: Money;
  count: number;
  /** Ninguna celda medida: sin Peor/Promedio/Mejor (serían 0% falsos). */
  noData?: boolean;
  /** Link al Recomendador con el contexto de riesgo: responde el "¿qué hago?". */
  protectHref?: string;
}) {
  const base = portfolioValue?.currency === "ARS" ? portfolioValue.amount : null;
  const cells: Array<{ label: string; pct: number }> = [
    { label: "Peor", pct: outlook.total.min },
    { label: "Promedio", pct: outlook.total.avg },
    { label: "Mejor", pct: outlook.total.max },
  ];
  const rangeNote = `Rango entre ${count} ${count === 1 ? "situación parecida" : "situaciones parecidas"}${
    base !== null && portfolioValue ? `, sobre ${formatMoney(portfolioValue)} de hoy` : ""
  }`;
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-primary">Qué veríamos hoy</h2>
        {scope && <ScopeChip scope={scope} portfolioValue={portfolioValue} />}
        {outlook.source === "calculo" && (
          <span
            title="Resumen armado con las cuentas, sin IA"
            className="rounded-full bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted"
          >
            sin IA
          </span>
        )}
      </div>
      <p className="text-lg font-semibold leading-snug text-navy sm:text-xl">{outlook.summary}</p>
      {noData ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted" title={NO_PRICES_TITLE}>
          <Badge tone="warn">Sin precios</Badge>
          IOL no tiene precios para esas fechas
        </p>
      ) : (
        <div title={rangeNote}>
          <p className="sr-only">{rangeNote}.</p>
          <dl className="grid grid-cols-3 divide-x divide-line rounded-lg bg-canvas">
          {cells.map((c) => (
            <div key={c.label} className="flex min-w-0 flex-col gap-0.5 px-3 py-2 sm:px-4">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{c.label}</dt>
              <dd className="text-xl sm:text-2xl">
                <Delta value={c.pct}>{formatChange(c.pct)}</Delta>
              </dd>
              {base !== null && <dd className="tabular truncate text-xs text-muted">{signed(ars(c.pct * base))}</dd>}
            </div>
          ))}
          </dl>
        </div>
      )}
      {protectHref && (
        <Link
          href={protectHref}
          className="self-start rounded-full bg-primary px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-primary-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          ¿Cómo me protejo? <span aria-hidden>→</span>
        </Link>
      )}
    </Card>
  );
}

const CLASS_NAME: Record<string, string> = { accion: "acciones", bono_usd: "bonos", cedear: "CEDEARs", pesos: "pesos" };

/** Qué parte se estresó, como un chip; el porqué va en el tooltip. Con "todo" no se muestra. */
export function ScopeChip({ scope, portfolioValue }: { scope: StressScope; portfolioValue?: Money }) {
  let label: string;
  let detail: string;
  if (scope.kind === "mencionada") {
    const symbols = scope.mentioned?.map((m) => m.symbol).join(", ") || scope.symbols.join(", ");
    label = `Cartera mencionada: ${symbols}`;
    detail = `Hipotética${portfolioValue ? `: ${formatMoney(portfolioValue)} en partes iguales` : ", en partes iguales"}. ${scope.reason}`;
  } else if (scope.kind === "parcial") {
    const what = [...scope.assetClasses.map((c) => CLASS_NAME[c] ?? c), ...scope.symbols].join(", ") || "una parte";
    label = `Solo ${what}`;
    detail = `${scope.reason.replace(/\.$/, "")}${
      scope.excluded > 0 ? ` (${scope.excluded} ${scope.excluded === 1 ? "posición" : "posiciones"} afuera)` : ""
    }.`;
  } else {
    return null;
  }
  return (
    <span
      title={detail}
      className="inline-flex min-w-0 max-w-full cursor-help items-center gap-1 rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary-dark"
    >
      <span className="truncate">{label}</span>
      <span aria-hidden className="text-primary/70">
        ⓘ
      </span>
      <span className="sr-only">: {detail}</span>
    </span>
  );
}

/** Una tarjeta por situación: nombre, fecha, tono y total; el porqué, plegado. */
export function ScenarioCards({ scenarios }: { scenarios: StressScenario[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-bold text-navy">Situaciones parecidas</h2>
      <ul className={`grid gap-3 ${scenarios.length > 1 ? "md:grid-cols-2" : ""} ${scenarios.length > 2 ? "lg:grid-cols-3" : ""}`}>
        {scenarios.map((s) => {
          const { analog, total } = s;
          const tone = TONE[analog.tone];
          const reason = splitReason(analog.reason);
          return (
            <li key={analog.id}>
              <Card className="flex h-full flex-col gap-2">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="min-w-0 text-base font-bold leading-tight text-navy">{analog.name}</h3>
                  {scenarioNoData(s) ? (
                    <NoPrices />
                  ) : (
                    <span className="shrink-0 text-2xl leading-none" title={signed(total.amount)}>
                      <Delta value={total.pct}>{formatChange(total.pct)}</Delta>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <Badge tone={tone?.badge ?? "neutral"}>{tone?.label ?? analog.tone}</Badge>
                  <span className="tabular">{formatDay(analog.date)}</span>
                  {!scenarioNoData(s) && <span className="tabular">· {signed(total.amount)}</span>}
                </div>
                {analog.summary && (
                  <p className="line-clamp-1 text-sm text-ink" title={analog.summary}>
                    {analog.summary}
                  </p>
                )}
                <details className="mt-auto text-sm">
                  <summary className="cursor-pointer select-none font-semibold text-primary hover:text-primary-dark">
                    Ver por qué
                  </summary>
                  <div className="mt-2 flex flex-col gap-1 text-muted">
                    {analog.summary && <p className="text-ink">{analog.summary}</p>}
                    <p>
                      <span className="font-semibold text-ink">Por qué se parece:</span> {reason.text}
                    </p>
                    <p className="tabular text-xs">
                      Medido del {formatDay(analog.window.from)} al {formatDay(analog.window.to)}
                      {reason.source ? ` · ${reason.source}` : ""}
                    </p>
                  </div>
                </details>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function rowKey(row: PositionImpact, i: number) {
  return row.optionId ?? `${row.symbol ?? row.label}-${row.assetClass}-${i}`;
}

const PROXY_TITLE = "No existía en esa situación: usamos uno parecido de la misma clase";

/** % de una fila en una situación; el monto en pesos va en el tooltip. */
function Cell({ item }: { item: PositionImpact | undefined }) {
  if (!item) return <span className="text-muted">—</span>;
  if (item.noData)
    return (
      <span title="Ni IOL ni la búsqueda en internet dieron precios en esa situación: no lo estimamos">
        <Badge tone="warn">sin datos</Badge>
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" title={signed(item.impact)}>
      {item.proxy && (
        <span title={PROXY_TITLE} className="text-[10px] font-semibold uppercase text-primary">
          proxy
        </span>
      )}
      <Delta value={item.shockPct}>{formatChange(item.shockPct)}</Delta>
      <span className="sr-only">({signed(item.impact)})</span>
    </span>
  );
}

function RangeCell({ range, noData = false }: { range: ScenarioRange | undefined; noData?: boolean }) {
  if (noData) return <NoPrices />;
  if (!range) return <span className="text-muted">—</span>;
  return (
    <span className="tabular whitespace-nowrap" title={`Promedio ${formatChange(range.avg)}`}>
      <Delta value={range.min}>{formatChange(range.min)}</Delta>
      <span className="text-muted"> a </span>
      <Delta value={range.max}>{formatChange(range.max)}</Delta>
    </span>
  );
}

/** Filas (posiciones u opciones) × situaciones, con el rango al final. */
export function ScenarioTable({
  scenarios,
  outlook,
  comparingOptions,
}: {
  scenarios: StressScenario[];
  outlook?: StressOutlook;
  comparingOptions: boolean;
}) {
  const rows = scenarios[0]?.impacts ?? [];
  const hasProxy = scenarios.some((s) => s.impacts.some((i) => i.proxy));
  /** Fila de otra situación que corresponde a esta: por `optionId`, o por posición (mismo orden). */
  const match = (s: StressScenario, row: PositionImpact, i: number) =>
    (row.optionId ? s.impacts.find((x) => x.optionId === row.optionId) : undefined) ?? s.impacts[i];
  const rangeFor = (row: PositionImpact, i: number) =>
    (row.optionId ? outlook?.rows.find((r) => r.optionId === row.optionId) : undefined)?.range ?? outlook?.rows[i]?.range;
  const rowNoData = (row: PositionImpact, i: number) => scenarios.every((s) => match(s, row, i)?.noData ?? true);
  const nothing = allNoData(scenarios);

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-bold text-navy">{comparingOptions ? "Por opción" : "Por activo"}</h2>
      <div className="-mx-2 overflow-x-auto px-2">
        <table className="w-full min-w-[32rem] border-collapse text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
              <th scope="col" className="py-2 pr-3 font-semibold">
                {comparingOptions ? "Opción" : "Activo"}
              </th>
              {scenarios.map((s) => (
                <th key={s.analog.id} scope="col" className="px-2 py-2 text-right font-semibold">
                  <abbr
                    title={`${s.analog.name} · ${formatDay(s.analog.date)}`}
                    className="ml-auto block max-w-[9rem] truncate no-underline"
                  >
                    {s.analog.name}
                  </abbr>
                </th>
              ))}
              {outlook && (
                <th scope="col" className="py-2 pl-2 text-right font-semibold">
                  Rango
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row, i) => {
              const label = outlook?.rows[i]?.label ?? row.label;
              return (
                <tr key={rowKey(row, i)}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <span
                      title={`${label}${row.symbol && row.symbol !== label ? ` (${row.symbol})` : ""} · ${row.assetClass}`}
                      className="block max-w-[12rem] truncate font-semibold text-ink"
                    >
                      {row.symbol ?? label}
                    </span>
                  </th>
                  {scenarios.map((s) => (
                    <td key={s.analog.id} className="px-2 py-2 text-right">
                      <Cell item={match(s, row, i)} />
                    </td>
                  ))}
                  {outlook && (
                    <td className="py-2 pl-2 text-right">
                      <RangeCell range={rangeFor(row, i)} noData={rowNoData(row, i)} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line">
              <th scope="row" className="py-2 pr-3 text-left font-bold text-navy">
                Total
              </th>
              {scenarios.map((s) => (
                <td key={s.analog.id} className="px-2 py-2 text-right align-top">
                  {scenarioNoData(s) ? (
                    <NoPrices />
                  ) : (
                    <span className="flex flex-col items-end">
                      <Delta value={s.total.pct}>{formatChange(s.total.pct)}</Delta>
                      <span className="tabular whitespace-nowrap text-xs text-muted">{signed(s.total.amount)}</span>
                    </span>
                  )}
                </td>
              ))}
              {outlook && (
                <td className="py-2 pl-2 text-right align-top">
                  <RangeCell range={outlook.total} noData={nothing} />
                </td>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
      {hasProxy && <p className="text-xs text-muted">proxy: {PROXY_TITLE.charAt(0).toLowerCase() + PROXY_TITLE.slice(1)}.</p>}
    </Card>
  );
}
