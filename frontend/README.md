# Frontend

Next.js 16 + TypeScript + Tailwind 4. Pantallas del Recomendador, el Stress test y el flujo de ejecución.

## Correrlo

```bash
cd frontend
cp env.example .env.local   # por defecto usa datos de prueba (mock)
npm install
npm run dev                 # http://localhost:3000
```

## Estructura

| Ruta | Qué hay |
|------|---------|
| `src/lib/contracts.ts` | Tipos compartidos con el backend (provisorio hasta #22, #23 y #25) |
| `src/lib/api/client.ts` | Interfaz `Api` y selección mock/live con `NEXT_PUBLIC_API_MODE` |
| `src/lib/api/mock.ts`, `fixtures.ts` | API simulada en memoria con trazas |
| `src/lib/api/http.ts` | Cliente contra el backend real |
| `src/components/ui` | Card, Button, Badge, Delta, Spinner, ErrorNote |
| `src/components/profile` | Perfil de riesgo (contexto + selector, #59) |
| `src/components/execute` | Botón y flujo de ejecución (#62–#65) |
| `src/components/Disclaimer.tsx` | Aviso legal (#60) |
| `src/app/recomendador`, `src/app/stress` | Pantallas (#57, #58) |

## Convenciones

- Ganancias y pérdidas siempre con signo o texto, no solo con color (`<Delta>`).
- Toda llamada al backend manda el perfil elegido (`useProfile()`).
- Nada se ejecuta sin validar y sin la confirmación del usuario.
