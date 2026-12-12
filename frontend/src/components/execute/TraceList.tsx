"use client";

import { TraceTimeline } from "@/components/trace/TraceTimeline";

export { STEP_LABEL } from "@/components/trace/format";

/**
 * Traza de una operación dentro del flujo de ejecución. Delegamos en la línea de tiempo
 * compartida (`TraceTimeline`). Cambiá `refreshKey` para volver a pedirla.
 */
export function TraceList({ traceId, refreshKey }: { traceId: string; refreshKey?: string }) {
  return <TraceTimeline traceId={traceId} refreshKey={refreshKey} title="Paso a paso de esta operación" headingLevel={4} />;
}
