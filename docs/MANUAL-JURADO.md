# Blindame: manual de uso para el jurado

> **Probalo acá:** https://hackiol-frontend.ambitiouspebble-0ef5a236.eastus2.azurecontainerapps.io/
>
> No hace falta cuenta ni instalar nada. Todo corre contra el **simulador** de la HackaIOL, no contra el mercado real.

## En 30 segundos

Le decís a Blindame cuánta plata tenés, para cuándo la necesitás y qué te preocupa. Te dice dónde ponerla según tu perfil, con el resultado neto de cada opción, y la ejecuta **solo con tu confirmación**. Cada decisión deja una traza que se puede abrir y seguir paso a paso.

Son tres módulos que forman una cadena:

```
Stress test ──contexto──▶ Recomendador ──plan──▶ Auto inversor
"¿y si pasa esto?"        "¿dónde la pongo?"      "hacelo, con mi OK"
```

## Recorrido sugerido (8 minutos)

### 1. Elegí un perfil (30 s)

Al entrar, elegí **conservador, moderado o agresivo**. Ese perfil condiciona todo: la IA no propone nada en contra de él y, antes de cada validación, el código bloquea los instrumentos que tu perfil no permite (por ejemplo, un conservador no puede comprar acciones: lo ves explicado y queda en la traza).

### 2. Recomendador: «¿Dónde pongo mi plata?» (2 min)

Menú **Blindame → Recomendador**.

1. Escribí una intención con tus palabras o tocá un ejemplo:
   - `Tengo $1.000.000 para 30 días`
   - `Tengo 500 mil para 2 meses`
   - `Quiero pasar $2.000.000 a dólares`
2. Obtenés las opciones **agrupadas por perfil**, cada una con:
   - resultado neto estimado (en pesos y %),
   - riesgos,
   - explicación en castellano simple.
3. Comparamos **caución, LECAP y dólar MEP** con datos reales del MCP de IOL (tasas, curva, cotizaciones, validaciones).
4. Si falta un dato (por ejemplo el plazo), te repregunta en vez de inventarlo.

> Los montos y plazos que mejor cubre el modo de datos grabados son los del primer ejemplo (**$1.000.000 a 30 días**). Con el servidor en vivo contra el simulador, cualquier monto debería funcionar.

### 3. Stress test: «¿Y si pasa esto?» (2 min)

Menú **Blindame → Stress test**.

1. Escribí un titular real o hipotético: `Se adelantan las elecciones y gana la oposición`, `El dólar salta 30%`, `El BCRA levanta el cepo`.
2. La IA **busca en internet el antecedente histórico más parecido** y su ventana de fechas (las fuentes quedan en la traza). No hay catálogo fijo de crisis.
3. Los números **no los inventa la IA**: salen de `get_price_history` de IOL sobre esa ventana y se aplican a tu cartera o a las opciones del Recomendador.
4. Ves el impacto por posición y total: «esto le pasaría a tu plata si se repite una crisis parecida».
5. Si no hay antecedente confiable, lo dice (`sin antecedente`) en lugar de mostrar números genéricos. Un activo que no existía en esa crisis usa un proxy de su misma clase y lo aclara en la etiqueta; si no se puede medir, aparece como «sin datos».

Es un **escenario, no una predicción**.

### 4. Auto inversor: ejecutar con tu OK (2 min)

Desde una opción del Recomendador tocá el botón de ejecutar. El flujo siempre es:

**validar → mostrar costo y riesgo → confirmar → ejecutar → registrar**

- Antes de operar se llama la herramienta `validate_*` correspondiente.
- La validación vence a los 5 minutos.
- Si IOL pide la **declaración jurada (DDJJ)**, solo se acepta cuando vos tocás «Acepto». Nunca se acepta sola.
- Las órdenes en dólares de más de USD 1.000 se rechazan.
- Si la cuenta está en modo «Confirmar operaciones» de IOL, se respeta.

### 5. Trazas: nada es una caja negra (1 min)

Menú **Blindame → Trazas** («Todo lo que decidimos»). Abrí cualquier traza para ver la línea de tiempo:

disparador → datos (cada llamada a IOL con sus valores) → razonamiento → alternativas descartadas → decisión → validación → confirmación → resultado.

Las trazas de módulos encadenados se enlazan: podés seguir una decisión desde el titular hasta la orden ejecutada.

### 6. Extras (1 min)

- **Reglas:** reglas permanentes para el Auto inversor (ej. «dejá el efectivo ocioso en caución»).
- **Módulos:** guardián de stop-loss/take-profit, calendario de cobros (cupones, dividendos, vencimientos) y seguro con puts. Solo proponen: cualquier operación pasa por el mismo flujo de validar y confirmar.
- **Inicio y Actividad:** una réplica de la web de IOL con Blindame integrado. Lo que es de IOL replica la web; lo nuevo está marcado como «Nuevo».

## Si el deploy no responde

Se corre localmente en unos 5 minutos y **sin cuenta de IOL** (usa respuestas reales del simulador grabadas hoy). Necesita Node 22+ y npm.

```sh
# Terminal 1: backend en http://localhost:8000
cd backend
npm ci
cp env.example .env
npm run dev

# Terminal 2: frontend en http://localhost:3000
cd frontend
cp env.example .env.local     # poné NEXT_PUBLIC_API_URL=http://localhost:8000
npm install
npm run dev
```

- El Stress test necesita IA: `ANTHROPIC_API_KEY` en `backend/.env` (o `CLAUDE_CLI=1` si tenés Claude Code logueado, solo en local).
- Sin `NEXT_PUBLIC_API_URL` el frontend usa datos de prueba en memoria y no necesita backend.
- Detalle completo en el [README](../README.md).

## Equipo

[@Santiago-Garrote](https://github.com/Santiago-Garrote) · [@Santino2005](https://github.com/Santino2005) · [@EliseoAlanis](https://github.com/EliseoAlanis)
