import { describe, expect, it } from "vitest";
import { addressLines, deliveryAreasInputSchema, findArea, placeKey, splitDistricts } from "./delivery.js";

describe("entrega", () => {
  it("compara lugares sem acento, maiúscula ou pontuação", () => {
    expect(placeKey("  Jd.  São Luís ")).toBe("jd sao luis");
    expect(placeKey("...")).toBe("");
  });

  it("separa bairros por linha, vírgula ou ponto e vírgula, sem repetir", () => {
    expect(splitDistricts("Pinheiros\nVila  Madalena, pinheiros;\n\nItaim")).toEqual(["Pinheiros", "Vila Madalena", "Itaim"]);
  });

  it("acha o bairro do CEP mesmo abreviado, sem confundir cidade ou estado", () => {
    const areas = [
      { state: "SP", city: "São Paulo", district: "Jd. Paulista" },
      { state: "SP", city: "São Paulo", district: "Vila Madalena" },
      { state: "SP", city: "Santos", district: "Gonzaga" },
      { state: "SP", city: "São Paulo", district: "N. Sra. do Ó" },
    ];
    const achar = (district: string, city = "São Paulo", state = "SP") => findArea(areas, { state, city, district })?.district;
    expect(achar("Jardim Paulista")).toBe("Jd. Paulista");
    expect(achar("Vl Madalena")).toBe("Vila Madalena");
    expect(achar("Nossa Senhora do O")).toBe("N. Sra. do Ó");
    expect(achar("Gonzaga")).toBeUndefined();
    expect(achar("Gonzaga", "SANTOS")).toBe("Gonzaga");
    expect(achar("Gonzaga", "Santos", "RJ")).toBeUndefined();
    // Cidade pequena, de um CEP só: o ViaCEP não diz o bairro.
    expect(achar("")).toBeUndefined();
  });

  it("escreve o endereço em duas linhas, sem buraco no que não foi preenchido", () => {
    const a = { cep: "05422010", street: "Rua dos Pinheiros", number: "870", complement: "apto 12", reference: "", district: "Pinheiros", city: "São Paulo", state: "SP" };
    expect(addressLines(a)).toEqual(["Rua dos Pinheiros, 870, apto 12", "Pinheiros, São Paulo/SP, CEP 05422-010"]);
    expect(addressLines({ ...a, cep: "", complement: "" })).toEqual(["Rua dos Pinheiros, 870", "Pinheiros, São Paulo/SP"]);
  });

  it("aceita entrega grátis e recusa taxa negativa, alta demais ou lista vazia", () => {
    const base = { state: "SP", city: "São Paulo", districts: ["Pinheiros"] };
    expect(deliveryAreasInputSchema.safeParse({ ...base, feeCents: 0 }).success).toBe(true);
    for (const ruim of [{ feeCents: -1 }, { feeCents: 20_001 }, { feeCents: 500, districts: [] }, { feeCents: 500, state: "XX" }]) {
      expect(deliveryAreasInputSchema.safeParse({ ...base, ...ruim }).success).toBe(false);
    }
  });
});
