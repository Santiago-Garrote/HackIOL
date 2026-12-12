"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/client";
import { getReferenceRates } from "@/lib/api/reference";
import { clearLocalRules, readLocalRules } from "@/lib/localRules";
import type { Balance, Option, Profile } from "@/lib/contracts";
import { formatARS, formatUSD } from "@/lib/format";
import {
  evaluateRule,
  newRule,
  RULE_TEMPLATES,
  ruleLabel,
  type RuleEvaluation,
  type RuleTemplate,
  type StandingRule,
} from "@/lib/rules";
import { useProfile } from "@/components/profile/ProfileProvider";
import { Disclaimer } from "@/components/Disclaimer";
import { ExecuteButton } from "@/components/execute/ExecuteButton";
import { TraceDisclosure } from "@/components/trace/TraceDisclosure";
import { Badge, Button, Card, ErrorNote, Spinner } from "@/components/ui";
import { RuleForm } from "./RuleForm";

/** Resultado de revisar una regla. Si se activó, `option` es la propuesta ya enlazada a su traza. */
interface RuleResult {
  evaluation: RuleEvaluation;
  option?: Option;
  error?: unknown;
  /** El usuario confirmó la propuesta y la orden salió. */
  executed?: boolean;
}

type CheckState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "done"; balance: Balance; results: Record<string, RuleResult> };

/**
 * Reglas guardadas en el backend. La primera vez, si el backend no tiene
 * ninguna y este navegador sí (de antes), se suben y se borran de localStorage.
 */
async function loadRules(): Promise<StandingRule[]> {
  const saved = await api.getRules();
  if (saved.length > 0) return saved;
  const local = readLocalRules();
  if (local.length === 0) return saved;
  const migrated = await api.saveRules(local);
  clearLocalRules();
  return migrated;
}

/** Revisa cada regla contra el saldo. Las que se activan abren su traza (disparador = la regla). */
async function runCheck(rules: StandingRule[], profile: Profile): Promise<{ balance: Balance; results: Record<string, RuleResult> }> {
  const [balance, ref] = await Promise.all([api.getBalance(), getReferenceRates()]);
  const results: Record<string, RuleResult> = {};
  for (const rule of rules) {
    const evaluation = evaluateRule(rule, balance, ref);
    if (!evaluation.fired) {
      results[rule.id] = { evaluation };
      continue;
    }
    try {
      const { traceId } = await api.fireRule({
        rule: { id: rule.id, name: ruleLabel(rule), description: RULE_TEMPLATES[rule.template].describe(rule.keepArs) },
        profile,
        balance,
        steps: evaluation.steps,
        proposal: evaluation.proposal,
      });
      results[rule.id] = { evaluation, option: { ...evaluation.proposal, traceId } };
    } catch (error) {
      results[rule.id] = { evaluation, error };
    }
  }
  return { balance, results };
}

/**
 * Reglas permanentes (#93): el usuario deja reglas armadas ("mantené el efectivo
 * ocioso en caución") y la app las revisa contra el saldo. Cuando una se activa,
 * propone la operación; ejecutarla pasa por validar → confirmar como cualquier otra.
 */
