import type { PositionImpact } from "@/lib/contracts";
import { formatChange, formatMoney } from "@/lib/format";
import { Badge, Card, Delta } from "@/components/ui";

/**
 * Detalle por posición, de la que más pierde a la que más gana.
 * Cada fila tiene una barra divergente: pérdidas hacia la izquierda, ganancias
 * hacia la derecha. La barra siempre lleva el número en texto al lado.
 */
export function ImpactBreakdown({ impacts }: { impacts: PositionImpact[] }) {
  const sorted = [...impacts].sort((a, b) => a.impact.amount - b.impact.amount);
  const maxShock = Math.max(...sorted.map((i) => Math.abs(i.shockPct)), 0.0001);
  const hasProxy = sorted.some((i) => i.proxy);

  return (
    <Card className="flex flex-col gap-5">
      <div>
        <h2 className="text-lg font-bold text-navy">Posición por posición</h2>
        <p className="mt-1 text-sm text-muted">
          Cuánto se movió cada activo en esa crisis y cuánto sería en tu cartera. Ordenado de la que más pierde a la que más gana.
        </p>
      </div>

      <ul className="flex flex-col divide-y divide-line">
        {sorted.map((item) => (
          <ImpactRow key={`${item.symbol ?? item.label}-${item.assetClass}`} item={item} maxShock={maxShock} />
        ))}
      </ul>

      {hasProxy && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg bg-canvas px-4 py-3 text-sm text-muted">
          <Badge tone="info">equivalente</Badge>
          Este activo no existía en esa crisis: usamos uno parecido de la misma clase.
        </p>
      )}
    </Card>
  );
}

function ImpactRow({ item, maxShock }: { item: PositionImpact; maxShock: number }) {
  const { shockPct, impact } = item;
  const width = `${Math.max((Math.abs(shockPct) / maxShock) * 100, 2)}%`;
  const isLoss = shockPct < 0;
  const isGain = shockPct > 0;
  const word = isLoss ? "Baja" : isGain ? "Sube" : "Sin cambio";

  return (
    <li className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_10rem] md:items-center md:gap-6">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
          <span>{item.label}</span>
          {item.symbol && <span className="font-mono text-xs font-medium text-muted">{item.symbol}</span>}
          {item.proxy && (
            <span title="Este activo no existía en esa crisis: usamos uno parecido">
              <Badge tone="info">equivalente</Badge>
            </span>
          )}
          {item.noData && (
            <span title="Ni IOL ni la búsqueda en internet dieron su clase o sus precios en esa crisis: no lo estimamos">
              <Badge tone="warn">sin datos</Badge>
            </span>
          )}
        </p>
        <p className="text-sm text-muted">{item.assetClass}</p>
      </div>

      <div className="flex items-center gap-3">
        <div
          className="relative grid h-3 flex-1 grid-cols-2 overflow-hidden rounded-full bg-canvas"
          role="img"
          aria-label={`${word} ${formatChange(shockPct)} en la crisis`}
        >
          <span className="absolute inset-y-0 left-1/2 w-px bg-line" aria-hidden />
          <div className="flex justify-end">
            {isLoss && <span className="h-full rounded-l-full bg-loss" style={{ width }} />}
          </div>
          <div className="flex justify-start">
            {isGain && <span className="h-full rounded-r-full bg-gain" style={{ width }} />}
          </div>
        </div>
        <span className="w-24 shrink-0 text-right text-sm" aria-hidden>
          <Delta value={shockPct}>{formatChange(shockPct)}</Delta>
        </span>
      </div>

      <div className="text-left md:text-right">
        <p className="text-xs text-muted md:hidden">Impacto en tu cartera</p>
        <p className="text-lg">
          <Delta value={impact.amount}>
            {impact.amount > 0 ? "+" : ""}
            {formatMoney(impact)}
          </Delta>
        </p>
      </div>
    </li>
  );
}
