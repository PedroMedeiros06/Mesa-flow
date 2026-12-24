import { describe, expect, it } from "vitest";
import { cobranca, destinoDo } from "./entrega";

const limpo = (t: string) => t.replace(/\u00a0/g, " ");

describe("pedido com entrega", () => {
  it("diz para onde o pedido vai", () => {
    const base = { tabLabel: null, deliveryAddress: null, origin: "vitrine" as const };
    const endereco = { cep: "", street: "Rua A", number: "1", complement: "", reference: "", district: "Lapa", city: "São Paulo", state: "SP" };
    expect(destinoDo({ ...base, deliveryAddress: endereco })).toBe("Entrega");
    expect(destinoDo(base)).toBe("Retirada");
    expect(destinoDo({ ...base, origin: "balcao" })).toBe("Balcão");
    expect(destinoDo({ ...base, origin: "mesa", tabLabel: "Mesa 4" })).toBe("Mesa 4");
  });

  it("diz quanto receber e o que levar", () => {
    const p = { totalCents: 4690, paymentMethod: "dinheiro" as const, receivedCents: 5000, changeCents: 310 };
    expect(limpo(cobranca(p))).toBe("Receber R$ 46,90 em dinheiro. Levar R$ 3,10 de troco para R$ 50,00.");
    expect(limpo(cobranca({ ...p, receivedCents: null, changeCents: 0 }))).toBe("Receber R$ 46,90 em dinheiro.");
    expect(limpo(cobranca({ ...p, paymentMethod: "pix", receivedCents: null, changeCents: 0 }))).toBe("Receber R$ 46,90 por Pix.");
    expect(limpo(cobranca({ ...p, paymentMethod: "credito", receivedCents: null, changeCents: 0 }))).toBe("Receber R$ 46,90 no crédito. Levar a maquininha.");
  });
});
