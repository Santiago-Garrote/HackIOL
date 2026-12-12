# Frontend

Next.js 16 + TypeScript + Tailwind 4. Pantallas del Recomendador, el Stress test y el flujo de ejecución.

## Correrlo

```bash
cd frontend
cp env.example .env.local   # sin NEXT_PUBLIC_API_URL, `next dev` usa el backend en http://localhost:8000
npm install
npm run dev                 # http://localhost:3000
```

## Variables de entorno

| Variable | Qué hace |
|----------|----------|
| `NEXT_PUBLIC_API_URL` | URL del backend (la del deploy). Vacía: `next dev` usa `http://localhost:8000` y `next build` falla. |

Las `NEXT_PUBLIC_*` se fijan al compilar: cambiarlas pide un nuevo build.

La app solo funciona con datos reales del backend (MCP de IOL en vivo y búsqueda web). No hay modo de prueba ni valores de mercado fijos en el frontend:

- Si un dato no llega (tasa de caución, dólar MEP, tamaño de contrato de una opción), la pantalla lo dice en vez de inventarlo.
- La comisión que se descuenta en las propuestas es la que IOL cobró en las últimas órdenes ejecutadas de la cuenta (`GET /reference`). Si no hay órdenes para medirla, la propuesta va antes de comisiones y la comisión exacta la informa IOL al validar.
- Si un endpoint no está desplegado Si un endpoint no está desplegado (404 de ruta o 501), la pantalla dice "no está disponible todavía".
- Los errores del backend (`{ error }`) se muestran tal cual; un 422 de `/recommend` es una repregunta ("¿Para cuántos días?").
- El backend tiene que aceptar el origen del frontend: `CORS_ORIGIN` en `backend/.env`.

## Estructura

| Ruta | Qué hay |
|------|---------|
| `src/lib/contracts.ts` | Tipos compartidos con el backend (provisorio hasta #22, #23 y #25) |
| `src/lib/api/client.ts` | Interfaz `Api` (siempre el backend real) |
| `src/lib/api/http.ts` | Cliente contra el backend (`NEXT_PUBLIC_API_URL`) |
| `src/lib/api/reference.ts` | Caución a 1 día, dólar MEP y comisión medida de IOL (`GET /reference`) |
| `src/lib/api/errors.ts` | `ApiError` y `describeError`: endpoint no disponible, sin conexión, repregunta, error |
| `src/components/ui` | Card, Button, Badge, Delta, Spinner, ErrorNote |
| `src/components/profile` | Perfil de riesgo (contexto + selector, #59) |
| `src/components/execute` | Botón y flujo de ejecución (#62–#65) |
| `src/components/Disclaimer.tsx` | Aviso legal (#60) |
| `src/app/recomendador`, `src/app/stress` | Pantallas (#57, #58) |
| `src/app/modulos`, `src/components/modulos` | Módulos del Auto inversor (#94): guardián SL/TP, calendario de cobros, seguro con puts |
| `src/lib/modules` | Lógica pura de los módulos (`node --test src/lib/modules/modules.test.mjs`) |
| `src/lib/api/modules.ts` | API de módulos contra el backend |

## Módulos del Auto inversor (#94)

Cada módulo solo propone: deja una traza (Disparador → Datos → Razonamiento → Alternativas → Decisión) y, si hay operación, la manda por el flujo de siempre (validar → confirmar → DDJJ). La traza de la ejecución enlaza a la del módulo.

| Módulo | Qué hace | Datos (MCP de IOL) |
|--------|----------|--------------------|
| Guardián SL/TP | Umbrales por acción contra el precio de compra | `get_portfolio`, `get_asset_quote`, `get_stop_loss_and_take_profit`; la regla se puede dejar armada en IOL con `create_stop_loss_or_take_profit` (condición `percent`) |
| Calendario de cobros | Próximos cupones, amortizaciones y dividendos de la cartera | `get_next_corporate_events` por ticker |
| Seguro con opciones | Put de protección para una acción | `get_options_chain`; acciones por contrato con `get_asset_quote` (`units_per_lot`); solo perfil agresivo y solo compra de puts (`checkPolicy`) |

Vender algo que ya tenés pasa la política con cualquier perfil (baja el riesgo); vender opciones sigue bloqueado.

## Convenciones

- Ganancias y pérdidas siempre con signo o texto, no solo con color (`<Delta>`).
- Toda llamada al backend manda el perfil elegido (`useProfile()`).
- Nada se ejecuta sin validar y sin la confirmación del usuario.
