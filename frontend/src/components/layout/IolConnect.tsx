"use client";

import { useCallback, useEffect, useState } from "react";
import { call } from "@/lib/api/http";

interface McpStatus {
  connected: boolean;
  expiresAt?: string;
  error?: string;
}

/** Píldora chica de la barra: estado de la conexión con el MCP de IOL y botón para conectar. */
export function IolConnect() {
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    call<McpStatus>("/mcp/status", undefined, "GET /mcp/status")
      .then(setStatus)
      .catch(() => setStatus({ connected: false, error: "No responde el backend" }));
  }, []);

  useEffect(() => {
    load();
    const params = new URLSearchParams(window.location.search);
    const iol = params.get("iol");
    if (iol === "conectado") setMsg("Conectado ✓");
    else if (iol === "error") setMsg(params.get("motivo") ?? "No se pudo conectar");
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);

  const connect = async (reconnect: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await call<{ authorizationUrl: string }>(
        "/mcp/connect",
        { method: "POST", body: JSON.stringify({ reconnect, returnTo: window.location.pathname }) },
        "POST /mcp/connect",
      );
      window.location.href = res.authorizationUrl;
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "No se pudo conectar");
      setBusy(false);
    }
  };

  const connected = status?.connected === true;
  const title = connected
    ? `Cuenta de IOL conectada${status?.expiresAt ? ` · token hasta ${new Date(status.expiresAt).toLocaleTimeString("es-AR")}` : ""} · click para reconectar`
    : (status?.error ?? "Conectá tu cuenta de IOL");

  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        disabled={busy || status === null}
        onClick={() => connect(connected)}
        title={title}
        className={`flex h-8 items-center gap-2 rounded-full border px-3 text-[13px] font-medium disabled:opacity-60 ${
          connected ? "border-[#bfe5cf] bg-[#eaf7f0] text-[#1a7f4b]" : "border-[#f3d29a] bg-[#fff6e6] text-[#9a5b00]"
        }`}
      >
        <span aria-hidden className={`size-2 rounded-full ${connected ? "bg-[#1fa463]" : "bg-[#f0a020]"}`} />
        {status === null ? "IOL…" : connected ? "IOL conectado" : busy ? "Abriendo IOL…" : "Conectar IOL"}
      </button>
      <span aria-live="polite" className="text-[12px] text-muted">
        {msg}
      </span>
    </span>
  );
}
