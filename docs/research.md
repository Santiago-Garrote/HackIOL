# RESEARCH — HackaIOL (investigado el 2026-12-12)

Convención: **[CONFIRMADO]** = lo dice una fuente que leí (con link). **[INFERIDO]** = conclusión mía a partir de lo leído. **[NO ENCONTRADO]** = lo busqué y no apareció. Hay datos que no pude leer (iProUP, X, LinkedIn); están marcados.

---

## TL;DR (lo accionable)

1. **Acceso headless: la API REST de IOL se autentica con usuario y contraseña → token (JWT + refresh_token)**, sin OAuth interactivo. Una app deployada puede usarla con las credenciales del equipo guardadas como secretos. El MCP, en cambio, usa OAuth interactivo. **Primera pregunta para un mentor:** ¿la API del simulador usa otra URL base/credenciales y funciona con 2FA activado? (ver §1.5).
2. **No existe una edición previa de HackaIOL** (el repo del sitio se creó el 2026-11-24). No hay ganadores previos que copiar. La señal más cercana: IOL fue sponsor de hackITBA 2026 y hackITBA 2024 pedía comunicar bien, buena UX y factibilidad (§2, §3).
3. **Ya hay otro equipo con repo público** haciendo terminal tipo Bloomberg + Monte Carlo + Markowitz + visor de cartera (§3.4). Monte Carlo, visores de cartera y bots genéricos van a estar saturados → conviene diferenciarse.
4. **Lo que IOL dice que quiere**: que interactuar con la plataforma sea "más simple, ágil y directo", y que el próximo paso es *descubrir y compartir casos de uso reales* del MCP (§1.4). Una demo con **casos de uso concretos y seguros** les habla directo.
5. **Recomendación**: Tesorería argentina (caución/FCI/bonos/dólar implícito) como núcleo, con una capa de **seguridad y trazabilidad** (validate → explicar → confirmar) y el guardián SL/TP como módulo chico. Detalle en §4.

---

## 1. IOL / InvertirOnline

