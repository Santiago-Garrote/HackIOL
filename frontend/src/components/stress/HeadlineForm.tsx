"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui";

export const EXAMPLE_HEADLINES = [
  "Argentina cierra un acuerdo con el FMI",
  "Se complica el pago de la deuda en dólares",
  "YPF anuncia un récord de producción en Vaca Muerta",
  "Se adelantan las elecciones y gana la oposición",
  "Se dispara el dólar",
  "Messi presidente",
];

/** Campo del titular, con ejemplos que se pueden tocar para probar enseguida. */
export function HeadlineForm({
  loading,
  onSubmit,
  initialHeadline = "",
}: {
  loading: boolean;
  onSubmit: (headline: string) => void;
  initialHeadline?: string;
}) {
  const [headline, setHeadline] = useState(initialHeadline);
  const inputId = useId();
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
            maxLength={200}
            autoComplete="off"
            className="min-w-0 flex-1 rounded-full border border-line bg-surface px-5 py-3 text-base text-ink placeholder:text-muted/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <Button type="submit" disabled={!trimmed || loading} className="py-3 sm:px-6">
            {loading ? "Buscando…" : "Ver qué pasaría"}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted">O probá con:</p>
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
