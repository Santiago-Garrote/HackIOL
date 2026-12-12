"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui";

export const EXAMPLE_HEADLINES = [
  "Se adelantan las elecciones y gana la oposición",
  "El BCRA levanta el cepo",
  "Se dispara el dólar",
  "Messi presidente",
];

/** Campo del titular, con ejemplos que se pueden tocar para probar enseguida. */
export function HeadlineForm({ loading, onSubmit }: { loading: boolean; onSubmit: (headline: string) => void }) {
  const [headline, setHeadline] = useState("");
  const inputId = useId();
  const hintId = useId();
  const trimmed = headline.trim();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (trimmed && !loading) onSubmit(trimmed);
  }

  function pickExample(example: string) {
    setHeadline(example);
    if (!loading) onSubmit(example);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-sm font-semibold text-ink">
          Escribí un titular, real o inventado
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            id={inputId}
            type="text"
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            placeholder="Ej.: Se adelantan las elecciones y gana la oposición"
            aria-describedby={hintId}
            maxLength={200}
            autoComplete="off"
            className="min-w-0 flex-1 rounded-full border border-line bg-surface px-5 py-3 text-base text-ink placeholder:text-muted/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <Button type="submit" disabled={!trimmed || loading} className="py-3 sm:px-6">
            {loading ? "Buscando…" : "Ver qué pasaría"}
          </Button>
        </div>
        <p id={hintId} className="text-sm text-muted">
          Lo comparamos con crisis argentinas reales y te mostramos qué le pasó a tu cartera en la más parecida.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted">O probá con uno de estos:</p>
        <ul className="flex flex-wrap gap-2">
          {EXAMPLE_HEADLINES.map((example) => (
            <li key={example}>
              <button
                type="button"
                onClick={() => pickExample(example)}
                disabled={loading}
                className="rounded-full border border-line bg-canvas px-3.5 py-1.5 text-sm text-ink transition-colors hover:border-primary hover:bg-primary-soft hover:text-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                “{example}”
              </button>
            </li>
          ))}
        </ul>
      </div>
    </form>
  );
}
