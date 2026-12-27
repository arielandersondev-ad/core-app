import { describe, expect, it } from "vitest";
import { parsePreference } from "./preferences";

describe("Fondo de hormiguero", () => {
  it.each([null, "{", "null", '{"intensity":"toString","motion":"false"}'])(
    "usa valores seguros al leer %s",
    (value) => {
      expect(parsePreference(value)).toEqual({ intensity: "normal", motion: true });
    },
  );
  it.each(["soft", "normal", "strong", "classic"])("recupera %s y la pausa", (intensity) => {
    const settings = { intensity, motion: false };
    expect(parsePreference(JSON.stringify(settings))).toEqual(settings);
  });
});
