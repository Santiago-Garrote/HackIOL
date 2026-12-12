"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/api/client";
import type { ExecuteConfirmResponse, ExecuteValidateResponse, Option, Profile } from "@/lib/contracts";
import { checkPolicy } from "@/lib/policy";

export type Validation<S extends ExecuteValidateResponse["status"]> = Extract<ExecuteValidateResponse, { status: S }>;

/**
 * Estados del flujo de ejecución:
 * validating → review → confirming → done, o blocked / error.
 * En modo "Confirmar operaciones" de IOL: validating → handoff (link de IOL, sin ejecutar).
 * Si IOL pide DDJJ: validating → ddjj → (sí explícito) accepting_ddjj → validating con el token.
 * Nada se ejecuta sin pasar por validating y sin el clic en "Confirmar y ejecutar".
 */
export type ExecutePhase =
  | { name: "idle" }
  | { name: "validating" }
  | { name: "review"; validation: Validation<"ok"> }
  | { name: "confirming"; validation: Validation<"ok"> }
  /** La cuenta está en modo "Confirmar operaciones": el usuario confirma en IOL, acá no se ejecuta. */
  | { name: "handoff"; validation: Validation<"confirmation_url"> }
  /** IOL pide una declaración jurada. Se frena hasta que el usuario diga que sí. */
  | { name: "ddjj"; validation: Validation<"requires_ddjj"> }
  | { name: "accepting_ddjj"; validation: Validation<"requires_ddjj"> }
  | { name: "done"; result: ExecuteConfirmResponse }
  /** Bloqueada por la política de perfil (acá o en el backend). Sin `traceId` si ni se llamó a la API. */
  | { name: "blocked"; reason: string; traceId?: string }
  | { name: "error"; error: unknown };

function phaseFromValidation(res: ExecuteValidateResponse): ExecutePhase {
  switch (res.status) {
    case "ok":
      return { name: "review", validation: res };
    case "confirmation_url":
      return { name: "handoff", validation: res };
    case "requires_ddjj":
      return { name: "ddjj", validation: res };
    case "blocked":
      return { name: "blocked", reason: res.reason, traceId: res.traceId };
  }
}

export interface ExecuteFlow {
  phase: ExecutePhase;
  /** Arranca (o reintenta) la validación. */
  start: () => void;
  /** Confirma la validación que se está revisando. Solo actúa en `review`. */
  confirm: () => void;
  /**
   * Acepta la DDJJ que se está mostrando y vuelve a validar con el token.
   * Solo se llama desde el clic explícito del usuario en "Aceptar y continuar".
   */
  acceptDdjj: () => void;
  /** Cierra el flujo y descarta cualquier respuesta pendiente. */
  reset: () => void;
}

export function useExecuteFlow(option: Option, profile: Profile): ExecuteFlow {
  const [phase, setPhase] = useState<ExecutePhase>({ name: "idle" });
  // Cada paso abre una "sesión"; las respuestas de sesiones viejas (diálogo cerrado
  // o reintentado) se ignoran.
  const session = useRef(0);
  // Evita mandar dos órdenes (o aceptar dos veces la DDJJ) con un doble clic.
  const confirming = useRef(false);
  const accepting = useRef(false);

  async function validate(ddjjAcceptToken?: string) {
    const id = ++session.current;
    // Defensa en profundidad (#77): el backend también chequea el perfil, pero si ya sabemos
    // que no se puede, no mandamos nada.
    const policy = checkPolicy(profile, option);
    if (!policy.allowed) {
      setPhase({ name: "blocked", reason: policy.reason });
      return;
    }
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

  async function acceptDdjj() {
    if (phase.name !== "ddjj" || accepting.current) return;
    const { validation } = phase;
    const id = ++session.current;
    accepting.current = true;
    setPhase({ name: "accepting_ddjj", validation });
    try {
      const { ddjjAcceptToken } = await api.acceptDdjj({
        requestToken: validation.ddjj.requestToken,
        traceId: validation.traceId,
        // Solo se llega acá desde «Aceptar y continuar», con la casilla «Leí y acepto» marcada.
        accepted: true,
      });
      if (session.current === id) await validate(ddjjAcceptToken);
    } catch (error) {
      if (session.current === id) setPhase({ name: "error", error });
    } finally {
      accepting.current = false;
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
    acceptDdjj: () => void acceptDdjj(),
    reset,
  };
}
