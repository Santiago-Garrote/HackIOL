"use client";

import { useState } from "react";
import { modulesApi } from "@/lib/api/modules";
import type { Option } from "@/lib/contracts";
import { formatARS, formatChange } from "@/lib/format";
import {
  applyShock,
  evaluateGuardian,
  guardianSellOption,
  guardianTraceRequest,
  TRIGGER_LABEL,
  type GuardianAlert,
  type GuardianRule,
} from "@/lib/modules/guardian";
import type { Position } from "@/lib/modules/types";
import { useProfile } from "@/components/profile/ProfileProvider";
import { ExecuteButton } from "@/components/execute/ExecuteButton";
import { TraceDisclosure } from "@/components/trace/TraceDisclosure";
import { Badge, Button, Card, Delta, ErrorNote } from "@/components/ui";

/** Movimientos simulados para la demo: el simulador casi no se mueve en un día. */
const SHOCKS = [
  { value: 0, label: "Precios de hoy" },
  { value: -0.12, label: "Simular caída de 12 %" },
  { value: 0.25, label: "Simular suba de 25 %" },
];

const DEFAULT_SL = 10;
const DEFAULT_TP = 20;

type Proposal = { alert: GuardianAlert; option: Option } | { alert: GuardianAlert; error: unknown };

/**
 * Guardián SL/TP (#94): umbrales por tenencia, revisión contra los precios y, si una
 * regla salta, una venta propuesta que pasa por validar → confirmar. Nunca ejecuta solo.
 */
export function GuardianCard({ positions }: { positions: Position[] }) {
  const { profile } = useProfile();
  const [thresholds, setThresholds] = useState<Record<string, { sl: string; tp: string }>>(() =>
    Object.fromEntries(positions.map((p) => [p.symbol, { sl: String(DEFAULT_SL), tp: String(DEFAULT_TP) }])),
  );
  const [shock, setShock] = useState(0);
  const [alerts, setAlerts] = useState<GuardianAlert[] | null>(null);
  const [proposals, setProposals] = useState<Record<string, Proposal>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const rules: GuardianRule[] = positions.map((p) => ({
    symbol: p.symbol,
    stopLossPct: Number(thresholds[p.symbol]?.sl || 0) / 100,
    takeProfitPct: Number(thresholds[p.symbol]?.tp || 0) / 100,
  }));
  const priced = applyShock(positions, shock);

  function review() {
    setAlerts(evaluateGuardian(priced, rules));
    setProposals({});
  }

  async function propose(alert: GuardianAlert) {
    const position = priced.find((p) => p.symbol === alert.symbol);
    const rule = rules.find((r) => r.symbol === alert.symbol);
    if (!position || !rule) return;
    setBusy(alert.symbol);
    try {
      const { traceId } = await modulesApi.recordDecision(guardianTraceRequest(alert, position, rule, profile));
      setProposals((p) => ({ ...p, [alert.symbol]: { alert, option: guardianSellOption(alert, position, traceId) } }));
    } catch (error) {
      setProposals((p) => ({ ...p, [alert.symbol]: { alert, error } }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h2 className="text-xl font-bold text-navy">Guardián de stop-loss y take-profit</h2>
        <p className="text-sm text-muted">
          Poné cuánto estás dispuesto a perder o cuánto querés ganar en cada acción, contra tu precio de compra. Si una regla
          salta, te proponemos vender. Nada se vende sin tu confirmación.
        </p>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-2 font-medium">Activo</th>
              <th className="py-2 text-right font-medium">Precio</th>
              <th className="py-2 text-right font-medium">vs. compra</th>
              <th className="py-2 text-right font-medium">Stop-loss %</th>
              <th className="py-2 text-right font-medium">Take-profit %</th>
            </tr>
          </thead>
          <tbody>
            {priced.map((p) => {
              const change = p.price / p.averageEntryPrice - 1;
              const t = thresholds[p.symbol] ?? { sl: "", tp: "" };
              const set = (key: "sl" | "tp", value: string) =>
                setThresholds((prev) => ({ ...prev, [p.symbol]: { ...t, [key]: value } }));
              return (
                <tr key={p.symbol} className="border-b border-line/60">
                  <td className="py-2">
                    <span className="font-semibold text-navy">{p.symbol}</span>{" "}
                    <span className="text-muted">· {p.quantity} u.</span>
                  </td>
                  <td className="tabular py-2 text-right">{formatARS(p.price)}</td>
                  <td className="py-2 text-right">
                    <Delta value={change}>{formatChange(change)}</Delta>
                  </td>
                  <td className="py-2 text-right">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      inputMode="decimal"
                      aria-label={`Stop-loss de ${p.symbol} en %`}
                      value={t.sl}
                      onChange={(e) => set("sl", e.target.value)}
                      className="tabular w-20 rounded-lg border border-line px-2 py-1 text-right"
                    />
                  </td>
                  <td className="py-2 text-right">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      inputMode="decimal"
                      aria-label={`Take-profit de ${p.symbol} en %`}
                      value={t.tp}
                      onChange={(e) => set("tp", e.target.value)}
                      className="tabular w-20 rounded-lg border border-line px-2 py-1 text-right"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">Precios</span>
          <select
            value={shock}
            onChange={(e) => {
              setShock(Number(e.target.value));
              setAlerts(null);
            }}
            className="rounded-lg border border-line bg-surface px-2 py-1.5"
          >
            {SHOCKS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <Button onClick={review}>Revisar mis reglas</Button>
      </div>
      {shock !== 0 && (
        <p className="text-xs text-warn">Simulación: los precios de arriba están movidos a mano para mostrar cómo salta una regla.</p>
      )}

      <section aria-live="polite" className="flex flex-col gap-3">
        {alerts?.length === 0 && <p className="text-sm text-muted">Ninguna regla saltó. Tus posiciones están dentro de los umbrales.</p>}
        {alerts?.map((alert) => {
          const proposal = proposals[alert.symbol];
          return (
            <div key={alert.symbol} className="flex flex-col gap-3 rounded-2xl border border-line bg-canvas px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={alert.trigger === "stop_loss" ? "loss" : "gain"}>{TRIGGER_LABEL[alert.trigger]}</Badge>
                <span className="font-semibold text-navy">{alert.symbol}</span>
                <span className="text-sm text-muted">
                  <Delta value={alert.changePct}>{formatChange(alert.changePct)}</Delta> contra tu compra · umbral{" "}
                  {formatARS(alert.triggerPrice)} · vender todo ≈ {formatARS(alert.proceeds)}
                </span>
              </div>
              {!proposal && (
                <Button variant="secondary" className="self-start" disabled={busy === alert.symbol} onClick={() => propose(alert)}>
                  {busy === alert.symbol ? "Armando la propuesta…" : "Ver la venta propuesta"}
                </Button>
              )}
              {proposal && "error" in proposal && <ErrorNote error={proposal.error} />}
              {proposal && "option" in proposal && (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm">{proposal.option.title}</span>
                    <ExecuteButton option={proposal.option} />
                  </div>
                  <TraceDisclosure traceId={proposal.option.traceId} label="Ver por qué lo proponemos" />
                </div>
              )}
            </div>
          );
        })}
      </section>
      <p className="text-xs text-muted">
        En IOL en vivo, la misma regla se puede dejar armada con <code>create_stop_loss_or_take_profit</code> (venta a mercado
        cuando el precio cruza el umbral).
      </p>
    </Card>
  );
}
