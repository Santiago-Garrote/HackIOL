"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { Trace, TraceStepKind } from "@/lib/contracts";
import { ErrorNote, Spinner } from "@/components/ui";

export const STEP_LABEL: Record<TraceStepKind, string> = {
  trigger: "Disparador",
  data: "Datos",
  reasoning: "Razonamiento",
  alternatives: "Alternativas",
  decision: "Decisión",
  validation: "Validación",
  confirmation: "Confirmación",
  outcome: "Resultado",
};

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * Traza de una decisión como lista vertical simple: paso, hora y resumen.
 * Cambiá `refreshKey` para volver a pedirla (por ejemplo, cuando cambia el estado de la orden).
 */
export function TraceList({ traceId, refreshKey }: { traceId: string; refreshKey?: string }) {
  const [result, setResult] = useState<{ trace?: Trace; error?: unknown }>({});

  useEffect(() => {
    let cancelled = false;
    api
      .getTrace(traceId)
      .then((trace) => !cancelled && setResult({ trace }))
      .catch((error: unknown) => !cancelled && setResult((prev) => ({ trace: prev.trace, error })));
    return () => {
      cancelled = true;
    };
  }, [traceId, refreshKey]);

  const { trace, error } = result;

  return (
    <section aria-labelledby={`trace-${traceId}`}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h4 id={`trace-${traceId}`} className="text-sm font-semibold text-navy">
          Paso a paso de esta operación
        </h4>
        <span className="truncate font-mono text-xs text-muted">{traceId}</span>
      </div>

      {error != null && !trace && <ErrorNote error={error} />}
      {!trace && error == null && <Spinner label="Cargando la traza…" />}

      {trace && (
        <ol className="space-y-0">
          {trace.steps.map((step, i) => (
            <li key={`${step.step}-${step.at}-${i}`} className="relative flex gap-4 pb-4 last:pb-0">
              {i < trace.steps.length - 1 && <span aria-hidden className="absolute top-4 bottom-0 left-[5px] w-0.5 bg-line" />}
              <span aria-hidden className="relative mt-1.5 size-3 shrink-0 rounded-full border-2 border-primary bg-surface" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-sm font-semibold">{STEP_LABEL[step.step]}</span>
                  <time dateTime={step.at} className="tabular text-xs text-muted">
                    {formatTime(step.at)}
                  </time>
                </div>
                <p className="text-sm break-words text-muted">{step.summary}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
