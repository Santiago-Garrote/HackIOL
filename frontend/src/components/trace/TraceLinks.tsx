"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { Trace } from "@/lib/contracts";
import { formatTraceShortTime, traceHref, TRACE_KIND_LABEL } from "./format";

type Linked = { id: string; trace?: Trace };

/** El disparador de una traza, en una línea: "Titular: …", "Pedido del usuario: …". */
const triggerOf = (trace: Trace) => trace.steps.find((s) => s.step === "trigger")?.summary;

/**
 * "Viene de" y "Siguió en" (#87): las trazas enlazadas, para seguir una decisión desde
 * el titular hasta la orden ejecutada. Las anteriores a esta traza son de donde viene;
 * las posteriores, en qué siguió.
 */
export function TraceLinks({ traceId }: { traceId: string }) {
  const [state, setState] = useState<{ id: string; trace?: Trace; linked: Linked[] }>({ id: traceId, linked: [] });

  useEffect(() => {
    let cancelled = false;
    api
      .getTrace(traceId)
      .then(async (trace) => {
        const linked = await Promise.all(
          trace.links.map((id) =>
            api.getTrace(id).then(
              (t): Linked => ({ id, trace: t }),
              (): Linked => ({ id }),
            ),
          ),
        );
        if (!cancelled) setState({ id: traceId, trace, linked });
      })
      .catch(() => {
        // Si la traza no carga, la línea de tiempo ya muestra el error.
      });
    return () => {
      cancelled = true;
    };
  }, [traceId]);

  const { trace, linked } = state.id === traceId ? state : { trace: undefined, linked: [] as Linked[] };
  if (!trace || linked.length === 0) return null;

  const created = Date.parse(trace.createdAt);
  // Si no pudimos leer la traza enlazada, no sabemos si vino antes o después: va en "Viene de".
  const before = linked.filter((l) => !l.trace || Date.parse(l.trace.createdAt) <= created);
  const after = linked.filter((l) => l.trace && Date.parse(l.trace.createdAt) > created);
  const byTime = (a: Linked, b: Linked) => Date.parse(a.trace?.createdAt ?? "") - Date.parse(b.trace?.createdAt ?? "");

  return (
    <nav aria-label="Trazas relacionadas" className="grid gap-4 sm:grid-cols-2">
      <LinkGroup title="Viene de" empty="Esta decisión empezó acá." items={before.sort(byTime)} />
      <LinkGroup title="Siguió en" empty="Todavía no siguió en otra decisión." items={after.sort(byTime)} />
    </nav>
  );
}

function LinkGroup({ title, empty, items }: { title: string; empty: string; items: Linked[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-primary">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map(({ id, trace }) => (
            <li key={id}>
              <Link
                href={traceHref(id)}
                className="group flex flex-col gap-0.5 rounded-lg border border-line bg-surface px-4 py-3 shadow-sm transition-colors hover:border-primary hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold text-navy">{trace ? TRACE_KIND_LABEL[trace.kind] : "Otra decisión"}</span>
                  {trace && (
                    <time dateTime={trace.createdAt} className="tabular text-xs text-muted">
                      {formatTraceShortTime(trace.createdAt)}
                    </time>
                  )}
                </span>
                {trace && triggerOf(trace) && <span className="line-clamp-2 text-sm text-ink">{triggerOf(trace)}</span>}
                <span className="text-sm font-semibold text-primary group-hover:underline">
                  Ver su paso a paso <span aria-hidden>→</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
