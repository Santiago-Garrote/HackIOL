"use client";

import Link from "next/link";
import { api } from "@/lib/api/client";
import { summarizeTrace } from "@/lib/traceSummary";
import { useLoad } from "@/lib/useLoad";
import { formatTraceDay, formatTraceShortTime, traceHref } from "@/components/trace/format";
import { Icon } from "@/components/layout/Icon";
import { Badge, Spinner } from "@/components/ui";

/**
 * Actividad de IOL con dos columnas nuevas: quién hizo la operación y el link a su traza.
 * Por ahora lista lo que ejecutó Blindame; las operaciones propias de IOL saldrían de get_activities.
 */
export default function ActividadPage() {
  const traces = useLoad(() => api.listTraces(), []);
  const executions = traces.status === "ok" ? traces.data.filter((t) => t.kind === "execute") : [];

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-[30px] font-medium tracking-tight text-navy">Actividad</h1>
      <div className="rounded-[var(--radius-card)] bg-surface p-4 shadow-[var(--shadow-card)]">
        <div className="mb-3 flex gap-6 overflow-x-auto whitespace-nowrap border-b border-line text-sm" aria-hidden>
          <span className="pb-2 text-muted">Operaciones pendientes</span>
          <span className="-mb-px border-b-2 border-primary pb-2 font-medium">Operaciones</span>
          <span className="pb-2 text-muted">Movimientos</span>
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-line px-2.5 py-1">Últimos 30 días</span>
          <span className="text-muted">Filtros:</span>
          <span className="rounded-full bg-primary-soft px-2.5 py-1">AR$</span>
          <span className="rounded-full bg-primary-soft px-2.5 py-1">MEP</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 font-medium text-white">
            <Icon name="shield" className="size-3.5" />
            Hechas por Blindame
          </span>
        </div>

        {traces.status === "loading" && <Spinner label="Buscando operaciones…" />}
        {traces.status === "error" && (
          <p className="rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">
            El backend todavía no lista las operaciones de Blindame (<code>GET /traces</code>).
          </p>
        )}
        {traces.status === "ok" && executions.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <p className="text-lg font-medium">Sin resultados</p>
            <p className="text-sm text-muted">Todavía no ejecutaste nada desde Blindame en esta sesión.</p>
            <Link href="/recomendador" className="mt-1 text-sm font-medium text-primary hover:underline">
              Ir al Recomendador ›
            </Link>
          </div>
        )}
        {executions.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs">
                  <th className="px-2 py-2 font-medium">Fecha</th>
                  <th className="px-2 py-2 font-medium">Operación</th>
                  <th className="hidden px-2 py-2 font-medium sm:table-cell">Orden</th>
                  <th className="px-2 py-2 font-medium">Estado</th>
                  <th className="hidden bg-primary-soft px-2 py-2 font-medium text-primary md:table-cell">
                    Origen <NewTag />
                  </th>
                  <th className="bg-primary-soft px-2 py-2 font-medium text-primary">
                    Traza <NewTag />
                  </th>
                </tr>
              </thead>
              <tbody>
                {executions.map((t) => {
                  const s = summarizeTrace(t);
                  return (
                    <tr key={t.id} className="border-b border-line">
                      <td className="tabular whitespace-nowrap px-2 py-3">
                        {formatTraceDay(t.createdAt)} {formatTraceShortTime(t.createdAt)}
                      </td>
                      <td className="px-2 py-3">{s.decision?.replace(/^Ejecutar /, "") ?? s.trigger ?? "—"}</td>
                      <td className="hidden px-2 py-3 font-mono text-xs sm:table-cell">{s.orderId ?? "—"}</td>
                      <td className="px-2 py-3">
                        <Badge tone={s.status.tone}>{s.status.label}</Badge>
                      </td>
                      <td className="hidden bg-primary-soft px-2 py-3 md:table-cell">
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-white">
                          <Icon name="shield" className="size-3" />
                          Blindame
                        </span>
                      </td>
                      <td className="bg-primary-soft px-2 py-3">
                        <Link href={traceHref(t.id)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                          <Icon name="route" className="size-4" />
                          Ver traza
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-muted">
          Las columnas violetas son lo que agrega Blindame. El resto es la tabla de Actividad de IOL.
        </p>
      </div>
    </div>
  );
}

function NewTag() {
  return <span className="ml-1 rounded-full bg-primary px-1.5 text-[10px] font-semibold text-white">Nuevo</span>;
}