### 1.1 Qué es
- InvertirOnline S.A.U., ALyC y agente de negociación propio, matrícula CNV 273; opera BYMA, MAE, Matba Rofex y mercados de EE.UU. vía broker internacional. [CONFIRMADO — [llms.txt de IOL](https://www.invertironline.com/llms.txt)]
- Catálogo (mismo documento): acciones, CEDEARs (en ARS o USD), opciones, ETFs vía CEDEAR, bonos soberanos (AL/GD, CER), ONs, letras (LECER/LEDES), **cauciones** (1–120 días), **FCI** (con horario de corte ~15–16 h), **cuenta remunerada**, **dólar MEP** (AL30→AL30D con "parking"), **CCL** (AL30C), IOL Internacional.
- Tiene un asistente virtual propio, **"Oli"** (consultas de saldo y estado de órdenes) [CONFIRMADO — llms.txt]; Infobae dice que IOL ofrece dos vías: asistente virtual en la app y MCP con asistentes externos [CONFIRMADO — [Infobae](https://www.infobae.com/inhouse/2026/11/05/inversiones-un-broker-argentino-permite-conectar-las-cuentas-con-asistentes-de-inteligencia-artificial/), nota "inhouse", probablemente contenido de marca].

### 1.2 Perfil de clientes y dolores
- Cliente: inversor individual argentino retail; las notas hablan de "inversores de todos los niveles (principiantes y experimentados)" [CONFIRMADO — Infobae]. Más de 2,5 M de clientes entre todos (cifra de las slides del evento, no de IOL: ver PDF de apertura, que habla de "+2.5M clientes" y "+26 años").
- Dolores que el broker documenta (por cómo arma sus guías, no porque lo diga una nota): el flujo de dólar MEP con "parking" y restricciones de 90 días, elegir plazo de caución, qué FCI elegir, test de idoneidad para opciones/futuros. [INFERIDO a partir de llms.txt]
- Riesgos que la prensa plantea sobre IA + inversiones: privacidad de datos patrimoniales y que la IA pueda interpretar mal un rendimiento o costo [CONFIRMADO — [El Cronista](https://www.cronista.com/finanzas-mercados/la-ia-empieza-a-operar-en-el-mercado-argentino-asi-es-el-cambio-que-transformara-a-las-sociedades-de-bolsa/)]. IOL aclara que la IA es no determinista y que prevalece el Portfolio/Estado de Cuenta oficial [CONFIRMADO — llms.txt].

### 1.3 Qué promocionan
- El MCP: "primer bróker argentino" con MCP, disponible para todos los clientes, compatible con Claude, ChatGPT, Gemini Spark, Grok y OpenCode [CONFIRMADO — [Ámbito](https://www.ambito.com/negocios/de-preguntarle-una-ia-inversiones-preguntarle-las-tuyas-como-funciona-el-nuevo-mcp-iol-n6333828), [La Nación (contenido de marca)](https://www.lanacion.com.ar/economia/IA/ahora-podes-interactuar-con-tu-cuenta-de-inversiones-conectandola-a-la-ia-que-fintech-lo-hizo-nid21102026/)].
- Ejemplos de prompts que usan en la prensa: distribución de la cartera, noticias del último mes, evolución a 3 meses, informe comparando rendimiento/riesgo/volatilidad, títulos que más subieron o bajaron, option chain con griegas y volatilidad implícita [CONFIRMADO — Ámbito, La Nación, [Revista Mercado](https://mercado.com.ar/tecnologia/iol-inversiones-presento-su-mcp-para-conectar-cuentas-con-asistentes-de-inteligencia-artificial), página del [MCP](https://www.invertironline.com/mcp)].
- Observación: casi todos los ejemplos públicos son **de lectura/consulta**. Nadie mostró todavía un flujo de decisión completo y seguro. [INFERIDO]

### 1.4 Noticias recientes y qué quieren ver
- Lanzamiento: la nota fechada más antigua que leí es de Revista Mercado del 2026-08-27 y ya habla de lanzamiento; Cronista es del 2026-08-31; Ámbito, La Nación e Infobae son de octubre–noviembre. Fecha exacta de lanzamiento: **[NO ENCONTRADO]** (se infiere fines de agosto de 2026).
- Voceros: **Pablo Fernández, AI Engineer de IOL** (citado en todas las notas) y **Gastón Avanses, product manager** (Cronista). Citas: "Buscamos que interactuar con la plataforma sea más simple, ágil y directo"; "La IA no reemplaza el criterio del inversor ni el acompañamiento de nuestros asesores; es un complemento" [CONFIRMADO — Revista Mercado, Infobae].
- **Próximo paso según IOL: "aprender cómo usan los clientes la herramienta, descubrir casos de uso y compartirlos"** [CONFIRMADO — Infobae]. → quieren *casos de uso reales*.
- Seguridad como mensaje central: conexión voluntaria, acceso revocable, modos (solo lectura / confirmar / automático), DDJJ explícitas, 2FA [CONFIRMADO — Cronista, Infobae, MCP docs].
- Existe un repo de **fernandezpablo85/mcpiol** (cliente Python de la API de IOL como MCP) [CONFIRMADO que existe — [Glama](https://glama.ai/mcp/servers/@fernandezpablo85/mcpiol)]. Que sea la misma persona que Pablo Fernández de IOL es **[INFERIDO]**, no verificado. Si es así, es técnico y probablemente mentor: va a valorar uso correcto de las tools, no maquillaje.
- Qué querrían ver en una demo **[INFERIDO]**: (a) uso fluido y *correcto* de varias tools (validate antes de operar), (b) un caso de uso que un cliente retail entienda en 30 segundos, (c) respeto del patrón de seguridad que ellos mismos comunican, (d) algo que a IOL le sirva como "caso de uso para compartir".

### 1.5 API pública y acceso headless (clave para el 20% de deploy)
- Existe API v2 REST + WebSocket, "disponible para clientes con cuenta comitente activa"; documentación oficial en [invertironline.com/api](https://www.invertironline.com/api); IOL publicó una actualización con cotizaciones en tiempo real y soporte para IA ([Revista Mercado](https://mercado.com.ar/tecnologia/iol-actualizo-su-api-con-cotizaciones-en-tiempo-real-y-soporte-para-ia), [iProUP](https://www.iproup.com/economia-digital/73382-como-es-la-nueva-api-de-iol-y-como-permite-automatizar-inversiones); iProUP **no pude leerla completa**). Según el buscador: WebSocket de hasta 50 títulos por conexión en puntas/operaciones y ping cada 15 s [dato del resumen del buscador, verificar].
- **Autenticación**: el `llms.txt` oficial dice `POST https://api.invertironline.com/token` con `grant_type=password&username=…&password=…` → `access_token` (JWT) + `refresh_token` [CONFIRMADO — llms.txt]. Una guía de terceros ([Glama/mcpiol](https://glama.ai/mcp/servers/@fernandezpablo85/mcpiol/blob/da8a7a2579b57e79babbd4124f64e728291cf603/iol-api-client-guide.md)) usa `/api/v2/token` con JSON: **las rutas no coinciden → probar con una llamada real**.
- Endpoints citados (llms.txt): `GET /api/v2/Cotizaciones/{panel}/{instrumento}/{mercado}`, `POST /api/v2/Operar/Comprar`, `DELETE /api/v2/Operar/EliminarOrden/{id}`, `GET /api/v2/EstadodeCuenta`. El wrapper de npm usa otro orden de parámetros → **confirmar contra el Swagger oficial**.
- **MCP**: OAuth 2.0 con login interactivo de IOL (+2FA). Una app deployada solo podría usarlo si implementa un cliente MCP con OAuth, hace el consentimiento una vez y guarda el refresh token [INFERIDO: es posible con el SDK de MCP pero es el camino más riesgoso en 5 horas].
- **Lectura del riesgo [INFERIDO]**: para un backend deployado, lo más simple es **API REST con credenciales del equipo en variables de entorno** y refresh del token. Preguntas a un mentor *ya*: (1) ¿la API del simulador tiene URL base distinta o usa la misma?, (2) ¿el password grant funciona con 2FA activado en la cuenta?, (3) ¿límites de uso?, (4) ¿las 34 tools del MCP tienen equivalente 1:1 en la API (griegas, curvas, analytics de renta fija)? Si no, lo que el MCP calcula (TIR, curvas, griegas) habría que calcularlo nosotros.
- Alternativa sin deploy interactivo: la app corre localmente / en una sola máquina conectada al MCP vía Claude, y lo deployado es solo un front con datos precargados (peor para "¿funciona de verdad?").

---

## 2. Organizadores y jurado

- **Computer Society ITBA** (capítulo estudiantil IEEE CS del ITBA). Organiza **hackITBA** hace años (36 h, equipos de 3, presencial en ITBA y online). Fuentes: [La Nación 2024](https://www.lanacion.com.ar/tecnologia/llega-el-hackathon-itba-2024-como-sera-la-nueva-edicion-de-la-competencia-que-busca-resolver-nid07032024/), [La Nación 2026](https://www.lanacion.com.ar/tecnologia/llega-hackitba-la-hackathon-mas-grande-de-buenos-aires-que-lleva-a-estudiantes-universitarios-a-nid17032026/), [IEEE vTools (edición 2022)](https://events.vtools.ieee.org/m/305047).
- hackITBA 2026: 27–29 de marzo, +200 estudiantes, créditos AWS (5.000 por participante, 10.000 para ganadores), premio mayor una entrevista con el fundador de Puente para viaje a Silicon Valley. **IOL Inversiones figura como sponsor** con stand [CONFIRMADO — La Nación 2026]. Un post de LinkedIn indica que los participantes se duplicaron a 200 y los mentores a 40, y que personal de IOL participó [dato de resultado de búsqueda, no pude abrir LinkedIn: HTTP 999].
- hackITBA 2024: lo organizaban 24 estudiantes; criterios mencionados: **capacidad de transmitir la solución, experiencia de usuario, factibilidad de implementación y posibilidad de hacerla con la tecnología disponible**; temáticas "Economía y finanzas" y "Salud" [CONFIRMADO — La Nación 2024]. → *Cultura del organizador*: comunicar bien + UX + que sea implementable.
- HackaIOL: el sitio es un proyecto de Computer Society ITBA con Firebase ([repo público Computer-Society-ITBA/hackaiol](https://github.com/Computer-Society-ITBA/hackaiol)), creado 2026-11-24. Equipos de máximo 3 (`MAX_TEAM_SIZE = 3`). Primera edición de este formato [INFERIDO: no hallé edición anterior].
- **Jurado y mentores de HackaIOL: [NO ENCONTRADO]**. Las slides solo dicen "hay mentores todo el día". Los criterios publicados son los del INFO.md (40/20/20/20).
- En la búsqueda aparecieron perfiles de LinkedIn de personas de IOL (Clara Rodriguez Acevedo, Micaela Perillo) asociados a HackaIOL; su rol en el evento **no está verificado**.

---

## 3. Hackatones previas parecidas

### 3.1 De IOL / ITBA
- **No hay ganadores publicados que haya podido encontrar** de hackITBA 2024, 2025 ni 2026 [NO ENCONTRADO; X devolvió 402 y LinkedIn 999]. Sitios oficiales a revisar a mano: [hackitba.com.ar](https://hackitba.com.ar/) y [csitba.web.app](https://csitba.web.app).
- El único dato "de ganadores" relacionado: un post menciona a Waterplan en hackITBA 2026, sin aclarar si ganó. No lo cuento como ganador.

### 3.2 Hackatones de trading/IA/MCP en general
- **X-Agent AI MCP Hackathon 2026**: 1º Open Innovation *Sumplus Model Desk* (compra/pricing de llamadas a modelos); 1º trading *Strategy Increment* (evalúa si sumar una estrategia mejora una baseline; "no requiere cuenta ni acceso a órdenes"). Reglas: API desplegada y llamable, healthcheck, reproducibilidad, seguridad. [CONFIRMADO — [issue #90](https://github.com/xagentAI/xagt-plugin/issues/90), [ChainCatcher](https://www.chaincatcher.com/en/article/2294307)]. El jurado no publicó razones.
- **Alpaca AI Trading Agents Hackathon (lablab.ai, 28 ago–4 sep 2026)**, [página](https://lablab.ai/ai-hackathons/alpaca-ai-trading-agents-hackathon): reglas de usar paper trading; un ganador citado en un resultado de búsqueda es *Autobelay* (agente de opciones) y el post de lablab dice "the best ones had one rule: the AI never pulls the trigger" [fragmento de búsqueda de un post de X que no pude abrir → **no verificado**]. Entradas observadas con enfoque similar: allowlists de tools de solo lectura para el agente, ejecución separada y con control.
- **ETHGlobal Buenos Aires (nov 2025)**: 10 ganadores (Paybot, JetLagged, Hubble Trading Arena, …) sin descripciones ni criterios en la fuente [CONFIRMADO la lista — [KuCoin/PANews](https://www.kucoin.com/news/flash/ethglobal-buenos-aires-hackathon-announces-10-winning-projects-in-nft-defi-and-prediction-markets)].
- **Platanus Hack (Chile, nov 2024)**, jurado de fintechs; la organizadora pidió "una solución a un problema" más que un negocio; ganadores: Vita (salud), Little Dragons (ahorro para niños), Kairos (tarjetas de crédito), Anómala (ciberseguridad) [CONFIRMADO — [DF](https://www.df.cl/df-mas/punto-de-partida/36-horas-de-programacion-nonstop-asi-fue-la-primera-platanus-hack)].
- **BCRA Hackatón Financiero (2016)**: 1º *Conocer* (inflación personalizada), 2º *Pasaporte Financiero*, 3º *Message Bank* [CONFIRMADO — [BCRA](https://www.bcra.gob.ar/noticias/hackatonfinanciero-ganadores-2/)]. Antiguo, pero muestra que el jurado argentino premió **utilidad cotidiana para gente común**.

### 3.3 Patrones (todos **[INFERIDOS]**, ninguna fuente publica el razonamiento del jurado)
- Ganan los que resuelven un problema concreto y lo muestran funcionando, no los que muestran más tecnología.
- En trading con IA, parece valorarse **control y seguridad** (la IA propone, el humano/validación decide; reproducibilidad, sin necesidad de acceso a órdenes reales).
- Piden deploy + reproducibilidad (X-Agent los exige como "hard gates"; HackaIOL lo pesa 20%).
- Errores comunes a evitar: bot de trading genérico sin tesis, "chat con tu cartera" sin nada propio, demo que depende de datos del momento y se rompe en vivo, no validar outputs de la IA (las propias reglas de HackaIOL lo castigan: "no entregar slop").

### 3.4 Competencia ya visible
- Repo público [ttursi-source/Liquideznotfound](https://github.com/ttursi-source/Liquideznotfound) ("HACKIOL — Visualizador de cartera y terminal IOL"): terminal tipo Bloomberg, OpenBB, Monte Carlo, Markowitz, Fama-French, curva soberana vs. US Treasury, rebalanceo con `validate_order`/`place_order`. Creado el 2026-11-26 y con commits hasta el 2026-12-10, es decir **antes del evento** (eso es asunto de los organizadores, no nuestro). Usarlo solo como señal: **ese espacio (portfolio viewer + Monte Carlo + optimización) ya está ocupado**. No copiar código: las reglas piden escribir todo hoy.

---

## 4. Recomendación

Criterios: 40% problema real/idea nueva · 20% uso de tools IOL · 20% funciona y simple · 20% deployado. Tiempo: ~4,5 h de código restantes, 3 personas.

| # | Idea | Problema real / novedad | Uso de tools IOL | Simple + funciona | Deploy | Riesgos |
|---|------|------|------|------|------|------|
| 1 | **Tesorería argentina** (caución vs FCI vs letras/bonos vs dólar implícito MEP/CCL) | Alto: pregunta cotidiana del retail local; poca competencia visible | Muy alto: `get_caucion_rates`, `get_fci_funds`, `get_fixed_income_analytics`, `simulate_*`, `get_asset_quote`, `validate_*` | Alto si el output es *una recomendación explicada* con números | Medio-alto: mayormente lectura | Datos del simulador raros (tasas/precios sintéticos); que no parezca "asesoramiento financiero" |
| 2 | **Guardián de riesgo SL/TP** | Medio: útil pero obvio | Medio: `get_price_history`, `create_stop_loss_or_take_profit` | Muy alto | Alto | Idea genérica; hacerlo solo como módulo |
| 3 | **Seguro de cartera con opciones** | Alto en novedad, nicho (opciones exigen test de idoneidad) | Muy alto: `get_options_chain` + griegas + `validate_order` | Medio: payoff, strikes, liquidez | Medio | Cadena de opciones del simulador puede ser fina; más complejo de explicar |
| 4 | **Monte Carlo de cartera** | Medio y **ya ocupado** | Medio | Medio | Medio | Saturación (§3.4) |
| 5 | **Primer inversor guiado** | Medio, genérico ("idea genérica" está en la lista de NO de la apertura) | Medio | Alto | Alto | Genérico |

**Prioridad propuesta**
1. **Tesorería** como producto central, entregado como web app deployada que corre sobre la API REST con credenciales del equipo (headless). La diferencia frente a "chat con tu cartera": **compara, calcula con las tools de IOL y explica *por qué* y con qué supuestos**, y deja la acción (`validate_caucion` / `validate_order`) lista para confirmar.
2. **Guardián SL/TP** como módulo de una hora dentro de la misma app ("proteger lo que ya tenés") — suma uso de tools y cierra el ciclo.
3. **Seguro con opciones** solo si sobran horas y la cadena del simulador tiene liquidez; es el candidato a "wow" de demo, pero riesgoso.

**Ideas nuevas que sugiere la investigación**
- **A. "Capa de guardarraíles para agentes de IA" sobre IOL**: un proxy/orquestador que fuerza `validate_*` antes de toda operación, aplica límites (tamaño máximo, concentración, horarios), registra auditoría y tiene un kill switch. Encaja con el mensaje de seguridad de IOL, con el riesgo que plantea la prensa, y con lo que parecen premiar otros hackatones de trading con IA. Es diferencial (casi todos van a hacer "el bot", pocos el control). Riesgo: es menos visual y su "problema real" hay que contarlo bien.
- **B. "Playbooks": casos de uso verificados para el MCP de IOL**: paquete de flujos listos (tesorería, protección, rebalanceo) ejecutables desde la web y como prompts/skill para Claude. Responde literalmente a lo que IOL dice que quiere hacer ("descubrir casos de uso y compartirlos"). Combina bien con la opción 1.

**Plan de riesgos a cerrar en la primera hora**
1. Probar `POST /token` (o `/api/v2/token`) con las credenciales del equipo y `GET /EstadodeCuenta` + una cotización. Hablar con un mentor sobre simulador/2FA/límites.
2. Confirmar qué datos devuelve el simulador (¿hay tasas de caución, FCI, bonos con TIR, cadena de opciones?). **Si una tool no devuelve datos útiles, descartar esa idea ya.**
3. Elegir stack de deploy y publicar un "hello world" antes de las 13:30.
4. Definir un modo "demo" con datos cacheados por si la API o el simulador fallan en vivo a las 17:30.
5. Texto legal visible: "no es asesoramiento financiero" (IOL lo repite en todas sus comunicaciones).

---

## Límites de esta investigación
- No pude leer: iProUP (artículos de API y del agente de IA), X/Twitter, LinkedIn, resultados completos del hackathon de Alpaca. Hay dos subagentes que leyeron páginas por mí; sus informes son de segunda mano.
- Nada de esto fue probado contra la API real (no operé ni autentiqué nada en IOL).
- No hay ganadores publicados de hackITBA ni de eventos de IOL; los patrones de §3.3 son inferencias.

## Fuentes
- IOL: [llms.txt](https://www.invertironline.com/llms.txt) · [MCP](https://www.invertironline.com/mcp) · [API](https://www.invertironline.com/api) · [T&C MCP](https://www.invertironline.com/tyc-mcp)
- Prensa: [Revista Mercado (MCP)](https://mercado.com.ar/tecnologia/iol-inversiones-presento-su-mcp-para-conectar-cuentas-con-asistentes-de-inteligencia-artificial) · [Revista Mercado (API)](https://mercado.com.ar/tecnologia/iol-actualizo-su-api-con-cotizaciones-en-tiempo-real-y-soporte-para-ia) · [El Cronista](https://www.cronista.com/finanzas-mercados/la-ia-empieza-a-operar-en-el-mercado-argentino-asi-es-el-cambio-que-transformara-a-las-sociedades-de-bolsa/) · [Ámbito](https://www.ambito.com/negocios/de-preguntarle-una-ia-inversiones-preguntarle-las-tuyas-como-funciona-el-nuevo-mcp-iol-n6333828) · [Infobae](https://www.infobae.com/inhouse/2026/11/05/inversiones-un-broker-argentino-permite-conectar-las-cuentas-con-asistentes-de-inteligencia-artificial/) · [La Nación (marca)](https://www.lanacion.com.ar/economia/IA/ahora-podes-interactuar-con-tu-cuenta-de-inversiones-conectandola-a-la-ia-que-fintech-lo-hizo-nid21102026/)
- Organizadores: [Computer-Society-ITBA/hackaiol](https://github.com/Computer-Society-ITBA/hackaiol) · [La Nación hackITBA 2026](https://www.lanacion.com.ar/tecnologia/llega-hackitba-la-hackathon-mas-grande-de-buenos-aires-que-lleva-a-estudiantes-universitarios-a-nid17032026/) · [La Nación hackITBA 2024](https://www.lanacion.com.ar/tecnologia/llega-el-hackathon-itba-2024-como-sera-la-nueva-edicion-de-la-competencia-que-busca-resolver-nid07032024/) · [IEEE vTools 2022](https://events.vtools.ieee.org/m/305047)
- Hackatones: [X-Agent MCP](https://github.com/xagentAI/xagt-plugin/issues/90) · [Alpaca/lablab](https://lablab.ai/ai-hackathons/alpaca-ai-trading-agents-hackathon) · [ETHGlobal BA](https://www.kucoin.com/news/flash/ethglobal-buenos-aires-hackathon-announces-10-winning-projects-in-nft-defi-and-prediction-markets) · [Platanus Hack](https://www.df.cl/df-mas/punto-de-partida/36-horas-de-programacion-nonstop-asi-fue-la-primera-platanus-hack) · [BCRA 2016](https://www.bcra.gob.ar/noticias/hackatonfinanciero-ganadores-2/)
- Clientes API de terceros: [mcpiol](https://glama.ai/mcp/servers/@fernandezpablo85/mcpiol) · [wrapper npm](https://www.npmjs.org/package/iol-api-node-wrapper)
