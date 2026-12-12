"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { Trace } from "@/lib/contracts";
import { traceHref } from "@/components/trace/format";

/**
 * "Venís del stress test": cuando el Recomendador se abre desde otra decisión, muestra
 * de dónde viene y deja volver a su paso a paso (#87).
 */
export function OriginBanner({ traceId }: { traceId: string }) {
  const [origin, setOrigin] = useState<{ id: string; trace: Trace | null }>();

  useEffect(() => {
    let cancelled = false;
    api.getTrace(traceId).then(
      (trace) => !cancelled && setOrigin({ id: traceId, trace }),
      () => !cancelled && setOrigin({ id: traceId, trace: null }),
    );
    return () => {
      cancelled = true;
    };
  }, [traceId]);

  const trace = origin?.id === traceId ? origin.trace : undefined;
  const headline = trace?.steps.find((s) => s.step === "trigger")?.summary.replace(/^Titular:\s*/, "");
  const fromStress = !trace || trace.kind === "stress";

  return (
    <aside className="flex flex-col gap-1 rounded-[var(--radius-card)] border border-primary/30 bg-primary-soft px-5 py-4">
      <p className="text-sm font-semibold text-primary-dark">{fromStress ? "Venís del stress test" : "Venís de otra decisión"}</p>
      {headline && <p className="text-ink">{headline}</p>}
      <p className="text-sm text-muted">
        Contanos cuánta plata querés cubrir. Lo que elijas queda enlazado a ese análisis, así podés seguir la decisión de punta
        a punta.
      </p>
      <Link
        href={traceHref(traceId)}
        className="self-start rounded text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
      >
        Ver cómo llegamos ahí <span aria-hidden>→</span>
      </Link>
    </aside>
  );
}
