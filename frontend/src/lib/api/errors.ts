/**
 * Error de una llamada al backend. El backend responde `{ error: "<mensaje>" }` con el status;
 * acá guardamos ese mensaje tal cual para mostrarlo (validaciones, repreguntas del 422, etc.).
 */
export class ApiError extends Error {
  /** Status HTTP; 0 si ni se pudo conectar. */
  readonly status: number;
  /** "POST /stress", para decir qué falló. */
  readonly endpoint: string;
  /** true si el endpoint todavía no existe en el backend desplegado (404 de ruta o 501). */
  readonly unavailable: boolean;

  constructor(status: number, endpoint: string, message: string, unavailable = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.endpoint = endpoint;
    this.unavailable = unavailable;
  }
}

/**
 * ¿El endpoint no está desplegado? El backend responde `{ error }` en todo error, y un 404 de ruta
 * inexistente dice "No existe <MÉTODO> <ruta>". Un 404 sin `error` (otro servidor, proxy) también cuenta.
 * Un 404 con otro mensaje ("Traza … no encontrada") es un error del recurso, no del endpoint.
 */
export function isUnavailable(status: number, backendMessage: string | undefined): boolean {
  if (status === 501) return true;
  return status === 404 && (backendMessage === undefined || backendMessage.startsWith("No existe"));
}

export type ErrorKind = "unavailable" | "offline" | "input" | "failure";

export interface ErrorInfo {
  kind: ErrorKind;
  message: string;
}

/** Qué mostrar para un error cualquiera, venga del backend, del mock o de otro lado. */
export function describeError(error: unknown): ErrorInfo {
  if (error instanceof ApiError) {
    if (error.unavailable) {
      return { kind: "unavailable", message: `Esta función no está disponible todavía (${error.endpoint}). Probá de nuevo en un rato.` };
    }
    if (error.status === 0) return { kind: "offline", message: error.message };
    // 400 (falta un dato) y 422 (el Recomendador repregunta): el mensaje ya está pensado para el usuario.
    if (error.status === 400 || error.status === 422) return { kind: "input", message: error.message };
    return { kind: "failure", message: error.message };
  }
  return { kind: "failure", message: error instanceof Error ? error.message : String(error) };
}
