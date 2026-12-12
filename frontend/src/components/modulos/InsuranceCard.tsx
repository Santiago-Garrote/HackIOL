"use client";

import { useState } from "react";
import { modulesApi } from "@/lib/api/modules";
import { getReferenceRates } from "@/lib/api/reference";
import type { Option } from "@/lib/contracts";
import { formatARS, formatChange } from "@/lib/format";
import {
  insuranceOption,
  insuranceTraceRequest,
  MIN_DAYS,
  suggestProtectivePut,
  type PutSuggestion,
} from "@/lib/modules/insurance";
import type { Position } from "@/lib/modules/types";
import { useProfile } from "@/components/profile/ProfileProvider";
import { ExecuteButton } from "@/components/execute/ExecuteButton";
import { TraceDisclosure } from "@/components/trace/TraceDisclosure";
import { Badge, Button, Card, ErrorNote } from "@/components/ui";

const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "none" }
  /** IOL no informó cuántas acciones cubre un contrato: sin eso no hay prima que calcular. */
  | { status: "noLot"; put: string }
  /** La tenencia no llega a un contrato del tamaño que informa IOL. */
  | { status: "small"; contractSize: number }
  | { status: "error"; error: unknown }
  | { status: "done"; suggestion: PutSuggestion; option: Option };

/**
 * Seguro con opciones (#94): un put de protección para una de tus acciones. Solo para
 * perfil agresivo (la política de perfil lo vuelve a chequear antes de validar).
 */
export function InsuranceCard({ positions, today }: { positions: Position[]; today: string }) {
  const { profile } = useProfile();
  const [state, setState] = useState<State>({ status: "idle" });
  // Cuántas acciones cubre un contrato lo informa IOL al pedir el seguro, junto con la cadena de puts.
  const eligible = positions.filter((p) => p.quantity > 0);
  const [symbol, setSymbol] = useState<string | null>(null);
  const position = eligible.find((p) => p.symbol === symbol) ?? eligible.find((p) => p.symbol === "GGAL") ?? eligible[0];
  const allowed = profile === "agresivo";

  async function suggest() {
    if (!position) return;
    setState({ status: "loading" });
    try {
      const [puts, ref] = await Promise.all([modulesApi.getPuts(position.symbol), getReferenceRates()]);
      const priced = puts.find((p) => p.ask !== null && p.ask > 0);
      if (!priced) return setState({ status: "none" });
      // Los puts de una misma serie tienen el mismo tamaño de contrato: alcanza con preguntar por uno.
      const contractSize = await modulesApi.getContractSize(priced.symbol);
      if (contractSize === null) return setState({ status: "noLot", put: priced.symbol });
      if (position.quantity < contractSize) return setState({ status: "small", contractSize });
      const suggestion = suggestProtectivePut(position, puts, today, contractSize);
      if (!suggestion) return setState({ status: "none" });
      const { traceId } = await modulesApi.recordDecision(insuranceTraceRequest(position, suggestion, profile));
      setState({ status: "done", suggestion, option: insuranceOption(suggestion, traceId, ref.orderFeeRate) });
    } catch (error) {
      setState({ status: "error", error });
    }
  }

  return (
    <Card className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-bold text-navy">Seguro con opciones</h2>
          <Badge tone="warn">Solo perfil agresivo</Badge>
        </div>
        <p className="text-sm text-muted">
          Un put es como un seguro: pagás una prima y te asegurás poder vender tus acciones a un precio mínimo hasta una fecha.
          Solo compramos puts para proteger algo que ya tenés, nunca vendemos opciones.
        </p>
      </header>

      {!position && (
        <p className="text-sm text-muted">
          No tenés acciones en la cartera: no hay nada que asegurar.
        </p>
      )}
      {position && !allowed && (
        <p className="rounded-xl bg-canvas px-4 py-3 text-sm">
          Tu perfil {profile} no permite opciones. Si querés asegurar tus {position.quantity} {position.symbol} con un put, cambiá tu perfil a
          agresivo.
        </p>
      )}
      {position && allowed && state.status !== "done" && (
        <div className="flex flex-wrap items-center gap-3">
          {eligible.length > 1 && (
            <label className="text-sm">
              <span className="sr-only">Acción a asegurar</span>
              <select
                value={position.symbol}
                onChange={(e) => {
                  setSymbol(e.target.value);
                  setState({ status: "idle" });
                }}
                className="rounded-lg border border-line bg-surface px-2 py-1.5"
              >
                {eligible.map((p) => (
                  <option key={p.symbol} value={p.symbol}>
                    {p.symbol}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="text-sm">
            Tenés <strong>{position.quantity} {position.symbol}</strong> a {formatARS(position.price)} ({formatARS(position.price * position.quantity)}).
          </span>
          <Button onClick={suggest} disabled={state.status === "loading"}>
            {state.status === "loading" ? "Mirando la cadena de opciones…" : `Asegurar mi ${position.symbol}`}
          </Button>
        </div>
      )}
      {state.status === "none" && (
        <p className="text-sm text-muted">No encontramos un put de {position?.symbol} con precio que venza en {MIN_DAYS} días o más (IOL no devolvió opciones
          para esa acción o ninguna tiene precio).</p>
      )}
      {state.status === "noLot" && (
        <p className="text-sm text-muted">
          IOL no informó cuántas acciones cubre cada contrato de {state.put}: sin ese dato no podemos calcular la prima. Probá de
          nuevo en un rato.
        </p>
      )}
      {state.status === "small" && position && (
        <p className="text-sm text-muted">
          Según IOL, cada contrato de opciones de {position.symbol} cubre {state.contractSize} acciones y tenés {position.quantity}: no
          llegás a un contrato entero.
        </p>
      )}
      {state.status === "error" && <ErrorNote error={state.error} />}
      {state.status === "done" && position && (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-2 gap-4 rounded-2xl bg-canvas px-5 py-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-muted">Put</dt>
              <dd className="font-semibold">{state.suggestion.put.symbol}</dd>
            </div>
            <div>
              <dt className="text-muted">Precio mínimo asegurado</dt>
              <dd className="tabular font-semibold">
                {formatARS(state.suggestion.put.strike)} ({formatChange(state.suggestion.put.strike / position.price - 1)})
              </dd>
            </div>
            <div>
              <dt className="text-muted">Prima</dt>
              <dd className="tabular font-semibold">{formatARS(state.suggestion.premium)}</dd>
            </div>
            <div>
              <dt className="text-muted">Hasta el</dt>
              <dd className="tabular font-semibold">{day(state.suggestion.put.expiration)}</dd>
            </div>
          </dl>
          <p className="text-sm">
            Pase lo que pase con {position.symbol} hasta el {day(state.suggestion.put.expiration)}, lo máximo que perdés es{" "}
            <strong className="tabular">{formatARS(state.suggestion.maxLoss)}</strong>, prima incluida.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <ExecuteButton option={state.option} />
          </div>
          <TraceDisclosure traceId={state.option.traceId} label="Ver por qué este put" />
        </div>
      )}
      <p className="text-xs text-muted">
        Puts de <code>get_options_chain</code>; acciones por contrato de <code>get_asset_quote</code> (IOL). La comisión exacta la
        informa IOL al validar.
      </p>
    </Card>
  );
}
