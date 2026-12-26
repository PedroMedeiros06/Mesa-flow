import { describe, expect, it } from "vitest";
import { nextStatus, orderInputSchema, orderTotals, orderTransitions, previousStatus, storefrontOrderInputSchema, unitPrice } from "./orders.js";

describe("unitPrice", () => {
  it("usa o promocional quando existe e soma os adicionais", () => {
    expect(unitPrice({ priceCents: 3000, promoPriceCents: null }, [])).toBe(3000);
    expect(unitPrice({ priceCents: 3000, promoPriceCents: 2500 }, [{ priceCents: 400 }, { priceCents: 150 }])).toBe(3050);
  });
});

describe("orderTotals", () => {
  it("sem desconto", () => {
    expect(orderTotals([1000, 2550])).toEqual({ subtotalCents: 3550, discountCents: 0, deliveryFeeCents: 0, totalCents: 3550 });
  });
  it("percentual arredonda para o centavo mais próximo", () => {
    // 10% de 33,35 = 3,335 vira 3,34
    expect(orderTotals([3335], { kind: "percentual", value: 10 })).toEqual({
      subtotalCents: 3335,
      discountCents: 334,
      deliveryFeeCents: 0,
      totalCents: 3001,
    });
  });
  it("desconto em valor nunca passa do subtotal", () => {
    expect(orderTotals([1000], { kind: "valor", value: 5000 }).totalCents).toBe(0);
    expect(orderTotals([1000], { kind: "valor", value: 250 }).totalCents).toBe(750);
  });
  it("a taxa de entrega soma no total e não entra no desconto", () => {
    expect(orderTotals([1000], null, 800)).toEqual({ subtotalCents: 1000, discountCents: 0, deliveryFeeCents: 800, totalCents: 1800 });
    expect(orderTotals([1000], { kind: "percentual", value: 100 }, 800).totalCents).toBe(800);
  });
});

describe("passos do pedido", () => {
  it("entrega passa por \"saiu\"; os outros vão direto para entregue", () => {
    const caminho = (entrega: boolean) => {
      const passos: string[] = ["novo"];
      for (let s = nextStatus("novo", entrega); s; s = nextStatus(s, entrega)) passos.push(s);
      return passos;
    };
    expect(caminho(false)).toEqual(["novo", "preparo", "pronto", "entregue"]);
    expect(caminho(true)).toEqual(["novo", "preparo", "pronto", "saiu", "entregue"]);
    expect(orderTransitions("pronto", false)).not.toContain("saiu");
    expect(orderTransitions("pronto", true)).not.toContain("entregue");
  });
  it("voltar um passo é sempre um caminho permitido", () => {
    for (const s of ["preparo", "pronto", "saiu"] as const) expect(orderTransitions(s, true)).toContain(previousStatus(s));
    expect(previousStatus("novo")).toBeUndefined();
    expect(previousStatus("entregue")).toBeUndefined();
  });
});

describe("orderInputSchema", () => {
  const base = {
    clientRequestId: "8d4f8a39-7b4f-4f43-9d55-3a1d1d1b2f10",
    paymentMethod: "pix",
    items: [{ productId: "1d4f8a39-7b4f-4f43-9d55-3a1d1d1b2f10", quantity: 2 }],
  };
  it("preenche os padrões", () => {
    const r = orderInputSchema.parse(base);
    expect(r).toMatchObject({ customerName: "", discount: null, receivedCents: null });
    expect(r.items[0]).toMatchObject({ addonIds: [], removedIngredientIds: [], notes: "" });
  });
  it("recusa pedido vazio, quantidade zero e ingrediente tirado repetido", () => {
    expect(orderInputSchema.safeParse({ ...base, items: [] }).success).toBe(false);
    expect(orderInputSchema.safeParse({ ...base, items: [{ ...base.items[0], quantity: 0 }] }).success).toBe(false);
    const repetido = { ...base.items[0], removedIngredientIds: [base.clientRequestId, base.clientRequestId] };
    expect(orderInputSchema.safeParse({ ...base, items: [repetido] }).success).toBe(false);
  });
  it("percentual acima de 100 é recusado", () => {
    expect(orderInputSchema.safeParse({ ...base, discount: { kind: "percentual", value: 101 } }).success).toBe(false);
  });
});

describe("storefrontOrderInputSchema", () => {
  const base = {
    clientRequestId: "8d4f8a39-7b4f-4f43-9d55-3a1d1d1b2f10",
    customerName: "Bia",
    customerPhone: "(11) 98888-7777",
    paymentMethod: "dinheiro",
    items: [{ productId: "1d4f8a39-7b4f-4f43-9d55-3a1d1d1b2f10", quantity: 1 }],
  };
  it("guarda o telefone só com dígitos e não tem desconto", () => {
    const r = storefrontOrderInputSchema.parse({ ...base, discount: { kind: "valor", value: 100 } });
    expect(r.customerPhone).toBe("11988887777");
    expect(r).not.toHaveProperty("discount");
  });
  it("sem entrega é retirada; com entrega exige bairro, rua e número, e o CEP é opcional", () => {
    expect(storefrontOrderInputSchema.parse(base).delivery).toBeNull();
    const entrega = { areaId: base.clientRequestId, street: " Rua A ", number: "10" };
    expect(storefrontOrderInputSchema.parse({ ...base, delivery: entrega }).delivery).toEqual({
      areaId: base.clientRequestId, cep: "", street: "Rua A", number: "10", complement: "", reference: "",
    });
    expect(storefrontOrderInputSchema.parse({ ...base, delivery: { ...entrega, cep: "05422-010" } }).delivery?.cep).toBe("05422010");
    const erros = storefrontOrderInputSchema.safeParse({ ...base, delivery: { areaId: "", street: "", number: " ", cep: "123" } });
    expect(erros.error?.issues.map((i) => i.path.join(".")).sort()).toEqual(["delivery.areaId", "delivery.cep", "delivery.number", "delivery.street"]);
  });
  it("exige nome e telefone com DDD", () => {
    expect(storefrontOrderInputSchema.safeParse({ ...base, customerPhone: "98888-7777" }).success).toBe(false);
    expect(storefrontOrderInputSchema.safeParse({ ...base, customerName: " " }).success).toBe(false);
  });
});
