import { describe, expect, it } from "vitest";
import { productInputSchema, type IngredientOption, type Product } from "@mesaflow/shared";
import { adicionaisDe, fichaDe, gruposDe, montarPartes, mudarNome, novoAdicional, tamanhosDe, type Formulario } from "./formulario";

const uuid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const estoque: IngredientOption[] = [
  { id: uuid(1), name: "Bacon", unit: "kg" },
  { id: uuid(2), name: "Massa", unit: "un" },
  { id: uuid(3), name: "Catupiry", unit: "kg" },
];
const pizza: Product = {
  id: uuid(9), categoryId: uuid(8), name: "Calabresa", description: "", priceCents: 4000, promoPriceCents: null, active: true, weekdays: [], images: [], groups: [],
  sizes: [{ id: uuid(4), name: "Média", priceCents: 4000, promoPriceCents: null }, { id: uuid(5), name: "Grande", priceCents: 6000, promoPriceCents: 5500 }],
  addons: [
    { id: uuid(6), name: "Bacon", priceCents: 500, active: true, groupId: null, ingredientId: uuid(1), quantityMilli: 200, sizeValues: [{ priceCents: 500, quantityMilli: 200 }, { priceCents: 900, quantityMilli: 300 }] },
    { id: uuid(7), name: "Borda recheada", priceCents: 800, active: true, groupId: null, ingredientId: uuid(3), quantityMilli: 150, sizeValues: null },
  ],
  recipe: [{ ingredientId: uuid(2), name: "Massa", unit: "un", quantityMilli: 1000, removable: false, sizeQuantities: [1000, 1500] }],
};
const form = (p: Product): Formulario => ({
  preco: "", promo: "", tamanhos: tamanhosDe(p), adicionais: adicionaisDe(p, estoque), grupos: gruposDe(p), ficha: fichaDe(p), ingredientes: estoque,
});

describe("formulário do produto", () => {
  it("abrir e salvar sem mexer não muda nada", () => {
    const { partes, erros } = montarPartes(form(pizza));
    expect(erros).toEqual({});
    expect(partes.sizes).toEqual(pizza.sizes);
    expect(partes.addons).toEqual(pizza.addons.map(({ groupId, ...a }) => ({ ...a, group: groupId })));
    expect(partes.recipe).toEqual([{ ingredientId: uuid(2), quantityMilli: 1000, removable: false, sizeQuantities: [1000, 1500] }]);
    expect(productInputSchema.safeParse({ categoryId: uuid(8), name: "Calabresa", ...partes }).success).toBe(true);
  });

  it("o nome liga ao estoque sozinho; o ingrediente escolhido à parte não muda com o nome", () => {
    const a = novoAdicional(null);
    expect(mudarNome(a, "bácon", estoque)).toEqual({ nome: "bácon", ingredienteId: uuid(1) });
    expect(mudarNome({ ...a, ingredienteId: uuid(1) }, "Bacon crocante", estoque).ingredienteId).toBeNull();
    expect(mudarNome({ ...a, manual: true, ingredienteId: uuid(3) }, "Borda", estoque)).toEqual({ nome: "Borda" });
    expect(adicionaisDe(pizza, estoque).map((x) => x.manual)).toEqual([false, true]);
  });

  it("gramas no adicional; vazio é erro e 0 não desconta", () => {
    const com = (quantidade: string) =>
      montarPartes({ ...form({ ...pizza, sizes: [], addons: [], recipe: [] }), preco: "10", adicionais: [{ ...novoAdicional(null), nome: "Bacon", ingredienteId: uuid(1), quantidade }] });
    expect(com("300").partes.addons![0]).toMatchObject({ ingredientId: uuid(1), quantityMilli: 300 });
    expect(Object.keys(com("").erros)).toEqual(["addons.0.quantityMilli"]);
    expect(com("0")).toMatchObject({ erros: {}, partes: { addons: [{ ingredientId: null, quantityMilli: null }] } });
  });

  it("tirar um tamanho leva junto os valores dele, não os do vizinho", () => {
    const f = form(pizza);
    const { partes } = montarPartes({ ...f, tamanhos: f.tamanhos.slice(1) });
    expect(partes.recipe![0]!.sizeQuantities).toEqual([1500]);
    expect(partes.addons![0]!.sizeValues).toEqual([{ priceCents: 900, quantityMilli: 300 }]);
  });
});
