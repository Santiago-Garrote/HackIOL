"use client";

import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { TraceLinks } from "./TraceLinks";
import { TraceTimeline } from "./TraceTimeline";

/** Pantalla completa de una traza: la línea de tiempo con todos sus pasos. */
export function TracePageView({ traceId }: { traceId: string }) {
  const router = useRouter();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <button
        type="button"
        onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
        className="self-start rounded-full text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
      >
        <span aria-hidden>←</span> Volver
      </button>
      <section className="flex flex-col gap-2">
        <p className="text-sm font-semibold text-primary">Trazabilidad</p>
        <h1 className="text-3xl font-bold tracking-tight text-navy sm:text-4xl">Cómo decidimos</h1>
        <p className="text-muted">
          Cada paso que dimos, en orden: qué lo empezó, qué datos le pedimos a IOL, qué elegimos y qué pasó después. Nada queda
          escondido.
        </p>
      </section>
      <TraceLinks traceId={traceId} />
      <Card>
        <TraceTimeline traceId={traceId} title="Paso a paso" headingLevel={2} />
      </Card>
      <p className="truncate font-mono text-xs text-muted">Traza {traceId}</p>
    </div>
  );
}
