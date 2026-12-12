"use client";

import { useId, useState, type FormEvent } from "react";
import { useProfile } from "@/components/profile/ProfileProvider";
import { Disclaimer } from "@/components/Disclaimer";
import { Icon, type IconName } from "@/components/layout/Icon";
import { Badge, Button, Card } from "@/components/ui";

/**
 * Reglas del Auto inversor (#93, #94) y módulos opcionales.
 * Vista previa: todavía no hay backend que las ejecute, así que viven en el estado de la página
 * y ninguna dispara órdenes. Cuando exista, cada disparo pasa por validar → confirmar → ejecutar → traza.
 */

type Confirm = "siempre" | "auto";
interface Rule {
  id: string;
  icon: IconName;
  name: string;
  when: string;
  then: string;
  confirm: Confirm;
  active: boolean;
}

const SEED: Rule[] = [
  {
    id: "ociosa",
    icon: "vault",
    name: "Plata ociosa a caución",
    when: "Disponible en pesos > AR$ 500.000 a las 16:30",
    then: "Caución colocadora a 1 día con todo menos AR$ 100.000",
    confirm: "auto",
    active: true,
  },
  {
    id: "cobertura",
    icon: "flame",
    name: "Si el Stress test marca devaluación, cubrirme",
    when: "Un titular se parece a PASO 2019 o a la corrida de 2018",
    then: "Pasar 30% del disponible a dólar MEP, máx. US$ 1.000 por orden",
    confirm: "siempre",
    active: false,
  },
];

const TRIGGERS = ["Vence una caución mía", "Disponible en pesos supera un monto", "El Stress test marca un riesgo"];
const ACTIONS = ["Renovar al mismo plazo y monto", "Colocar a 1 día", "Pasar a dólar MEP"];

const STEPS: Record<string, string[]> = {
  "Renovar al mismo plazo y monto": ["get_caucion_rate", "validate_caucion", "place_caucion"],
  "Colocar a 1 día": ["get_caucion_rate", "validate_caucion", "place_caucion"],
  "Pasar a dólar MEP": ["get_asset_quote", "validate_order (+ DDJJ)", "place_order"],
};

