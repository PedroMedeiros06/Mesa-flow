import { describe, expect, it } from "vitest";
import { deliveryAreasInputSchema, placeKey, splitDistricts } from "./delivery.js";

describe("entrega", () => {
  it("compara lugares sem acento, maiúscula ou pontuação", () => {
    expect(placeKey("  Jd.  São Luís ")).toBe("jd sao luis");
    expect(placeKey("...")).toBe("");
  });

  it("separa bairros por linha, vírgula ou ponto e vírgula, sem repetir", () => {
    expect(splitDistricts("Pinheiros\nVila  Madalena, pinheiros;\n\nItaim")).toEqual(["Pinheiros", "Vila Madalena", "Itaim"]);
  });

  it("aceita entrega grátis e recusa taxa negativa, alta demais ou lista vazia", () => {
    const base = { state: "SP", city: "São Paulo", districts: ["Pinheiros"] };
    expect(deliveryAreasInputSchema.safeParse({ ...base, feeCents: 0 }).success).toBe(true);
    for (const ruim of [{ feeCents: -1 }, { feeCents: 20_001 }, { feeCents: 500, districts: [] }, { feeCents: 500, state: "XX" }]) {
      expect(deliveryAreasInputSchema.safeParse({ ...base, ...ruim }).success).toBe(false);
    }
  });
});
