"use client";

import { useEffect, useId, useState } from "react";
import { api, API_MODE } from "@/lib/api/client";
import type { Trace, TraceStep } from "@/lib/contracts";
import { ErrorNote, Spinner } from "@/components/ui";
import { StepDetail } from "./StepDetail";
import { formatTraceDay, formatTraceTime, STEP_HINT, STEP_LABEL, STEP_ORDER, TRACE_KIND_LABEL } from "./format";

type HeadingLevel = 2 | 3 | 4;

/**
 * Traza de una decisión como línea de tiempo vertical: qué la disparó, qué datos usamos,
 * qué decidimos, qué validó IOL y qué se ejecutó. Cada paso con su hora (Buenos Aires).
 * Cambiá `refreshKey` para volver a pedirla (por ejemplo, cuando cambia el estado de la orden).
 */
export function TraceTimeline({
  traceId,
  refreshKey,
  title = "Cómo decidimos",
  headingLevel = 3,
}: {
  traceId: string;
  refreshKey?: string;
  title?: string;
  headingLevel?: HeadingLevel;
}) {
  const headingId = useId();
  const [result, setResult] = useState<{ id: string; trace?: Trace; error?: unknown }>({ id: traceId });

  useEffect(() => {
    let cancelled = false;
    api
      .getTrace(traceId)
      .then((trace) => !cancelled && setResult({ id: traceId, trace }))
      .catch(
        (error: unknown) =>
          !cancelled && setResult((prev) => ({ id: traceId, trace: prev.id === traceId ? prev.trace : undefined, error })),
      );
    return () => {
      cancelled = true;
    };
  }, [traceId, refreshKey]);

  // Si cambia el id, no mostramos la traza anterior mientras llega la nueva.
  const trace = result.id === traceId ? result.trace : undefined;
  const error = result.id === traceId ? result.error : undefined;
  const Heading = `h${headingLevel}` as const;

  return (
    <section aria-labelledby={headingId} aria-busy={!trace && error == null} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <Heading id={headingId} className="text-base font-bold text-navy">
          {title}
        </Heading>
        {trace && (
          <p className="text-xs text-muted">
            {TRACE_KIND_LABEL[trace.kind]} del <time dateTime={trace.createdAt}>{formatTraceDay(trace.createdAt)}</time> ·
            hora de Buenos Aires
          </p>
        )}
      </div>

      {error != null && !trace && (
        <div role="alert" className="flex flex-col gap-2">
          <ErrorNote error={error} />
          {API_MODE === "mock" && (
            <p className="text-sm text-muted">
              Con datos de prueba, el paso a paso vive solo en esta pestaña: si recargaste la página, se borró. Volvé a pedir la
              recomendación o el stress test.
            </p>
          )}
        </div>
      )}
      {!trace && error == null && <Spinner label="Cargando el paso a paso…" />}

      {trace && trace.steps.length === 0 && <p className="text-sm text-muted">Todavía no hay pasos registrados.</p>}
      {trace && trace.steps.length > 0 && <StepList steps={trace.steps} />}
    </section>
  );
}

function StepList({ steps }: { steps: TraceStep[] }) {
  return (
    <ol className="flex flex-col">
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        const done = step.step === "outcome";
        return (
          <li key={`${step.step}-${step.at}-${i}`} className="relative flex gap-3 pb-5 last:pb-0">
            {!last && <span aria-hidden className="absolute top-8 bottom-1 left-[13px] w-0.5 rounded-full bg-line" />}
            <span
              aria-hidden
              className={`tabular relative grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${
                done ? "bg-gain text-white" : "border-2 border-primary bg-surface text-primary-dark"
              }`}
            >
              {STEP_ORDER.indexOf(step.step) + 1}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="text-sm">
                  <span className="font-semibold text-navy">{STEP_LABEL[step.step]}</span>
                  <span className="text-muted"> · {STEP_HINT[step.step]}</span>
                </p>
                <time dateTime={step.at} className="tabular text-xs text-muted">
                  {formatTraceTime(step.at)}
                </time>
              </div>
              <p className="mt-0.5 text-sm break-words text-ink">{step.summary}</p>
              <StepDetail detail={step.detail} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
