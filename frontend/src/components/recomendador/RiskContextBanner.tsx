import type { RiskContext } from "@/lib/contracts";

/**
 * "Considerando el escenario: PASO 2019" (#84). El Recomendador manda este contexto en
 * `/recommend` y cada opción dice qué le pasaría si se repite. Se puede quitar.
 */
export function RiskContextBanner({ riskContext, onRemove }: { riskContext: RiskContext; onRemove: () => void }) {
  return (
    <aside className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-warn-soft bg-warn-soft/40 px-5 py-4">
      <div className="flex flex-col gap-1">
        <p className="font-semibold text-navy">Considerando el escenario: {riskContext.analogName}</p>
        <p className="text-sm text-muted">
          {riskContext.noPrecedent
            ? "No hay un precedente parecido: lo mostramos como referencia, sin cambiar el orden."
            : "Ordenamos las opciones pensando en qué les pasaría si se repite, y te lo contamos en cada una."}
        </p>
      </div>
      <button
        type="button"
        onClick={onRemove}
        className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-canvas focus-visible:outline-2 focus-visible:outline-primary"
      >
        Quitar escenario
      </button>
    </aside>
  );
}
