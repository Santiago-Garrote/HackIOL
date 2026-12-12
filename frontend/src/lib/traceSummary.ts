import type { OrderStatus, Trace, TraceStepKind } from "@/lib/contracts";

export type StatusTone = "neutral" | "gain" | "loss" | "warn" | "info";

export interface TraceSummary {
  trigger?: string;
  decision?: string;
  orderId?: string;
  status: { label: string; tone: StatusTone };
}

const steps = (t: Trace, kind: TraceStepKind) => t.steps.filter((s) => s.step === kind);
const last = <T>(xs: T[]) => xs[xs.length - 1];

function isBlocked(detail: unknown) {
  return typeof detail === "object" && detail !== null && (detail as { blocked?: unknown }).blocked === true;
}

function asOrderStatus(detail: unknown): OrderStatus | null {
  if (typeof detail !== "object" || detail === null) return null;
  const d = detail as Partial<OrderStatus>;
  return typeof d.orderId === "string" && typeof d.state === "string" ? (d as OrderStatus) : null;
}

/** Una línea por traza para las listas (Trazas, Actividad): qué la empezó, qué se decidió y cómo terminó. */
export function summarizeTrace(trace: Trace): TraceSummary {
  const trigger = steps(trace, "trigger")[0]?.summary;
  const decision = last(steps(trace, "decision"))?.summary;
  if (trace.kind === "stress") return { trigger, decision, status: { label: "Escenario", tone: "neutral" } };
  if (trace.kind === "recommend") return { trigger, decision, status: { label: "Recomendación", tone: "info" } };

  const validations = steps(trace, "validation");
  if (validations.some((v) => isBlocked(v.detail))) return { trigger, decision, status: { label: "Bloqueada por perfil", tone: "loss" } };

  const outcome = asOrderStatus(last(steps(trace, "outcome"))?.detail);
  if (outcome) {
    const label =
      outcome.state === "filled"
        ? "Terminada"
        : outcome.state === "partially_filled"
          ? "Parcialmente terminada"
          : outcome.state === "pending"
            ? "En proceso"
            : outcome.state === "cancelled"
              ? "Cancelada"
              : "Rechazada";
    const tone: StatusTone = outcome.state === "filled" ? "gain" : outcome.state === "pending" || outcome.state === "partially_filled" ? "info" : "loss";
    return { trigger, decision, orderId: outcome.orderId, status: { label, tone } };
  }

  const lastValidation = last(validations)?.summary ?? "";
  if (/declaraci[oó]n jurada/i.test(lastValidation)) return { trigger, decision, status: { label: "Esperando DDJJ", tone: "warn" } };
  if (/link de IOL|modo confirmar/i.test(lastValidation)) return { trigger, decision, status: { label: "Esperando tu OK en IOL", tone: "warn" } };
  if (validations.length > 0) return { trigger, decision, status: { label: "Validada, sin confirmar", tone: "neutral" } };
  return { trigger, decision, status: { label: "Iniciada", tone: "neutral" } };
}
