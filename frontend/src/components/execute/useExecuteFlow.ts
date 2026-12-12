"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/api/client";
import type { ExecuteConfirmResponse, ExecuteValidateResponse, Option, Profile } from "@/lib/contracts";

export type Validation<S extends ExecuteValidateResponse["status"]> = Extract<ExecuteValidateResponse, { status: S }>;

/**
 * Estados del flujo de ejecución:
 * validating → review → confirming → done, o blocked / error.
 * En modo "Confirmar operaciones" de IOL: validating → handoff (link de IOL, sin ejecutar).
 * Nada se ejecuta sin pasar por validating y sin el clic en "Confirmar y ejecutar".
 */
export type ExecutePhase =
  | { name: "idle" }
  | { name: "validating" }
  | { name: "review"; validation: Validation<"ok"> }
  | { name: "confirming"; validation: Validation<"ok"> }
  /** La cuenta está en modo "Confirmar operaciones": el usuario confirma en IOL, acá no se ejecuta. */
  | { name: "handoff"; validation: Validation<"confirmation_url"> }
  | { name: "done"; result: ExecuteConfirmResponse }
  | { name: "blocked"; reason: string; traceId: string }
  | { name: "error"; error: unknown };

function phaseFromValidation(res: ExecuteValidateResponse): ExecutePhase {
  switch (res.status) {
    case "ok":
      return { name: "review", validation: res };
    case "confirmation_url":
      return { name: "handoff", validation: res };
    case "blocked":
      return { name: "blocked", reason: res.reason, traceId: res.traceId };
    default:
      return { name: "error", error: new Error(`IOL devolvió un estado que todavía no manejamos (${res.status}).`) };
  }
}

export interface ExecuteFlow {
  phase: ExecutePhase;
  /** Arranca (o reintenta) la validación. */
  start: () => void;
  /** Confirma la validación que se está revisando. Solo actúa en `review`. */
  confirm: () => void;
  /** Cierra el flujo y descarta cualquier respuesta pendiente. */
  reset: () => void;
}

export function useExecuteFlow(option: Option, profile: Profile): ExecuteFlow {
  const [phase, setPhase] = useState<ExecutePhase>({ name: "idle" });
  // Cada paso abre una "sesión"; las respuestas de sesiones viejas (diálogo cerrado
  // o reintentado) se ignoran.
  const session = useRef(0);
  // Evita mandar dos órdenes con un doble clic.
  const confirming = useRef(false);

  async function validate(ddjjAcceptToken?: string) {
    const id = ++session.current;
    setPhase({ name: "validating" });
    try {
      const res = await api.validateExecution({ option, profile, ddjjAcceptToken });
      if (session.current === id) setPhase(phaseFromValidation(res));
    } catch (error) {
      if (session.current === id) setPhase({ name: "error", error });
    }
  }

  async function confirm() {
    if (phase.name !== "review" || confirming.current) return;
    const { validation } = phase;
    const id = ++session.current;
    confirming.current = true;
    setPhase({ name: "confirming", validation });
    try {
      const result = await api.confirmExecution({ validationId: validation.validationId, traceId: validation.traceId });
      if (session.current === id) setPhase({ name: "done", result });
    } catch (error) {
      if (session.current === id) setPhase({ name: "error", error });
    } finally {
      confirming.current = false;
    }
  }

  function reset() {
    session.current++;
    setPhase({ name: "idle" });
  }

  return {
    phase,
    start: () => void validate(),
    confirm: () => void confirm(),
    reset,
  };
}
