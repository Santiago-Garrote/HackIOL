"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { TraceTimeline } from "./TraceTimeline";
import { traceHref } from "./format";

/**
 * Botón "Ver cómo decidimos" que despliega la traza ahí mismo, sin perder la pantalla.
 * Desde el panel se puede abrir en una página aparte.
 */
export function TraceDisclosure({
  traceId,
  label = "Ver cómo decidimos",
  className = "",
}: {
  traceId: string;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 self-start rounded-full px-1 text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
      >
        {open ? "Ocultar cómo decidimos" : label}
        <span aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
      </button>
      <div id={panelId} hidden={!open} className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-sm">
        {open && (
          <>
            <TraceTimeline traceId={traceId} title="Paso a paso de esta decisión" />
            <Link
              href={traceHref(traceId)}
              className="mt-4 inline-block rounded text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >
              Abrir en pantalla completa <span aria-hidden>→</span>
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
