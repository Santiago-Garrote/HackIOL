"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { modulesApi } from "@/lib/api/modules";
import { formatARS } from "@/lib/format";
import {
  COLLECTION_LABEL,
  collectionTraceRequest,
  totalEstimated,
  upcomingCollections,
  withoutCollections,
  type CollectionItem,
} from "@/lib/modules/collections";
import type { CorporateEvent, Position } from "@/lib/modules/types";
import { useProfile } from "@/components/profile/ProfileProvider";
import { TraceDisclosure } from "@/components/trace/TraceDisclosure";
import { Badge, Button, Card, ErrorNote, Spinner } from "@/components/ui";

const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const keyOf = (i: CollectionItem) => `${i.symbol}-${i.type}-${i.paymentDate}`;

/**
 * Calendario de cobros (#94): cupones, amortizaciones y vencimientos de lo que tenés.
 * "Planear este cobro" deja la traza y te lleva al Recomendador enlazado a ella.
 */
export function CollectionsCard({ positions, today }: { positions: Position[]; today: string }) {
  const { profile } = useProfile();
  const [events, setEvents] = useState<CorporateEvent[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [planned, setPlanned] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    modulesApi
      .getCorporateEvents(positions.map((p) => p.symbol))
      .then((e) => alive && setEvents(e))
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [positions]);

  const items = events ? upcomingCollections(positions, events, today) : [];
  const quiet = events ? withoutCollections(positions, items) : [];

  async function plan(item: CollectionItem) {
    setBusy(keyOf(item));
    try {
      const { traceId } = await modulesApi.recordDecision(collectionTraceRequest(item, items, profile));
      setPlanned((p) => ({ ...p, [keyOf(item)]: traceId }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h2 className="text-xl font-bold text-navy">Calendario de cobros</h2>
        <p className="text-sm text-muted">
          Lo que te van a pagar tus bonos y letras en los próximos meses. Planeá desde hoy dónde poner esa plata cuando entre.
        </p>
      </header>
      {error !== null && <ErrorNote error={error} />}
      {!events && error === null && <Spinner label="Buscando los próximos pagos…" />}
      {events && (
        <>
          {items.length > 0 && (
            <p className="text-sm">
              Cobros con monto estimado: <strong className="tabular text-navy">{formatARS(totalEstimated(items))}</strong>
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {items.map((item) => {
              const traceId = planned[keyOf(item)];
              return (
                <li key={keyOf(item)} className="flex flex-col gap-2 rounded-2xl border border-line bg-canvas px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <time dateTime={item.paymentDate} className="tabular font-semibold text-navy">
                      {day(item.paymentDate)}
                    </time>
                    <Badge tone="info">{COLLECTION_LABEL[item.type]}</Badge>
                    <span className="font-semibold">{item.symbol}</span>
                    <span className="text-sm text-muted">· en {item.daysUntil} días</span>
                    <span className="tabular ml-auto font-semibold">
                      {item.estimatedAmount === undefined ? "Monto a confirmar" : `≈ ${formatARS(item.estimatedAmount)}`}
                    </span>
                  </div>
                  <p className="text-xs text-muted">Dato: {item.source}</p>
                  {!traceId ? (
                    <Button variant="secondary" className="self-start" disabled={busy === keyOf(item)} onClick={() => plan(item)}>
                      {busy === keyOf(item) ? "Guardando…" : "Planear este cobro"}
                    </Button>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <Link
                        href={`/recomendador?desde=${encodeURIComponent(traceId)}`}
                        className="self-start rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-dark"
                      >
                        Ver dónde ponerlo en el Recomendador <span aria-hidden>→</span>
                      </Link>
                      <TraceDisclosure traceId={traceId} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {quiet.length > 0 && (
            <p className="text-sm text-muted">
              Sin pagos anunciados: {quiet.map((p) => p.symbol).join(", ")}. Las acciones pagan dividendo solo cuando la empresa
              lo anuncia.
            </p>
          )}
        </>
      )}
      <p className="text-xs text-muted">
        En IOL en vivo las fechas salen de <code>get_next_corporate_events</code>; si no hay fecha cargada, usamos el prospecto.
      </p>
    </Card>
  );
}
