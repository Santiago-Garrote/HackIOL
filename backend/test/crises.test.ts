import { describe, expect, it } from "vitest";
import { CRISES, getCrisis } from "../src/stress/crises.js";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

describe("crisis catalog", () => {
  it("has unique ids", () => {
    expect(new Set(CRISES.map((c) => c.id)).size).toBe(CRISES.length);
  });

  it.each(CRISES)("$id has valid dates and tags", (c) => {
    for (const d of [c.date, c.window.from, c.window.to]) expect(d).toMatch(ISO);
    expect(c.window.from <= c.date).toBe(true);
    expect(c.window.to > c.date).toBe(true);
    expect(c.tags.length).toBeGreaterThan(0);
  });

  it("looks crises up by id", () => {
    expect(getCrisis("paso-2019")?.name).toBe("PASO 2019");
    expect(getCrisis("nope")).toBeUndefined();
  });
});
