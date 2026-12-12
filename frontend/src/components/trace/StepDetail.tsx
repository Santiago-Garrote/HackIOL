/**
 * Muestra el `detail` de un paso de forma legible. Lo que no sabemos dibujar queda
 * plegado en "Ver datos técnicos", nunca como JSON suelto.
 */
export function StepDetail({ detail }: { detail: unknown }) {
  if (detail == null) return null;
  const tools = toolsOf(detail);

  return (
    <div className="mt-2 flex flex-col gap-2">
      {tools.length > 0 && <ToolChips tools={tools} />}
      <details className="group text-xs text-muted">
        <summary className="cursor-pointer rounded font-semibold text-primary select-none hover:underline focus-visible:outline-2 focus-visible:outline-primary">
          Ver datos técnicos
        </summary>
        <pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-canvas p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink">
          {JSON.stringify(detail, null, 2)}
        </pre>
      </details>
    </div>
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
