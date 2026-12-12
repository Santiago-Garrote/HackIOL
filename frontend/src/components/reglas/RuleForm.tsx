"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui";
import { RULE_TEMPLATES, type RuleTemplate } from "@/lib/rules";

const TEMPLATES = Object.values(RULE_TEMPLATES);

/** Crear una regla a partir de una plantilla: elegís qué hacer y cuánto dejar disponible. */
export function RuleForm({ onCreate }: { onCreate: (template: RuleTemplate, keepArs: number) => void }) {
  const [template, setTemplate] = useState<RuleTemplate>("caucion_ociosa");
  const [keep, setKeep] = useState(String(RULE_TEMPLATES.caucion_ociosa.defaultKeepArs));
  const amountId = useId();
  const hintId = useId();
  const keepArs = Number(keep);
  const valid = keep.trim() !== "" && Number.isFinite(keepArs) && keepArs >= 0;

  function pick(t: RuleTemplate) {
    setTemplate(t);
    setKeep(String(RULE_TEMPLATES[t].defaultKeepArs));
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (valid) onCreate(template, keepArs);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-base font-semibold text-ink">¿Qué querés que vigile?</legend>
        {TEMPLATES.map((t) => (
          <label
            key={t.template}
            className={`flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3 transition-colors ${
              template === t.template ? "border-primary bg-primary-soft" : "border-line hover:bg-canvas"
            }`}
          >
            <input
              type="radio"
              name="template"
              value={t.template}
              checked={template === t.template}
              onChange={() => pick(t.template)}
              className="mt-1 accent-[var(--color-primary)]"
            />
            <span>
              <span className="block font-semibold text-navy">{t.title}</span>
              <span className="block text-sm text-muted">{t.describe(valid ? keepArs : t.defaultKeepArs)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <label htmlFor={amountId} className="text-base font-semibold text-ink">
            Pesos que querés dejar siempre disponibles
          </label>
          <div className="flex items-center gap-2">
            <span className="text-lg text-muted" aria-hidden>
              $
            </span>
            <input
              id={amountId}
              type="number"
              inputMode="numeric"
              min={0}
              step={100_000}
              value={keep}
              onChange={(e) => setKeep(e.target.value)}
              aria-describedby={hintId}
              aria-invalid={!valid}
              className="tabular w-48 rounded-2xl border border-line bg-surface px-4 py-2.5 text-lg text-ink shadow-inner focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary-soft"
            />
          </div>
          <p id={hintId} className="text-sm text-muted">
            Lo que pase de este monto es lo que la regla propone mover.
          </p>
        </div>
        <Button type="submit" disabled={!valid}>
          Crear regla
        </Button>
      </div>
    </form>
  );
}