export default function ReglasPage() {
  const [rules, setRules] = useState(SEED);
  const [creating, setCreating] = useState(false);

  const toggle = (id: string) => setRules((rs) => rs.map((r) => (r.id === id ? { ...r, active: !r.active } : r)));

  return (
    <div className="flex flex-col gap-5">
      <p className="flex items-start gap-2 rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">
        <Icon name="info" className="mt-0.5 size-4" />
        <span>
          <strong>Vista previa.</strong> Las reglas todavía no se ejecutan: el Auto inversor está en desarrollo. Lo que cambies acá
          se pierde al recargar.
        </span>
      </p>

      {creating ? (
        <RuleBuilder
          onCancel={() => setCreating(false)}
          onSave={(rule) => {
            setRules((rs) => [...rs, rule]);
            setCreating(false);
          }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-navy">Reglas que corren solas</h2>
              <p className="text-sm text-muted">
                Cada disparo pasa por validar → confirmar → ejecutar → registrar, igual que una operación manual.
              </p>
            </div>
            <Button onClick={() => setCreating(true)}>
              <Icon name="plus" className="size-4" />
              Nueva regla
            </Button>
          </div>

          <ul className="flex flex-col gap-3">
            {rules.map((r) => (
              <li key={r.id}>
                <RuleCard rule={r} onToggle={() => toggle(r.id)} />
              </li>
            ))}
          </ul>

          <h2 className="mt-3 text-lg font-semibold text-navy">Módulos opcionales</h2>
          <div className="grid gap-3.5 md:grid-cols-3">
            <Module icon="shield" title="Guardián SL / TP" tool="create_stop_loss_or_take_profit">
              Pone stop-loss y take-profit a cada acción que compre el Auto inversor. Por defecto: SL −8% · TP +12%.
            </Module>
            <Module icon="cal" title="Calendario de cobros" tool="get_next_corporate_events">
              Cupones, dividendos y vencimientos de tu cartera, para saber cuándo entra plata.
            </Module>
            <Module icon="umbrella" title="Seguro con opciones" tool="get_options_chain" off>
              Cubrir acciones con puts. Solo si la cadena de opciones trae griegas; si no, la alternativa es bono en dólares +
              stop-loss.
            </Module>
          </div>
        </>
      )}
    </div>
  );
}

function RuleCard({ rule, onToggle }: { rule: Rule; onToggle: () => void }) {
  const { profile } = useProfile();
  return (
    <Card className="grid grid-cols-[40px_1fr] gap-3.5 p-4 sm:grid-cols-[40px_1fr_auto]">
      <span className="grid size-10 place-items-center rounded-lg bg-primary-soft text-primary">
        <Icon name={rule.icon} />
      </span>
      <div className="flex flex-col gap-1.5">
        <h3 className="font-semibold">{rule.name}</h3>
        <p className="text-sm">
          <span className="mr-2 text-[11px] font-bold tracking-wide text-muted">CUANDO</span>
          {rule.when}
        </p>
        <p className="text-sm">
          <span className="mr-2 text-[11px] font-bold tracking-wide text-muted">ENTONCES</span>
          {rule.then}
        </p>
        <p className="text-xs text-muted">
          Confirmación:{" "}
          {rule.confirm === "auto" ? `automática si tu perfil ${profile} lo permite` : "siempre te pregunta antes de operar"}
        </p>
      </div>
      <div className="col-span-2 flex items-center gap-3 sm:col-span-1 sm:flex-col sm:items-end">
        <Badge tone={rule.active ? "gain" : "neutral"}>{rule.active ? "Activa" : "Pausada"}</Badge>
        <button type="button" onClick={onToggle} className="text-sm font-medium text-primary hover:underline">
          {rule.active ? "Pausar" : "Activar"}
        </button>
      </div>
    </Card>
  );
}

function Module({ icon, title, tool, off = false, children }: { icon: IconName; title: string; tool: string; off?: boolean; children: string }) {
  return (
    <div
      className={`flex flex-col gap-2 rounded-[var(--radius-card)] p-4 ${off ? "border border-dashed border-[#c9c9d8] bg-[#fbfbfd]" : "bg-surface shadow-[var(--shadow-card)]"}`}
    >
      <h3 className="flex items-center gap-2 font-semibold">
        <Icon name={icon} className="size-5 text-primary" />
        {title}
        {off && <Badge tone="neutral">Depende de los datos</Badge>}
      </h3>
      <p className="text-sm text-muted">{children}</p>
      <p className="mt-auto text-xs text-muted">
        Usa <code className="font-mono">{tool}</code>
      </p>
    </div>
  );
}

function RuleBuilder({ onSave, onCancel }: { onSave: (r: Rule) => void; onCancel: () => void }) {
  const id = useId();
  const { profile } = useProfile();
  const [trigger, setTrigger] = useState(TRIGGERS[0]);
  const [minRate, setMinRate] = useState("25");
  const [action, setAction] = useState(ACTIONS[0]);
  const [limit, setLimit] = useState("1000000");
  const [confirm, setConfirm] = useState<Confirm>("siempre");

  function submit(e: FormEvent) {
    e.preventDefault();
    const max = Number(limit.replace(/\D/g, ""));
    onSave({
      id: `r-${Date.now()}`,
      icon: action === "Pasar a dólar MEP" ? "coin" : "vault",
      name: `${trigger} → ${action.toLowerCase()}`,
      when: `${trigger}${minRate ? ` y la TNA del mismo plazo es mayor a ${minRate}%` : ""}`,
      then: `${action}${max ? `, máx. AR$ ${max.toLocaleString("es-AR")} por disparo` : ""}`,
      confirm,
      active: true,
    });
  }

  const field = "h-10 rounded-md border border-[#d6d6e2] bg-surface px-3 text-sm font-normal focus:border-primary focus:outline-none";

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onCancel} className="self-start text-sm font-medium text-primary hover:underline">
        ← Volver a reglas
      </button>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card className="p-5">
          <form onSubmit={submit} className="flex flex-col gap-4">
            <h2 className="text-xl font-semibold text-navy">Nueva regla</h2>
            <div className="grid items-center gap-3 sm:grid-cols-[100px_1fr]">
              <label htmlFor={`${id}-w`} className="text-[11px] font-bold tracking-wide text-muted">
                CUANDO
              </label>
              <select id={`${id}-w`} value={trigger} onChange={(e) => setTrigger(e.target.value)} className={field}>
                {TRIGGERS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <label htmlFor={`${id}-r`} className="text-[11px] font-bold tracking-wide text-muted">
                Y TNA &gt; (%)
              </label>
              <input id={`${id}-r`} inputMode="decimal" value={minRate} onChange={(e) => setMinRate(e.target.value)} className={field} />
              <label htmlFor={`${id}-t`} className="text-[11px] font-bold tracking-wide text-muted">
                ENTONCES
              </label>
              <select id={`${id}-t`} value={action} onChange={(e) => setAction(e.target.value)} className={field}>
                {ACTIONS.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
              <label htmlFor={`${id}-l`} className="text-[11px] font-bold tracking-wide text-muted">
                LÍMITE (AR$)
              </label>
              <input id={`${id}-l`} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} className={`tabular ${field}`} />
              <span className="text-[11px] font-bold tracking-wide text-muted">CONFIRMAR</span>
              <div role="radiogroup" aria-label="Confirmación" className="flex flex-wrap gap-2 text-sm">
                {(
                  [
                    ["siempre", "Preguntarme siempre"],
                    ["auto", "Automático si mi perfil lo permite"],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex cursor-pointer items-center gap-1.5 rounded-md border border-line px-3 py-2 has-checked:border-primary has-checked:bg-primary-soft">
                    <input type="radio" name={`${id}-c`} value={value} checked={confirm === value} onChange={() => setConfirm(value)} className="accent-primary" />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <Disclaimer />
              <Button type="submit">Guardar regla</Button>
            </div>
          </form>
        </Card>
        <Card className="flex flex-col gap-3 p-5">
          <h3 className="font-semibold">Así se va a ejecutar</h3>
          <ol className="flex flex-col gap-2 text-sm">
            <li>1. Chequea tu perfil ({profile})</li>
            {STEPS[action].map((s, i) => (
              <li key={s}>
                {i + 2}. <code className="font-mono text-[13px]">{s}</code>
                {i === 1 && confirm === "siempre" && <span className="text-muted"> → te avisa y espera tu OK</span>}
              </li>
            ))}
            <li>{STEPS[action].length + 2}. Deja la traza</li>
          </ol>
          <p className="flex gap-2 rounded-lg bg-primary-soft p-3 text-xs text-muted">
            <Icon name="info" className="size-4 text-primary" />
            Si la cuenta está en modo &ldquo;Confirmar operaciones&rdquo;, cada disparo te manda un link de IOL.
          </p>
        </Card>
      </div>
    </div>
  );
}
