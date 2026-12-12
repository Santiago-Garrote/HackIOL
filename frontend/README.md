# Frontend

Next.js 16 + TypeScript + Tailwind 4. Pantallas del Recomendador, el Stress test y el flujo de ejecución.

## Correrlo

```bash
cd frontend
cp env.example .env.local   # sin NEXT_PUBLIC_API_URL usa datos de prueba (mock)
npm install
npm run dev                 # http://localhost:3000
```

## Variables de entorno

| Variable | Qué hace |
|----------|----------|
| `NEXT_PUBLIC_API_URL` | URL del backend (`http://localhost:8000`, o la del deploy). Si está, se usa el backend real. |
| `NEXT_PUBLIC_USE_MOCKS` | `1` fuerza los datos de prueba aunque haya URL. |
| `NEXT_PUBLIC_MOCK_ACCESS_MODE` | Solo con datos de prueba: `confirm` simula el modo "Confirmar operaciones" del MCP. |

Las `NEXT_PUBLIC_*` se fijan al compilar: cambiarlas pide un nuevo build. `NEXT_PUBLIC_API_MODE=live` (la variable vieja) sigue funcionando y apunta a `http://localhost:8000`.

Con el backend real:

- Nunca se cae a datos de prueba. Si un endpoint no está desplegado (404 de ruta o 501), la pantalla dice "no está disponible todavía".
- Los errores del backend (`{ error }`) se muestran tal cual; un 422 de `/recommend` es una repregunta ("¿Para cuántos días?").
- El backend tiene que aceptar el origen del frontend: `CORS_ORIGIN` en `backend/.env`.

## Estructura

| Ruta | Qué hay |
|------|---------|
| `src/lib/contracts.ts` | Tipos compartidos con el backend (provisorio hasta #22, #23 y #25) |
| `src/lib/api/client.ts` | Interfaz `Api` y selección mock/live (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_USE_MOCKS`) |
| `src/lib/api/mock.ts`, `fixtures.ts` | API simulada en memoria con trazas |
| `src/lib/api/http.ts` | Cliente contra el backend real |
| `src/lib/api/errors.ts` | `ApiError` y `describeError`: endpoint no disponible, sin conexión, repregunta, error |
| `src/components/ui` | Card, Button, Badge, Delta, Spinner, ErrorNote |
| `src/components/profile` | Perfil de riesgo (contexto + selector, #59) |
| `src/components/execute` | Botón y flujo de ejecución (#62–#65) |
| `src/components/Disclaimer.tsx` | Aviso legal (#60) |
| `src/app/recomendador`, `src/app/stress` | Pantallas (#57, #58) |
| `src/app/modulos`, `src/components/modulos` | Módulos del Auto inversor (#94): guardián SL/TP, calendario de cobros, seguro con puts |
| `src/lib/modules` | Lógica pura de los módulos (`node --test src/lib/modules/modules.test.mjs`) |
| `src/lib/api/modules.ts`, `moduleFixtures.ts` | API de módulos (mock/HTTP) y datos reales del simulador del 12/12 |

## Módulos del Auto inversor (#94)

Cada módulo solo propone: deja una traza (Disparador → Datos → Razonamiento → Alternativas → Decisión) y, si hay operación, la manda por el flujo de siempre (validar → confirmar → DDJJ). La traza de la ejecución enlaza a la del módulo.

| Módulo | Mock | Camino en vivo (MCP de IOL) |
|--------|------|-----------------------------|
| Guardián SL/TP | Umbrales por acción contra el precio de compra; selector para simular una caída o suba | `get_portfolio`; la regla se puede dejar armada en IOL con `create_stop_loss_or_take_profit` (condición `percent`) |
| Calendario de cobros | Fechas de prospecto (AL30, AL29D, S29E7, T30A7) | `get_next_corporate_events` por ticker |
| Seguro con opciones | Puts de GGAL reales del simulador | `get_options_chain`; solo perfil agresivo y solo compra de puts (`checkPolicy`) |

Vender algo que ya tenés pasa la política con cualquier perfil (baja el riesgo); vender opciones sigue bloqueado.

## Convenciones

- Ganancias y pérdidas siempre con signo o texto, no solo con color (`<Delta>`).
- Toda llamada al backend manda el perfil elegido (`useProfile()`).
- Nada se ejecuta sin validar y sin la confirmación del usuario.
