import { describe, expect, it } from "vitest";
import type { DeliveryArea } from "@mesaflow/shared";
import { jaCadastrados, listarComTaxa, nomeDaArea, porCidade, resumoParaCliente, situacao, textoTaxa } from "./taxas";

const a = (district: string, feeCents: number, city = "São Paulo", state = "SP"): DeliveryArea => ({
  id: crypto.randomUUID(), state, city, district, feeCents,
});
// O formatMoney usa espaço fixo entre "R$" e o número.
const limpo = (t: string) => t.replace(/\u00a0/g, " ");

describe("tela Entrega", () => {
  it("taxa zero é entrega grátis", () => {
    expect(textoTaxa(0)).toBe("Grátis");
    expect(limpo(textoTaxa(850))).toBe("R$ 8,50");
  });

  it("agrupa por cidade sem misturar cidades iguais de estados diferentes", () => {
    const g = porCidade([a("Centro", 500, "Bom Jesus", "PI"), a("Centro", 500, "Bom Jesus", "SC"), a("Lapa", 1), a("Moema", 1, "sao paulo")]);
    expect(g.map((x) => [x.city, x.state, x.areas.length])).toEqual([["Bom Jesus", "PI", 1], ["Bom Jesus", "SC", 1], ["São Paulo", "SP", 2]]);
  });

  it("acha os já cadastrados mesmo escritos de outro jeito, só na mesma cidade", () => {
    const areas = [a("Vila Madalena", 800), a("Moema", 800), a("Moema", 900, "Santos")];
    const achados = jaCadastrados(areas, { state: "SP", city: "SAO PAULO", districts: ["vila  madalena", "Lapa", "MOEMA"] });
    expect(achados).toEqual(areas.slice(0, 2));
    expect(jaCadastrados(areas, { state: "RJ", city: "São Paulo", districts: ["Moema"] })).toEqual([]);
  });

  it("lista os nomes com a taxa e resume quando são muitos", () => {
    expect(limpo(listarComTaxa([a("Moema", 800)]))).toBe("Moema (R$ 8,00)");
    expect(limpo(listarComTaxa([a("Moema", 800), a("Lapa", 0)]))).toBe("Moema (R$ 8,00) e Lapa (Grátis)");
    expect(limpo(listarComTaxa([a("A1", 100), a("B1", 100), a("C1", 100)], 2))).toBe("A1 (R$ 1,00), B1 (R$ 1,00) e mais 1");
  });

  it("situação: desligada, sem taxa e com taxas", () => {
    expect(situacao({ enabled: false, areas: [] })).toEqual({ titulo: "Só retirada no local", texto: "O cardápio online avisa o cliente que é só retirada." });
    expect(situacao({ enabled: false, areas: [a("Lapa", 1)] }).texto).toContain("ficam guardadas");
    expect(situacao({ enabled: true, areas: [] }).titulo).toBe("Por enquanto, só retirada no local");
    const texto = (...areas: DeliveryArea[]) => limpo(situacao({ enabled: true, areas }).texto);
    expect(situacao({ enabled: true, areas: [a("Lapa", 1)] }).titulo).toBe("Entrega em 1 bairro");
    expect(texto(a("Lapa", 500), a("Moema", 1500))).toBe("Taxas de R$ 5,00 a R$ 15,00.");
    expect(texto(a("Lapa", 0), a("Moema", 1500, "Santos"))).toBe("Taxas de grátis a R$ 15,00, em 2 cidades.");
    expect(texto(a("Lapa", 800), a("Moema", 800))).toBe("Taxa de R$ 8,00.");
    expect(texto(a("Lapa", 0))).toBe("Entrega grátis.");
  });

  it("resume a entrega para o cliente", () => {
    const r = (...areas: DeliveryArea[]) => limpo(resumoParaCliente(areas));
    expect(r(a("Lapa", 800))).toBe("Entregamos em Lapa por R$ 8,00");
    expect(r(a("Lapa", 800), a("Moema", 500))).toBe("Entregamos em 2 bairros, a partir de R$ 5,00");
    expect(r(a("Lapa", 0), a("Moema", 500))).toBe("Entregamos em 2 bairros, alguns com entrega grátis");
    expect(r(a("Lapa", 0), a("Moema", 0))).toBe("Entrega grátis em 2 bairros");
  });

  it("a cidade só aparece no nome do bairro quando há mais de uma", () => {
    const uma = [a("Centro", 1), a("Lapa", 1)];
    expect(nomeDaArea(uma[0]!, uma)).toBe("Centro");
    const duas = [a("Centro", 1), a("Centro", 1, "Santos")];
    expect(duas.map((x) => nomeDaArea(x, duas))).toEqual(["Centro, São Paulo/SP", "Centro, Santos/SP"]);
  });
});
