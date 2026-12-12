"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { ExecuteConfirmResponse, OrderState, OrderStatus } from "@/lib/contracts";
import { Badge, ErrorNote, Spinner } from "@/components/ui";
import { TraceList } from "./TraceList";

const POLL_MS = 1_500;
/** ~1 minuto. Después dejamos de preguntar y mandamos a IOL. */
const MAX_POLLS = 40;
const FINAL: OrderState[] = ["filled", "cancelled", "rejected"];

const HEADLINE: Record<OrderState, { text: string; tone: string }> = {
  pending: { text: "Orden enviada. IOL la está procesando…", tone: "bg-primary-soft text-primary-dark" },
  partially_filled: { text: "Se ejecutó una parte. Seguimos esperando el resto…", tone: "bg-primary-soft text-primary-dark" },
  filled: { text: "Listo, la orden se ejecutó.", tone: "bg-gain-soft text-gain" },
  cancelled: { text: "La orden se canceló. No se ejecutó.", tone: "bg-canvas text-ink" },
  rejected: { text: "IOL rechazó la orden. No se ejecutó.", tone: "bg-loss-soft text-loss" },
};

/**
 * Estado en vivo de una orden ya enviada: consulta `getOrderStatus` cada ~1,5 s hasta
 * que queda ejecutada, cancelada o rechazada. Al desmontarse (diálogo cerrado) deja de consultar.
 */
export function OrderProgress({ result }: { result: ExecuteConfirmResponse }) {
  const { orderId, traceId } = result;
  const [poll, setPoll] = useState<{ status: OrderStatus; error: unknown; count: number }>({
    status: result.status,
    error: null,
    count: 0,
  });
  const { state, detail } = poll.status;
  const settled = FINAL.includes(state);
  const gaveUp = !settled && poll.count >= MAX_POLLS;

  useEffect(() => {
    if (FINAL.includes(poll.status.state) || poll.count >= MAX_POLLS) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .getOrderStatus(orderId)
        .then((status) => !cancelled && setPoll((p) => ({ status, error: null, count: p.count + 1 })))
        .catch((error: unknown) => !cancelled && setPoll((p) => ({ ...p, error, count: p.count + 1 })));
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [orderId, poll]);

  const headline = HEADLINE[state];

  return (
    <>
      <div role="status" aria-live="polite" className={`rounded-2xl px-5 py-4 ${headline.tone}`}>
        <p className="font-bold">{headline.text}</p>
        {detail && <p className="mt-1 text-sm text-ink">{detail}</p>}
      </div>

      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3 text-sm">
        <dt className="text-muted">Número de orden</dt>
        <dd className="font-mono font-semibold break-all">{orderId}</dd>
        <dt className="text-muted">Estado</dt>
        <dd className="flex flex-wrap items-center gap-3">
          <OrderStateBadge state={state} />
          {!settled && !gaveUp && <Spinner label="Actualizando…" />}
        </dd>
      </dl>

      {poll.error != null && !settled && <ErrorNote error={poll.error} />}
      {gaveUp && (
        <p className="text-sm text-muted">
          La orden sigue pendiente. Dejamos de actualizar acá; podés seguirla en IOL con el número de orden.
        </p>
      )}

      <div className="border-t border-line pt-5">
        <TraceList traceId={traceId} refreshKey={state} />
      </div>
    </>
  );
}

const ORDER_STATE: Record<OrderState, { label: string; tone: "info" | "gain" | "loss" | "neutral" }> = {
  pending: { label: "Pendiente", tone: "info" },
  partially_filled: { label: "Ejecutada en parte", tone: "info" },
  filled: { label: "Ejecutada", tone: "gain" },
  cancelled: { label: "Cancelada", tone: "neutral" },
  rejected: { label: "Rechazada", tone: "loss" },
};

export function OrderStateBadge({ state }: { state: OrderState }) {
  const { label, tone } = ORDER_STATE[state];
  return <Badge tone={tone}>{label}</Badge>;
}
