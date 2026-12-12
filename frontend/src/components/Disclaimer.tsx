/**
 * Aviso legal (#60): va al lado de las recomendaciones y del botón de ejecutar.
 *
 * - `inline` (por defecto): texto chico y apagado, para el pie de una lista o tarjeta.
 * - `box`: nota suave en tono de advertencia, para el diálogo de ejecución.
 */

export type DisclaimerVariant = "inline" | "box";

const LEAD = "No es asesoramiento financiero.";
const BODY = "Te mostramos datos de IOL para que decidas vos; nada se ejecuta sin tu confirmación.";

export function Disclaimer({ className = "", variant = "inline" }: { className?: string; variant?: DisclaimerVariant }) {
  if (variant === "box") {
    return (
      <div role="note" className={`rounded-lg border border-warn/25 bg-warn-soft px-4 py-3 text-sm leading-relaxed text-ink ${className}`}>
        <p>
          <strong className="font-semibold text-warn">{LEAD}</strong> {BODY}
        </p>
      </div>
    );
  }

  return (
    <p className={`text-xs leading-relaxed text-muted ${className}`}>
      <strong className="font-semibold">{LEAD}</strong> {BODY}
    </p>
  );
}
