"use client";

import { useId, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui";

export const EXAMPLES = [
  "Tengo $1.000.000 para 30 días",
  "Tengo 500 mil para 2 meses",
  "Quiero pasar $2.000.000 a dólares",
];

/** Caja donde el usuario cuenta, en sus palabras, qué quiere hacer con la plata. */
export function IntentForm({
  text,
  onTextChange,
  onSubmit,
  loading,
}: {
  text: string;
  onTextChange: (text: string) => void;
  onSubmit: (text: string) => void;
  loading: boolean;
}) {
  const inputId = useId();
  const hintId = useId();
  const canSubmit = text.trim().length > 0 && !loading;

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (canSubmit) onSubmit(text.trim());
  }

  // Enter manda; Shift+Enter hace un salto de línea.
  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSubmit) onSubmit(text.trim());
    }
  }

  function pickExample(example: string) {
    onTextChange(example);
    if (!loading) onSubmit(example);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-base font-semibold text-ink">
          Contanos cuánta plata tenés y por cuánto tiempo
        </label>
        <textarea
          id={inputId}
          name="intent"
          rows={2}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          onKeyDown={handleKeyDown}
          aria-describedby={hintId}
          placeholder="Por ejemplo: Tengo $1.000.000 para 30 días"
          className="w-full resize-none rounded-2xl border border-line bg-surface px-4 py-3 text-lg text-ink shadow-inner placeholder:text-muted/70 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary-soft"
        />
        <p id={hintId} className="text-sm text-muted">
          Escribilo como se lo dirías a un amigo. Comparamos caución, LECAPs y dólar MEP con precios de IOL.
        </p>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-muted">O probá con un ejemplo:</p>
          <ul className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <li key={example}>
                <button
                  type="button"
                  onClick={() => pickExample(example)}
                  disabled={loading}
                  className="rounded-full border border-line bg-canvas px-3 py-1.5 text-sm text-ink transition-colors hover:border-primary hover:bg-primary-soft hover:text-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {example}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <Button type="submit" disabled={!canSubmit} className="shrink-0 px-6 py-3 text-base">
          {loading ? "Comparando…" : "Ver opciones"}
        </Button>
      </div>
    </form>
  );
}
