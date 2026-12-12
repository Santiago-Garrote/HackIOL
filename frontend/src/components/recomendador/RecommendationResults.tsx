"use client";

import { useEffect, useRef } from "react";
import type { Profile, RecommendResponse } from "@/lib/contracts";
import { formatMoney } from "@/lib/format";
import { Disclaimer } from "@/components/Disclaimer";
import { TraceDisclosure } from "@/components/trace/TraceDisclosure";
import { OptionCard } from "./OptionCard";
import { formatAsOf, formatDays, formatDollarQuote } from "./format";

/** Resumen de lo que entendimos y el ranking de opciones. */
export function RecommendationResults({ result, profile }: { result: RecommendResponse; profile: Profile }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Al llegar resultados nuevos, llevamos el foco (y la vista, en el celular) al título.
  useEffect(() => {
    headingRef.current?.focus();
  }, [result]);

  const { intent, options } = result;

  return (
    <section aria-labelledby="resultados" className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h2 id="resultados" ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-navy focus:outline-none">
          Tus opciones, de mejor a peor
        </h2>
        <p className="text-lg text-ink">
          Entendimos: <strong className="tabular">{formatMoney(intent.amount)}</strong> por{" "}
          <strong className="tabular">{formatDays(intent.termDays)}</strong>
          {intent.goal ? <> para {intent.goal}</> : null}, con perfil <strong>{profile}</strong>.
        </p>
        <p className="text-sm text-muted">
          Dólar MEP usado: <span className="tabular font-semibold text-ink">{formatDollarQuote(result.mep)}</span> · Datos de IOL
          del <time dateTime={result.asOf}>{formatAsOf(result.asOf)}</time>
        </p>
        <Disclaimer />
        <TraceDisclosure traceId={result.traceId} />
      </div>

      {options.length === 0 ? (
        <p className="rounded-xl bg-warn-soft px-4 py-3 text-warn">
          No encontramos opciones para ese pedido. Probá con otro monto o plazo.
        </p>
      ) : (
        <ol className="flex flex-col gap-6" aria-label="Opciones ordenadas de mejor a peor">
          {options.map((option, i) => (
            <li key={option.id}>
              <OptionCard option={option} rank={i + 1} mep={result.mep} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
