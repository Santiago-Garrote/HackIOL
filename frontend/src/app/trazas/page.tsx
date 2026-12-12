"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api/client";
import type { Trace } from "@/lib/contracts";
import { summarizeTrace } from "@/lib/traceSummary";
import { useLoad } from "@/lib/useLoad";
import { formatTraceDay, formatTraceShortTime, traceHref, TRACE_KIND_LABEL } from "@/components/trace/format";
import { Badge, Card, Spinner } from "@/components/ui";

const FILTERS: { key: Trace["kind"] | "all"; label: string }[] = [
  { key: "all", label: "Todas" },
  { key: "recommend", label: "Recomendador" },
  { key: "stress", label: "Stress test" },
  { key: "execute", label: "Ejecución" },
];

const KIND_TONE = { recommend: "info", stress: "warn", execute: "neutral", rule: "neutral", module: "neutral" } as const;

/** Todas las decisiones de la sesión, cada una con su traza (#78, #86, #87). */
export default function TrazasPage() {
  const traces = useLoad(() => api.listTraces(), []);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-navy">Todo lo que decidimos</h2>
        <div role="group" aria-label="Filtrar por módulo" className="flex max-w-full overflow-x-auto rounded-lg bg-primary-soft p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`shrink-0 rounded-md px-3 py-1 text-sm ${filter === f.key ? "bg-surface font-semibold ring-1 ring-primary" : "hover:bg-white"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <Card className="p-4">
        {traces.status === "loading" && <Spinner label="Buscando trazas…" />}
        {traces.status === "error" && (
          <p className="rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">
            El backend todavía no lista las trazas (<code>GET /traces</code>). Cada traza se sigue pudiendo abrir desde su
            recomendación, su stress test o su ejecución.
          </p>
        )}
        {traces.status === "ok" && <TraceTable traces={traces.data.filter((t) => filter === "all" || t.kind === filter)} />}
      </Card>
    </div>
  );
}

function TraceTable({ traces }: { traces: Trace[] }) {
  if (traces.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <p className="text-lg font-medium">Todavía no hay trazas</p>
        <p className="text-sm text-muted">Pedí una recomendación o probá un titular: cada decisión deja su paso a paso acá.</p>
        <div className="mt-2 flex gap-2">
          <Link href="/recomendador" className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark">
            Pedir una recomendación
          </Link>
          <Link href="/stress" className="rounded-md border border-primary px-4 py-2 text-sm font-medium text-primary hover:bg-primary-soft">
            Probar un titular
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs">
            <th className="px-2 py-2 font-medium">Hora</th>
            <th className="hidden px-2 py-2 font-medium sm:table-cell">Módulo</th>
            <th className="px-2 py-2 font-medium">Qué lo empezó</th>
            <th className="hidden px-2 py-2 font-medium md:table-cell">Decisión</th>
            <th className="px-2 py-2 font-medium">Estado</th>
            <th className="px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {traces.map((t) => {
            const s = summarizeTrace(t);
            return (
              <tr key={t.id} className="border-b border-line align-top">
                <td className="tabular whitespace-nowrap px-2 py-3">
                  {formatTraceShortTime(t.createdAt)}
                  <span className="block text-xs text-muted">{formatTraceDay(t.createdAt)}</span>
                </td>
                <td className="hidden px-2 py-3 sm:table-cell">
                  <Badge tone={KIND_TONE[t.kind]}>{TRACE_KIND_LABEL[t.kind]}</Badge>
                </td>
                <td className="px-2 py-3">{s.trigger ?? "—"}</td>
                <td className="hidden px-2 py-3 text-muted md:table-cell">{s.decision ?? "—"}</td>
                <td className="px-2 py-3">
                  <Badge tone={s.status.tone}>{s.status.label}</Badge>
                </td>
                <td className="whitespace-nowrap px-2 py-3 text-right">
                  <Link href={traceHref(t.id)} className="font-medium text-primary hover:underline">
                    Abrir ›
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
