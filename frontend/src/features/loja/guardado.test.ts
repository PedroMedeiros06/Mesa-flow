import { describe, expect, it } from "vitest";
import type { SellableMenu, SellableProduct } from "@mesaflow/shared";
import { escolhasDa, nomeDaLinha, precoUnitario, type LinhaCarrinho } from "../pedidos/carrinho";
import { atualizarCarrinho } from "./guardado";

const opcao = (id: string, groupId: string | null, soldOut = false) => ({ id, name: id, priceCents: 0, groupId, soldOut, bySize: null });
const marmita: SellableProduct = {
  id: "m", name: "Marmita", description: "", priceCents: 2000, promoPriceCents: null, imageUrl: null, removable: [], sizes: [], soldOut: false,
  groups: [{ id: "g", name: "Proteína", min: 1, max: 1, repeat: false }],
  addons: [opcao("Frango", "g"), opcao("Carne", "g"), opcao("Ovo", null)],
};
const menu = (p: SellableProduct): SellableMenu => ({ categories: [{ id: "c", name: "C", products: [p] }] });
const linha = (chave: string, ...addonIds: string[]): LinhaCarrinho => ({ chave, produto: marmita, quantidade: 1, tamanhoId: null, addonIds, removidos: [], obs: "" });

describe("sacola quando o cardápio muda", () => {
  it("sem mudança, tudo fica", () => {
    const r = atualizarCarrinho([linha("a", "Frango"), linha("b", "Carne", "Ovo")], menu(marmita));
    expect(r.novas.map((l) => l.addonIds)).toEqual([["Frango"], ["Carne", "Ovo"]]);
    expect(r.avisos).toEqual([]);
  });

  it("acabou a opção obrigatória: a linha sai com aviso, mesmo com outra igual na sacola", () => {
    const semCarne = { ...marmita, addons: [opcao("Frango", "g"), opcao("Carne", "g", true), opcao("Ovo", null)] };
    const r = atualizarCarrinho([linha("a", "Frango"), linha("b", "Carne")], menu(semCarne));
    expect(r.novas.map((l) => l.addonIds)).toEqual([["Frango"]]);
    expect(r.avisos).toEqual(["Carne acabou, e Marmita saiu da sacola. Adicione de novo com outra opção."]);
  });

  it("acabou um adicional: a linha fica sem ele, e o cliente fica sabendo", () => {
    const semOvo = { ...marmita, addons: [opcao("Frango", "g"), opcao("Carne", "g"), opcao("Ovo", null, true)] };
    const r = atualizarCarrinho([linha("a", "Frango", "Ovo")], menu(semOvo));
    expect(r.novas.map((l) => l.addonIds)).toEqual([["Frango"]]);
    expect(r.avisos).toEqual(["Ovo acabou e saiu de Marmita."]);
  });

  it("acabou o produto", () => {
    const r = atualizarCarrinho([linha("a", "Frango")], menu({ ...marmita, soldOut: true }));
    expect(r).toEqual({ novas: [], avisos: ["Marmita acabou e saiu da sacola."] });
  });

  it("sabor repetido: cobra e mostra cada unidade", () => {
    const kit = { ...marmita, groups: [{ id: "g", name: "Sabor", min: 3, max: 3, repeat: true }], addons: [opcao("Frango", "g"), { ...opcao("Carne", "g"), priceCents: 100 }] };
    const l = { ...linha("a", "Carne", "Frango", "Carne"), produto: kit };
    expect(escolhasDa(l)).toEqual(["Sabor: Frango", "Sabor: 2× Carne"]);
    expect(precoUnitario(l)).toBe(2200);
    expect(atualizarCarrinho([l], menu(kit)).novas[0]!.addonIds).toEqual(["Carne", "Frango", "Carne"]);
  });

  it("tamanho: cobra o dele, com o adicional daquele tamanho, e sai com aviso quando acaba", () => {
    const tam = (id: string, priceCents: number, soldOut = false) => ({ id, name: id, priceCents, promoPriceCents: null, soldOut });
    const pizza = {
      ...marmita, name: "Pizza", groups: [], sizes: [tam("Média", 4000), tam("Grande", 6000)],
      addons: [{ ...opcao("Bacon", null), priceCents: 500, bySize: { Média: { priceCents: 500, soldOut: false }, Grande: { priceCents: 900, soldOut: false } } }],
    };
    const l = { ...linha("a", "Bacon"), produto: pizza, tamanhoId: "Grande" };
    expect(precoUnitario(l)).toBe(6900);
    expect(nomeDaLinha(l)).toBe("Pizza (Grande)");
    expect(atualizarCarrinho([l], menu(pizza)).novas[0]!.tamanhoId).toBe("Grande");
    const semGrande = { ...pizza, sizes: [tam("Média", 4000), tam("Grande", 6000, true)] };
    expect(atualizarCarrinho([l], menu(semGrande))).toEqual({ novas: [], avisos: ["Pizza (Grande) acabou e saiu da sacola. Escolha outro tamanho."] });
  });

  it("escolha aparece com o grupo; adicional, com o sinal de mais", () => {
    expect(escolhasDa(linha("a", "Ovo", "Frango"))).toEqual(["Proteína: Frango", "+ Ovo"]);
  });
});
