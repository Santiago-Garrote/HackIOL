"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { Balance } from "@/lib/contracts";
import { formatARS, formatUSD } from "@/lib/format";
import { Card, ErrorNote, Spinner } from "@/components/ui";

export default function Home() {
  const [balance, setBalance] = useState<Balance | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api.getBalance().then(setBalance, setError);
  }, []);

  return (
    <div className="flex flex-col gap-8">
      <section>
        <h1 className="text-3xl font-bold tracking-tight text-navy sm:text-4xl">Hola. ¿Qué querés hacer con tu plata hoy?</h1>
        <p className="mt-2 max-w-2xl text-muted">
          Te mostramos dónde rinde más y qué le pasaría ante una noticia, con datos reales de IOL. Vos decidís; nada se
          ejecuta sin tu confirmación.
        </p>
      </section>

      <Card className="flex flex-wrap items-center gap-8">
        <div>
          <p className="text-sm text-muted">Disponible en pesos</p>
          <p className="tabular text-2xl font-bold">{balance ? formatARS(balance.ars) : "—"}</p>
        </div>
        <div>
          <p className="text-sm text-muted">Disponible en dólares</p>
          <p className="tabular text-2xl font-bold">{balance ? formatUSD(balance.usd) : "—"}</p>
        </div>
        {!balance && !error && <Spinner label="Consultando tu saldo…" />}
        {error != null && <ErrorNote error={error} />}
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Link href="/recomendador" className="group">
          <Card className="h-full transition-shadow group-hover:shadow-md">
            <p className="text-sm font-semibold text-primary">Recomendador</p>
            <h2 className="mt-1 text-xl font-bold">¿Dónde pongo mi plata?</h2>
            <p className="mt-2 text-muted">“Tengo $1.000.000 para 30 días”. Comparamos caución, LECAPs y dólar MEP, netos de comisiones.</p>
          </Card>
        </Link>
        <Link href="/stress" className="group">
          <Card className="h-full transition-shadow group-hover:shadow-md">
            <p className="text-sm font-semibold text-primary">Stress test</p>
            <h2 className="mt-1 text-xl font-bold">¿Y si pasa esto?</h2>
            <p className="mt-2 text-muted">Escribí un titular y te mostramos qué le pasó a cada activo en la crisis argentina más parecida.</p>
          </Card>
        </Link>
      </div>
    </div>
  );
}
