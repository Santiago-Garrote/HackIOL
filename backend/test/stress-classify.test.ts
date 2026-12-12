import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyHeadline } from "../src/stress/classify.js";

beforeEach(() => {
  // Sin key: nunca hay llamadas reales a la red, aunque el entorno tenga una.
  vi.stubEnv("ANTHROPIC_API_KEY", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("classifyHeadline por palabras clave", () => {
  it.each([
    ["El dólar salta 30% tras las elecciones", "paso-2023"],
    ["Levantan el cepo cambiario", "cepo-2015"],
    ["Corrida cambiaria y vuelta al FMI", "corrida-2018"],
    ["Devaluación del 50% y ajuste fiscal del nuevo gobierno", "devaluacion-2023"],
    ["Sorpresa electoral en las PASO: reperfilan la deuda", "paso-2019"],
    ["Derrota oficialista en las legislativas", "elecciones-2021"],
    ["Milei gana las PASO y el BCRA devalúa", "paso-2023"],
  ])("%s → %s", async (headline, id) => {
    const r = await classifyHeadline(headline);
    expect(r.method).toBe("palabras-clave");
    expect(r.crisis?.id).toBe(id);
    expect(r.reason).toContain(r.crisis!.name);
  });

  it.each(["Messi gana otro mundial", "llueve en Córdoba"])("%s → sin precedente", async (headline) => {
    const r = await classifyHeadline(headline);
    expect(r).toEqual({
      crisis: null,
      reason: "Ningún caso del catálogo se parece a este titular",
      method: "palabras-clave",
    });
  });
});

function fakeFetch(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch & {
    mock: { calls: [string, RequestInit][] };
  };
}

const textReply = (text: string) => ({ content: [{ type: "text", text }] });

describe("classifyHeadline con IA", () => {
  it("usa el id que devuelve la IA y llama a la Messages API", async () => {
    const fetchImpl = fakeFetch(
      textReply('{"id": "corrida-2018", "reason": "Es una disparada del dólar con salida de capitales, como en 2018."}'),
    );
    const r = await classifyHeadline("Se van los capitales y vuela el dólar", { apiKey: "test-key", fetchImpl });
    expect(r.method).toBe("ia");
    expect(r.crisis?.id).toBe("corrida-2018");
    expect(r.reason).toBe("Es una disparada del dólar con salida de capitales, como en 2018.");

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("test-key");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe("claude-haiku-5-5");
    expect(sent.messages[0].content).toContain("cepo-2015");
    expect(sent.messages[0].content).toContain("Se van los capitales y vuela el dólar");
  });

  it("toma la key de ANTHROPIC_API_KEY y acepta JSON envuelto en texto", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "env-key");
    const fetchImpl = fakeFetch(textReply('```json\n{"id": "cepo-2015", "reason": "Se liberan los controles."}\n```'));
    const r = await classifyHeadline("Liberan el mercado de cambios", { fetchImpl });
    expect(r.crisis?.id).toBe("cepo-2015");
    expect((fetchImpl.mock.calls[0][1].headers as Record<string, string>)["x-api-key"]).toBe("env-key");
  });

  it("id null → sin precedente, con la explicación de la IA", async () => {
    const fetchImpl = fakeFetch(textReply('{"id": null, "reason": "Nada que ver con el mercado."}'));
    const r = await classifyHeadline("Messi gana otro mundial", { apiKey: "k", fetchImpl });
    expect(r).toEqual({ crisis: null, reason: "Nada que ver con el mercado.", method: "ia" });
  });

  it("id que no está en el catálogo → null", async () => {
    const fetchImpl = fakeFetch(textReply('{"id": "hiperinflacion-1989", "reason": "Como en el 89."}'));
    const r = await classifyHeadline("Hiperinflación", { apiKey: "k", fetchImpl });
    expect(r.crisis).toBeNull();
    expect(r.method).toBe("ia");
    expect(r.reason).toBe("Ningún caso del catálogo se parece a este titular");
  });

  it.each([
    ["status no-2xx", () => fakeFetch({ error: { type: "overloaded_error" } }, 529)],
    ["JSON inválido", () => fakeFetch(textReply("no sé, capaz la corrida"))],
    [
      "error de red",
      () =>
        vi.fn(async () => {
          throw new TypeError("fetch failed");
        }) as unknown as typeof fetch,
    ],
  ])("%s → cae a palabras clave", async (_name, make) => {
    const r = await classifyHeadline("Levantan el cepo cambiario", { apiKey: "k", fetchImpl: make() });
    expect(r.method).toBe("palabras-clave");
    expect(r.crisis?.id).toBe("cepo-2015");
  });
});