export function RulesView() {
  const { profile } = useProfile();
  const [rules, setRules] = useState<StandingRule[]>([]);
  const [check, setCheck] = useState<CheckState>({ status: "idle" });
  // Si se pide otra revisión antes de que vuelva la anterior, gana la última.
  const lastCheck = useRef(0);

  async function review(list: StandingRule[]) {
    const id = ++lastCheck.current;
    if (list.length === 0) {
      setCheck({ status: "idle" });
      return;
    }
    setCheck({ status: "loading" });
    try {
      const { balance, results } = await runCheck(list, profile);
      if (id === lastCheck.current) setCheck({ status: "done", balance, results });
    } catch (error) {
      if (id === lastCheck.current) setCheck({ status: "error", error });
    }
  }

  const [storeError, setStoreError] = useState<unknown>(null);

  // Se leen después de montar: localStorage y el backend solo existen en el navegador.
  useEffect(() => {
    let cancelled = false;
    loadRules().then(
      (saved) => {
        if (cancelled || saved.length === 0) return;
        setRules(saved);
        void review(saved);
      },
      (error: unknown) => {
        if (!cancelled) setStoreError(error);
      },
    );
    return () => {
      cancelled = true;
    };
    // Solo al montar: después se revisa con el botón o al cambiar las reglas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function update(next: StandingRule[]) {
    setRules(next);
    setStoreError(null);
    api.saveRules(next).catch((error: unknown) => setStoreError(error));
    void review(next);
  }

  const create = (template: RuleTemplate, keepArs: number) => update([...rules, newRule(template, keepArs)]);
  const toggle = (id: string) => update(rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
  const remove = (id: string) => update(rules.filter((r) => r.id !== id));
  const markExecuted = (id: string) =>
    setCheck((c) => (c.status === "done" && c.results[id] ? { ...c, results: { ...c.results, [id]: { ...c.results[id], executed: true } } } : c));

  return (
    <div className="flex flex-col gap-8">
      <section>
        <p className="text-sm font-semibold text-primary">Auto inversor</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-navy sm:text-4xl">Reglas</h1>
        <p className="mt-2 max-w-2xl text-muted">
          Dejá reglas armadas y las revisamos contra tu saldo de IOL. Cuando una se activa, te proponemos la operación: IOL la
          valida, vos ves costos y riesgos, y recién se ejecuta cuando confirmás. Una regla nunca opera sola.
        </p>
      </section>

      <Card>
        <h2 className="mb-4 text-xl font-bold text-navy">Nueva regla</h2>
        <RuleForm onCreate={create} />
      </Card>

      <section aria-live="polite" aria-busy={check.status === "loading"} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-navy">Tus reglas</h2>
          {rules.length > 0 && (
            <Button variant="secondary" onClick={() => void review(rules)} disabled={check.status === "loading"}>
              Revisar ahora
            </Button>
          )}
        </div>

        {check.status === "done" && (
          <p className="text-sm text-muted">
            Saldo revisado: <span className="tabular font-semibold text-ink">{formatARS(check.balance.ars)}</span> y{" "}
            <span className="tabular font-semibold text-ink">{formatUSD(check.balance.usd)}</span> disponibles.
          </p>
        )}
        {check.status === "loading" && <Spinner label="Revisando tus reglas contra el saldo…" />}
        {check.status === "error" && <ErrorNote error={check.error} />}
        {storeError !== null && <ErrorNote error={storeError} />}

        {rules.length === 0 ? (
          <p className="text-muted">Todavía no tenés reglas. Creá una arriba.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {rules.map((rule) => (
              <li key={rule.id}>
                <RuleCard
                  rule={rule}
                  result={check.status === "done" ? check.results[rule.id] : undefined}
                  onToggle={() => toggle(rule.id)}
                  onRemove={() => remove(rule.id)}
                  onExecuted={() => markExecuted(rule.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function RuleCard({
  rule,
  result,
  onToggle,
  onRemove,
  onExecuted,
}: {
  rule: StandingRule;
  result?: RuleResult;
  onToggle: () => void;
  onRemove: () => void;
  /** La propuesta se confirmó y se ejecutó. */
  onExecuted: () => void;
}) {
  const info = RULE_TEMPLATES[rule.template];
  const fired = result?.evaluation.fired === true;

  return (
    <Card className={fired ? "border-primary" : ""}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-navy">{info.title}</h3>
            {!rule.enabled ? <Badge>Pausada</Badge> : fired ? <Badge tone="info">Se activó</Badge> : <Badge tone="gain">Activa</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted">{info.describe(rule.keepArs)}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onToggle}>
            {rule.enabled ? "Pausar" : "Activar"}
          </Button>
          <Button variant="ghost" onClick={onRemove} aria-label={`Borrar la regla ${ruleLabel(rule)}`}>
            Borrar
          </Button>
        </div>
      </div>

      {result && !result.evaluation.fired && <p className="mt-4 text-sm text-ink">{result.evaluation.reason}</p>}

      {result?.evaluation.fired && (
        <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-primary-soft px-5 py-4">
          <p className="font-semibold text-primary-dark">{result.evaluation.reason}</p>
          {result.option && result.executed ? (
            <>
              <p className="text-sm text-ink">
                <strong>Listo:</strong> confirmaste «{result.option.title}» y la orden salió. Tocá «Revisar ahora» para
                volver a mirar tu saldo.
              </p>
              <TraceDisclosure traceId={result.option.traceId} label="Ver por qué se activó" />
            </>
          ) : result.option ? (
            <>
              <p className="text-sm text-ink">
                Propuesta: <strong>{result.option.title}</strong>. Antes de ejecutar, IOL la valida y vos revisás costos y riesgos.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Disclaimer className="sm:mr-auto" />
                <ExecuteButton option={result.option} onDone={onExecuted} />
              </div>
              <TraceDisclosure traceId={result.option.traceId} label="Ver por qué se activó" />
            </>
          ) : (
            result.error != null && <ErrorNote error={result.error} />
          )}
        </div>
      )}
    </Card>
  );
}
