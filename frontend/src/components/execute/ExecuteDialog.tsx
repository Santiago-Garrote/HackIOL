"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ExecutionCost, Option, OrderState } from "@/lib/contracts";
import { formatMoney } from "@/lib/format";
import { Badge, Button, ErrorNote, Spinner } from "@/components/ui";
import { Disclaimer } from "@/components/Disclaimer";
import type { ExecuteFlow, Validation } from "./useExecuteFlow";

/**
 * Diálogo modal del flujo de ejecución. Usa `<dialog>` nativo con `showModal()`:
 * el foco queda adentro, Esc lo cierra y el resto de la página queda inerte.
 */
export function ExecuteDialog({ option, flow, onClose }: { option: Option; flow: ExecuteFlow; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const { phase } = flow;
  // Mientras se manda la orden no dejamos cerrar: el resultado se perdería.
  const locked = phase.name === "confirming" || phase.name === "accepting_ddjj";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    titleRef.current?.focus();
    // close() le devuelve el foco al botón que abrió el diálogo.
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) onClose();
      }}
      onClose={() => {
        // El navegador puede cerrarlo sin pasar por onCancel (por ejemplo, Esc dos veces seguidas).
        // Si sigue abierto es el doble montaje de React en desarrollo: no hacemos nada.
        const dialog = dialogRef.current;
        if (!dialog || dialog.open) return;
        if (locked) dialog.showModal();
        else onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-[var(--radius-card)] bg-surface text-ink shadow-xl backdrop:bg-navy/60"
    >
      <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-primary uppercase">Ejecutar</p>
          <h2 ref={titleRef} id={titleId} tabIndex={-1} className="text-lg font-bold text-navy outline-none">
            {option.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={locked}
          aria-label="Cerrar"
          className="-mr-2 grid size-10 shrink-0 place-items-center rounded-full text-2xl leading-none text-muted hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span aria-hidden>×</span>
        </button>
      </div>

      <div className="space-y-5 px-6 py-5">
        <PhaseBody option={option} flow={flow} onClose={onClose} />
      </div>
    </dialog>
  );
}

function PhaseBody({ option, flow, onClose }: { option: Option; flow: ExecuteFlow; onClose: () => void }) {
  const { phase } = flow;

  switch (phase.name) {
    case "idle":
    case "validating":
      return (
        <div className="space-y-2 py-6 text-center">
          <Spinner label="Validando con IOL…" />
          <p className="text-sm text-muted">Todavía no se envía nada. Primero chequeamos costos y riesgos.</p>
        </div>
      );

    case "review":
    case "confirming": {
      const { validation } = phase;
      const busy = phase.name === "confirming";
      return (
        <>
          <div>
            <h3 className="text-xl font-bold text-navy">Revisá antes de confirmar</h3>
            <p className="mt-1 text-sm text-muted">IOL validó la operación. Esto es lo que se va a hacer:</p>
          </div>
          <OperationSummary option={option} />
          <CostBreakdown cost={validation.cost} />
          <RiskList risks={validation.risks} />
          <Footer>
            <Disclaimer className="sm:mr-auto" />
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={flow.confirm} disabled={busy} aria-busy={busy}>
              {busy ? "Enviando la orden…" : "Confirmar y ejecutar"}
            </Button>
          </Footer>
        </>
      );
    }

    case "handoff": {
      const { validation } = phase;
      return (
        <>
          <div>
            <h3 className="text-xl font-bold text-navy">Revisá y confirmá en IOL</h3>
            <p className="mt-1 text-sm text-muted">IOL validó la operación. Esto es lo que se va a hacer:</p>
          </div>
          <OperationSummary option={option} />
          <CostBreakdown cost={validation.cost} />
          <RiskList risks={validation.risks} />
          <div className="rounded-2xl bg-primary-soft px-5 py-4 text-sm">
            <p className="font-semibold text-primary-dark">Tu cuenta está en modo &ldquo;Confirmar operaciones&rdquo;</p>
            <p className="mt-1 text-ink">
              Por seguridad, IOL no deja que Blindame ejecute por vos. La confirmás vos desde IOL con un link de un solo uso. Hasta
              que no la confirmes ahí, no se ejecuta nada.
            </p>
          </div>
          <Footer>
            <Disclaimer className="sm:mr-auto" />
            <Button variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
            <a
              href={validation.confirmationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark"
            >
              Confirmar en IOL
              <span aria-hidden>↗</span>
              <span className="sr-only">(se abre en una pestaña nueva)</span>
            </a>
          </Footer>
        </>
      );
    }

    case "ddjj":
    case "accepting_ddjj":
      return (
        <DdjjPanel
          validation={phase.validation}
          busy={phase.name === "accepting_ddjj"}
          onAccept={flow.acceptDdjj}
          onCancel={onClose}
        />
      );

    case "done": {
      const { result } = phase;
      return (
        <>
          <div role="status" className="rounded-2xl bg-gain-soft px-5 py-4">
            <p className="font-bold text-gain">Listo, la orden quedó enviada.</p>
            <p className="mt-1 text-sm text-ink">IOL la está procesando. Podés seguirla con este número.</p>
          </div>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3 text-sm">
            <dt className="text-muted">Número de orden</dt>
            <dd className="font-mono font-semibold break-all">{result.orderId}</dd>
            <dt className="text-muted">Estado</dt>
            <dd>
              <OrderStateBadge state={result.status.state} />
            </dd>
          </dl>
          <Footer>
            <Button onClick={onClose}>Cerrar</Button>
          </Footer>
        </>
      );
    }

    case "blocked":
      return (
        <>
          <div role="alert" className="rounded-2xl bg-warn-soft px-5 py-4">
            <p className="font-bold text-warn">No se puede ejecutar esta operación</p>
            <p className="mt-1 text-sm text-ink">{phase.reason}</p>
          </div>
          <p className="text-sm text-muted">No se envió nada a IOL.</p>
          <Footer>
            <Button onClick={onClose}>Entendido</Button>
          </Footer>
        </>
      );

    case "error":
      return (
        <>
          <div role="alert">
            <ErrorNote error={phase.error} />
          </div>
          <p className="text-sm text-muted">Si la orden no llegó a confirmarse, no se ejecutó nada. Podés volver a validar.</p>
          <Footer>
            <Button variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
            <Button onClick={flow.start}>Volver a validar</Button>
          </Footer>
        </>
      );
  }
}

/** Declaración jurada: se muestra completa y solo se acepta con el sí explícito del usuario. */
function DdjjPanel({
  validation,
  busy,
  onAccept,
  onCancel,
}: {
  validation: Validation<"requires_ddjj">;
  busy: boolean;
  onAccept: () => void;
  onCancel: () => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const checkboxId = useId();
  const textId = useId();
  const { ddjj } = validation;

  return (
    <>
      <div>
        <h3 className="text-xl font-bold text-navy">IOL pide una declaración jurada</h3>
        <p className="mt-1 text-sm text-muted">
          Antes de seguir tenés que leerla y aceptarla vos. Tiene efecto legal: si no estás de acuerdo, cancelá y no se hace nada.
        </p>
      </div>
      <section aria-labelledby={textId} className="rounded-2xl border border-line">
        <h4 id={textId} className="border-b border-line px-5 py-3 font-semibold text-navy">
          {ddjj.title}
        </h4>
        <p tabIndex={0} className="max-h-60 overflow-y-auto px-5 py-4 text-sm leading-relaxed whitespace-pre-line">
          {ddjj.text}
        </p>
      </section>
      <label htmlFor={checkboxId} className="flex cursor-pointer items-start gap-3 rounded-2xl bg-canvas px-5 py-4 text-sm font-semibold">
        <input
          id={checkboxId}
          type="checkbox"
          required
          checked={agreed}
          disabled={busy}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        Leí y acepto esta declaración jurada
      </label>
      <Footer>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
        <Button onClick={onAccept} disabled={!agreed || busy} aria-busy={busy}>
          {busy ? "Aceptando…" : "Aceptar y continuar"}
        </Button>
      </Footer>
    </>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-end">{children}</div>;
}

function operationVerb(option: Option): string {
  if (option.order.type === "caucion") return "Colocar en caución";
  return option.order.side === "buy" ? "Comprar" : "Vender";
}

export function OperationSummary({ option }: { option: Option }) {
  return (
    <dl className="grid grid-cols-2 gap-4 rounded-2xl bg-canvas px-5 py-4 text-sm">
      <div>
        <dt className="text-muted">Operación</dt>
        <dd className="font-semibold">{operationVerb(option)}</dd>
      </div>
      <div>
        <dt className="text-muted">Instrumento</dt>
        <dd className="font-semibold">{option.instrument}</dd>
      </div>
      <div>
        <dt className="text-muted">Monto</dt>
        <dd className="tabular text-lg font-bold text-navy">{formatMoney(option.amount)}</dd>
      </div>
      <div>
        <dt className="text-muted">Plazo</dt>
        <dd className="tabular font-semibold">
          {option.termDays} {option.termDays === 1 ? "día" : "días"}
        </dd>
      </div>
    </dl>
  );
}

export function CostBreakdown({ cost }: { cost: ExecutionCost }) {
  return (
    <section aria-label="Costo de la operación">
      <h4 className="mb-2 text-sm font-semibold text-navy">Cuánto te cuesta</h4>
      <dl className="divide-y divide-line rounded-2xl border border-line text-sm">
        <CostRow label="Monto" value={formatMoney(cost.amount)} />
        <CostRow label="Comisiones" value={formatMoney(cost.fees)} />
        {cost.taxes && <CostRow label="Impuestos" value={formatMoney(cost.taxes)} />}
        <div className="flex items-baseline justify-between gap-4 px-4 py-3">
          <dt className="font-semibold">Total</dt>
          <dd className="tabular text-2xl font-bold text-navy">{formatMoney(cost.total)}</dd>
        </div>
      </dl>
    </section>
  );
}

function CostRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular font-semibold">{value}</dd>
    </div>
  );
}

export function RiskList({ risks }: { risks: string[] }) {
  if (risks.length === 0) return null;
  return (
    <section aria-label="Riesgos">
      <h4 className="mb-2 text-sm font-semibold text-navy">Riesgos a tener en cuenta</h4>
      <ul className="space-y-2 rounded-2xl bg-warn-soft px-5 py-4 text-sm">
        {risks.map((risk) => (
          <li key={risk} className="flex gap-2">
            <span aria-hidden className="font-bold text-warn">
              !
            </span>
            <span>{risk}</span>
          </li>
        ))}
      </ul>
    </section>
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
