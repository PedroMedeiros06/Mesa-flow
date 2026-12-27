import { describe, expect, it } from "vitest";
import type { SellableMenu, SellableProduct } from "@mesaflow/shared";
import { buscar, destaques, iniciais } from "./vitrine";

const p = (id: string, name: string, extra: Partial<SellableProduct> = {}): SellableProduct => ({
  id, name, description: "", priceCents: 1000, promoPriceCents: null, imageUrl: null, addons: [], groups: [], sizes: [], removable: [], soldOut: false, ...extra,
});
const menu: SellableMenu = {
  categories: [
    { id: "c1", name: "Porções", products: [p("1", "Fritas"), p("2", "Pão de alho", { description: "Com queijo" })] },
    { id: "c2", name: "Bebidas", products: [p("3", "Chá"), p("4", "Suco"), p("5", "Água", { soldOut: true }), p("6", "Chope")] },
  ],
};
const nomes = (l: SellableProduct[]) => l.map((x) => x.name);

describe("vitrine", () => {
  it("iniciais pulam as palavras de ligação", () => {
    expect(iniciais("Cantina da Nona")).toBe("CN");
    expect(iniciais("Teste")).toBe("TE");
    expect(iniciais("  Óleo & Sal ")).toBe("ÓS");
    expect(iniciais("")).toBe("");
  });

  it("busca sem acento, por nome, descrição e categoria", () => {
    expect(nomes(buscar(menu, "pao"))).toEqual(["Pão de alho"]);
    expect(nomes(buscar(menu, "QUEIJO alho"))).toEqual(["Pão de alho"]);
    expect(nomes(buscar(menu, "porcoes"))).toEqual(["Fritas", "Pão de alho"]);
    expect(buscar(menu, "   ")).toEqual([]);
  });

  it("destaques: na ordem das vendas, sem esgotado nem produto fora do cardápio, até metade da lista", () => {
    expect(nomes(destaques({ menu, featured: ["6", "5", "1", "x", "2", "3"] }))).toEqual(["Chope", "Fritas", "Pão de alho"]);
    expect(destaques({ menu, featured: ["6"] })).toEqual([]);
    expect(destaques({ menu: { categories: [menu.categories[1]!] }, featured: ["3", "4", "6"] })).toEqual([]);
  });

  it("destaques de uma categoria: só os produtos dela", () => {
    const featured = ["1", "6", "5", "3", "4"];
    expect(nomes(destaques({ menu, featured }, "c2"))).toEqual(["Chope", "Chá"]);
    expect(destaques({ menu, featured }, "c1")).toEqual([]);
  });
});
