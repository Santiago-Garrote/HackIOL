"use client";

import { useEffect, useState } from "react";
import { API_MODE } from "@/lib/api/client";
import { modulesApi } from "@/lib/api/modules";
import { MOCK_TODAY } from "@/lib/api/moduleFixtures";
import type { Portfolio } from "@/lib/modules/types";
import { Disclaimer } from "@/components/Disclaimer";
import { CollectionsCard } from "@/components/modulos/CollectionsCard";
import { GuardianCard } from "@/components/modulos/GuardianCard";
import { InsuranceCard } from "@/components/modulos/InsuranceCard";
import { Card, ErrorNote, Spinner } from "@/components/ui";

/** Hoy en Buenos Aires, YYYY-MM-DD. En modo mock, la fecha de los datos de prueba. */
const today = () =>
  API_MODE === "mock" ? MOCK_TODAY : new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

/**
 * Módulos del Auto inversor (#94): guardián SL/TP, calendario de cobros y seguro con
 * opciones. Cada uno propone y deja traza; ejecutar siempre pasa por validar → confirmar.
 */
export default function ModulosPage() {
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let alive = true;
    modulesApi
      .getPortfolio()
      .then((p) => alive && setPortfolio(p))
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, []);

  const stocks = portfolio?.positions.filter((p) => p.assetType === "accion") ?? [];

  return (
    <div className="flex flex-col gap-8">
      <section>
        <p className="text-sm font-semibold text-primary">Auto inversor</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-navy sm:text-4xl">Módulos que cuidan tu cartera</h1>
        <p className="mt-2 max-w-2xl text-muted">
          Reglas de venta, los cobros que vienen y un seguro para tus acciones. Te proponemos qué hacer y por qué; vos confirmás
          cada operación.
        </p>
      </section>

      {error !== null && <ErrorNote error={error} />}
      {!portfolio && error === null && (
        <Card className="flex items-center justify-center py-10">
          <Spinner label="Trayendo tu cartera…" />
        </Card>
      )}
      {portfolio && (
        <>
          <GuardianCard positions={stocks} />
          <CollectionsCard positions={portfolio.positions} today={today()} />
          <InsuranceCard position={stocks.find((p) => p.symbol === "GGAL")} today={today()} />
        </>
      )}
      <Disclaimer />
    </div>
  );
}
