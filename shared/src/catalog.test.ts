import { describe, expect, it } from "vitest";
import { addonLabel, choiceHint, productInputSchema, wrongChoice } from "./catalog.js";

const produto = (extra: object) => ({ categoryId: "11111111-1111-4111-8111-111111111111", name: "Marmita", priceCents: 2000, ...extra });
const erros = (extra: object) => {
  const r = productInputSchema.safeParse(produto(extra));
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("escolhas do produto", () => {
  it("explica quantas escolher", () => {
    expect(choiceHint({ min: 1, max: 1 })).toBe("Escolha 1");
    expect(choiceHint({ min: 0, max: 2 })).toBe("Escolha até 2");
    expect(choiceHint({ min: 1, max: 3 })).toBe("Escolha de 1 a 3");
  });

  it("aponta o primeiro grupo com escolhas de menos ou de mais", () => {
    const grupos = [{ id: "p", name: "Proteína", min: 1, max: 1, repeat: false }, { id: "a", name: "Acompanhamento", min: 0, max: 2, repeat: false }];
    const opcoes = [["p1", "p"], ["p2", "p"], ["a1", "a"], ["a2", "a"], ["a3", "a"], ["solto", null]].map(([id, groupId]) => ({ id: id!, groupId: groupId ?? null }));
    const errado = (...ids: string[]) => wrongChoice(grupos, opcoes, ids)?.id;
    expect(errado()).toBe("p");
    expect(errado("solto")).toBe("p");
    expect(errado("p1", "p2")).toBe("p");
    expect(errado("p1", "a1", "a2", "a3")).toBe("a");
    expect(errado("p1", "solto")).toBeUndefined();
  });

  it("repetir a opção só vale no grupo que aceita, e cada unidade conta", () => {
    const opcoes = [{ id: "f", groupId: "s" }, { id: "c", groupId: "s" }];
    const errado = (repeat: boolean, ...ids: string[]) => wrongChoice([{ id: "s", name: "Sabor", min: 3, max: 3, repeat }], opcoes, ids)?.id;
    expect(errado(true, "f", "f", "c")).toBeUndefined();
    expect(errado(true, "f", "c")).toBe("s");
    expect(errado(true, "f", "f", "f", "c")).toBe("s");
    expect(errado(false, "f", "f", "c")).toBe("s");
    expect(erros({ groups: [{ name: "Sabor", min: 5, max: 5, repeat: true }], addons: [{ name: "Frango", priceCents: 0, group: 0 }] })).toEqual([]);
    expect(addonLabel({ name: "Frango", group: "Sabor", quantity: 2 })).toBe("Sabor: 2× Frango");
  });

  it("recusa grupo sem opções suficientes, faixa invertida e grupo inexistente", () => {
    const g = { name: "Proteína", min: 1, max: 1 };
    expect(erros({ groups: [g], addons: [{ name: "Frango", priceCents: 0, group: 0 }] })).toEqual([]);
    expect(erros({ groups: [g] })).toEqual(["groups.0.options"]);
    expect(erros({ groups: [{ ...g, max: 2 }], addons: [{ name: "Frango", priceCents: 0, group: 0 }] })).toEqual(["groups.0.options"]);
    expect(erros({ groups: [{ ...g, min: 3 }] })).toContain("groups.0.max");
    expect(erros({ addons: [{ name: "Frango", priceCents: 0, group: 0 }] })).toEqual(["addons.0.group"]);
  });

  it("ingrediente e quantidade andam juntos", () => {
    const ingredientId = "22222222-2222-4222-8222-222222222222";
    expect(erros({ addons: [{ name: "Bacon", priceCents: 0, ingredientId }] })).toEqual(["addons.0.quantityMilli"]);
    expect(erros({ addons: [{ name: "Bacon", priceCents: 0, ingredientId, quantityMilli: 50 }] })).toEqual([]);
  });

  it("mostra a escolha com o nome do grupo", () => {
    expect(addonLabel({ name: "Carne", group: "Proteína" })).toBe("Proteína: Carne");
    expect(addonLabel({ name: "Bacon" })).toBe("+ Bacon");
  });
});
