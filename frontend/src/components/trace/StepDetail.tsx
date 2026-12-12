import { Badge } from "@/components/ui";
import {
  asAlternatives,
  asConfirmation,
  asReasoning,
  type AlternativesDetail,
  type AlternativeVerdict,
  type ConfirmationDetail,
} from "@/lib/traceDetail";
import { formatTraceDay, formatTraceTime } from "./format";

/**
 * Muestra el `detail` de un paso de forma legible: razonamiento como pasos numerados,
 * alternativas con su motivo y confirmación con quién, cómo y cuándo (#86). Lo que no
 * sabemos dibujar queda plegado en "Ver datos técnicos", nunca como JSON suelto.
 */
export function StepDetail({ detail }: { detail: unknown }) {
  if (detail == null) return null;
  const tools = toolsOf(detail);
  const reasoning = asReasoning(detail);
  const alternatives = asAlternatives(detail);
  const confirmation = asConfirmation(detail);
  const why = isRecord(detail) && typeof detail.why === "string" ? detail.why : null;

  return (
    <div className="mt-2 flex flex-col gap-2">
      {tools.length > 0 && <ToolChips tools={tools} />}
      {why && (
        <p className="text-sm text-muted">
          <span className="font-semibold text-ink">Por qué:</span> {why}
        </p>
      )}
      {reasoning && (
        <ol className="flex list-decimal flex-col gap-1 rounded-lg bg-canvas py-3 pr-3 pl-8 text-sm text-ink marker:font-semibold marker:text-primary">
          {reasoning.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
      {alternatives && <AlternativesList detail={alternatives} />}
      {confirmation && <ConfirmationFacts detail={confirmation} />}
      <details className="group text-xs text-muted">
        <summary className="cursor-pointer rounded font-semibold text-primary select-none hover:underline focus-visible:outline-2 focus-visible:outline-primary">
          Ver datos técnicos
        </summary>
        <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-canvas p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink">
          {JSON.stringify(detail, null, 2)}
        </pre>
      </details>
    </div>
  );
}

const VERDICT: Record<AlternativeVerdict, { label: string; tone: "gain" | "neutral" | "info" }> = {
  elegida: { label: "Elegida", tone: "gain" },
  descartada: { label: "Descartada", tone: "neutral" },
  posible: { label: "También servía", tone: "info" },
};

function AlternativesList({ detail }: { detail: AlternativesDetail }) {
  return (
    <ul aria-label="Opciones que miramos" className="flex flex-col gap-2">
      {detail.options.map((o, i) => {
        const chosen = o.verdict === "elegida";
        return (
          <li
            key={`${o.label}-${i}`}
            className={`rounded-lg border px-3 py-2 ${chosen ? "border-gain/40 bg-gain-soft/50" : "border-line bg-canvas"}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="text-sm font-semibold text-navy">{o.label}</p>
              <Badge tone={VERDICT[o.verdict].tone}>{VERDICT[o.verdict].label}</Badge>
            </div>
            {o.value && <p className="tabular text-xs font-medium text-muted">{o.value}</p>}
            <p className="mt-1 text-sm text-ink">
              <span className="font-semibold">{chosen ? "Por qué:" : "Por qué no:"}</span> {o.why}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function ConfirmationFacts({ detail }: { detail: ConfirmationDetail }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-canvas px-3 py-2 text-sm">
      {detail.what && (
        <>
          <dt className="font-semibold text-muted">Qué</dt>
          <dd className="text-ink">{detail.what}</dd>
        </>
      )}
      <dt className="font-semibold text-muted">Quién</dt>
      <dd className="text-ink">{detail.by}</dd>
      <dt className="font-semibold text-muted">Cómo</dt>
      <dd className="text-ink">{detail.how}</dd>
      <dt className="font-semibold text-muted">Cuándo</dt>
      <dd className="tabular text-ink">
        <time dateTime={detail.at}>
          {formatTraceDay(detail.at)}, {formatTraceTime(detail.at)}
        </time>
      </dd>
    </dl>
  );
}

export function ToolChips({ tools }: { tools: string[] }) {
  return (
    <ul aria-label="Herramientas de IOL usadas" className="flex flex-wrap gap-1.5">
      {tools.map((tool) => (
        <li key={tool} className="rounded-full border border-line bg-canvas px-2.5 py-0.5 font-mono text-xs text-ink">
          {tool}
        </li>
      ))}
    </ul>
  );
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Nombres de herramientas de IOL en `detail.tools` o `detail.tool`. */
export function toolsOf(detail: unknown): string[] {
  if (!isRecord(detail)) return [];
  const { tools, tool } = detail;
  if (Array.isArray(tools)) return tools.filter((t): t is string => typeof t === "string");
  return typeof tool === "string" ? [tool] : [];
}
