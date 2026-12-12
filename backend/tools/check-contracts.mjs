// Verifica que backend/src/contracts.ts sea copia exacta de frontend/src/lib/contracts.ts.
// Ignora el encabezado del backend (hasta la línea "// ---- copia ----") y las diferencias CRLF/LF.
// Si el archivo del frontend no está en esta rama, avisa y sale con 0.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const backendPath = fileURLToPath(new URL("../src/contracts.ts", import.meta.url));
const frontendPath = fileURLToPath(new URL("../../frontend/src/lib/contracts.ts", import.meta.url));
const MARKER = "// ---- copia ----\n";

const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

if (!existsSync(frontendPath)) {
  console.log(`check:contracts: no está ${frontendPath}; se omite la comparación.`);
  process.exit(0);
}

const backend = read(backendPath);
const at = backend.indexOf(MARKER);
if (at === -1) {
  console.error(`check:contracts: falta la línea "${MARKER.trim()}" en ${backendPath}.`);
  process.exit(1);
}
const copy = backend.slice(at + MARKER.length);
const original = read(frontendPath);

if (copy !== original) {
  const a = copy.split("\n");
  const b = original.split("\n");
  const line = a.findIndex((l, i) => l !== b[i]);
  console.error(`check:contracts: backend/src/contracts.ts difiere del frontend (primera diferencia en la línea ${line + 1} de la copia).`);
  console.error(`  backend : ${a[line] ?? "<fin>"}`);
  console.error(`  frontend: ${b[line] ?? "<fin>"}`);
  console.error("Copiá el archivo del frontend debajo del encabezado.");
  process.exit(1);
}

// contracts/option.ts es la fuente de verdad de Option y sus tipos (M0-B6, #22).
// Cada declaración exportada de ahí tiene que estar igual (sin comentarios ni espacios) en las dos copias.
const optionPath = fileURLToPath(new URL("../../contracts/option.ts", import.meta.url));
const normalize = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/\s+/g, " ").trim();
const declarations = (src) => {
  const out = new Map();
  for (const chunk of src.split(/^(?=export )/m)) {
    const name = /^export (?:type|interface|const) (\w+)/.exec(chunk)?.[1];
    if (name) out.set(name, normalize(chunk));
  }
  return out;
};
if (existsSync(optionPath)) {
  const source = declarations(read(optionPath));
  let bad = 0;
  for (const [label, text] of [["backend/src/contracts.ts", copy], ["frontend/src/lib/contracts.ts", original]]) {
    const mine = declarations(text);
    for (const [name, decl] of source) {
      if (mine.get(name) !== decl) {
        console.error(`check:contracts: ${label} no coincide con contracts/option.ts en "${name}".`);
        bad++;
      }
    }
  }
  if (bad) process.exit(1);
  console.log(`check:contracts: OK, ${source.size} declaraciones de contracts/option.ts coinciden en ambas copias.`);
}
console.log("check:contracts: OK, los contratos coinciden.");
