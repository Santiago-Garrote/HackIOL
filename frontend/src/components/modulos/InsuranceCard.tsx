"use client";

import { useState } from "react";
import { modulesApi } from "@/lib/api/modules";
import type { Option } from "@/lib/contracts";
import { formatARS, formatChange } from "@/lib/format";
import { insuranceOption, insuranceTraceRequest, suggestProtectivePut, type PutSuggestion } from "@/lib/modules/insurance";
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
  | { status: "error"; error: unknown }
  | { status: "done"; suggestion: PutSuggestion; option: Option };

/**
 * Seguro con opciones (#94): un put de protección para tu posición en GGAL. Solo para
 * perfil agresivo (la política de perfil lo vuelve a chequear antes de validar).
 */
export function InsuranceCard({ position, today }: { position: Position | undefined; today: string }) {
  const { profile } = useProfile();
  const [state, setState] = useState<State>({ status: "idle" });
  const allowed = profile === "agresivo";

  async function suggest() {
    if (!position) return;
    setState({ status: "loading" });
    try {
      const puts = await modulesApi.getPuts(position.symbol);
      const suggestion = suggestProtectivePut(position, puts, today);
      if (!suggestion) return setState({ status: "none" });
      const { traceId } = await modulesApi.recordDecision(insuranceTraceRequest(position, suggestion, profile));
      setState({ status: "done", suggestion, option: insuranceOption(suggestion, traceId) });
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

      {!position && <p className="text-sm text-muted">No tenés GGAL en cartera: no hay nada que asegurar.</p>}
      {position && !allowed && (
        <p className="rounded-xl bg-canvas px-4 py-3 text-sm">
          Tu perfil {profile} no permite opciones. Si querés asegurar tus {position.quantity} GGAL con un put, cambiá tu perfil a
          agresivo.
        </p>
      )}
      {position && allowed && state.status !== "done" && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm">
            Tenés <strong>{position.quantity} GGAL</strong> a {formatARS(position.price)} ({formatARS(position.price * position.quantity)}).
          </span>
          <Button onClick={suggest} disabled={state.status === "loading"}>
            {state.status === "loading" ? "Mirando la cadena de opciones…" : "Asegurar mi GGAL"}
          </Button>
        </div>
      )}
      {state.status === "none" && (
        <p className="text-sm text-muted">No encontramos un put con precio que venza en 30 días o más, o tenés menos de 100 acciones.</p>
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
            Pase lo que pase con GGAL hasta el {day(state.suggestion.put.expiration)}, lo máximo que perdés es{" "}
            <strong className="tabular">{formatARS(state.suggestion.maxLoss)}</strong>, prima incluida.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <ExecuteButton option={state.option} />
          </div>
          <TraceDisclosure traceId={state.option.traceId} label="Ver por qué este put" />
        </div>
      )}
      <p className="text-xs text-muted">
        Datos de <code>get_options_chain</code> (precios reales del simulador). Cada contrato cubre 100 acciones.
      </p>
    </Card>
  );
}
