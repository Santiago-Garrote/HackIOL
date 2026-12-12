import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

// La app solo funciona contra el backend real: un build de producción sin su URL haría que el
// navegador no tenga a quién pedirle datos. En `next dev` se usa http://localhost:8000 si falta.

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default function config(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD && !process.env.NEXT_PUBLIC_API_URL?.trim()) {
    throw new Error("Falta NEXT_PUBLIC_API_URL: el build de producción necesita la URL del backend (no hay datos de prueba).");
  }
  return nextConfig;
}
