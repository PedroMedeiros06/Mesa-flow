import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { eq } from "drizzle-orm";
import { orderSchema, publicOrderSchema, storefrontSchema, type Ingredient, type Order } from "@mesaflow/shared";
import { AppModule } from "../../app.module.js";
import { TokenVerifier } from "../../auth/token-verifier.js";
import { configureApp } from "../../configure-app.js";
import { DB } from "../../db/database.module.js";
import { companies, products } from "../../db/schema.js";
import { StorageClient } from "../../storage/storage.client.js";
import { criarBancoDeTeste, criarRestaurante, type BancoDeTeste } from "../../testing/banco.js";
import { criarEmissorDeTokens } from "../../testing/tokens.js";
import { LIMITE_PEDIDOS } from "./limite.guard.js";

describe("vitrine", () => {
  let app: INestApplication;
  let banco: BancoDeTeste;
  let emitir: (sub: string) => Promise<string>;
  let dono: string;
  let empresa: string;
  let codigo: string;
  let queijo: Ingredient;
  let lasanha: string;

  const http = () => request(app.getHttpServer());
  const comDono = {
    get: (url: string) => http().get(url).set("Authorization", `Bearer ${dono}`),
    post: (url: string) => http().post(url).set("Authorization", `Bearer ${dono}`),
    put: (url: string) => http().put(url).set("Authorization", `Bearer ${dono}`),
  };
  // Cada teste usa um IP diferente para o limite de pedidos não vazar entre testes.
  let ip = 0;
  const pedir = (corpo: Record<string, unknown>, deIp = `10.0.0.${ip}`) =>
    http().post(`/api/storefront/${codigo}/orders`).set("X-Forwarded-For", deIp).send(corpo);
  const pedido = (extra: Record<string, unknown> = {}) => ({
    clientRequestId: randomUUID(),
    customerName: "Bia",
    customerPhone: "(11) 98888-7777",
    paymentMethod: "pix",
    items: [{ productId: lasanha, quantity: 1 }],
    ...extra,
  });

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    const emissor = await criarEmissorDeTokens();
    emitir = emissor.token;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DB)
      .useValue(banco.db)
      .overrideProvider(TokenVerifier)
      .useValue(emissor.verifier)
      .overrideProvider(StorageClient)
      .useValue({ publicUrl: (p: string) => `https://fotos/${p}`, upload: async () => {}, remove: async () => {} })
      .compile();
    app = moduleRef.createNestApplication();
    // Em produção atrás de proxy; aqui permite simular IPs diferentes.
    (app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void }).set("trust proxy", true);
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await banco.fechar();
  });

  beforeEach(async () => {
    ip++;
    await banco.limpar();
    const a = await criarRestaurante(banco, { nome: "Cantina da Nona" });
    empresa = a.companyId;
    dono = await emitir(a.authUserId);
    const [c] = await banco.db.select({ code: companies.code }).from(companies).where(eq(companies.id, empresa));
    codigo = c!.code;
    queijo = (await comDono.post("/api/stock/ingredients").send({ name: "Muçarela", unit: "kg", initialStockMilli: 300 })).body;
    const cat = await comDono.post("/api/catalog/categories").send({ name: "Massas" });
    lasanha = (
      await comDono
        .post("/api/catalog/products")
        .send({ categoryId: cat.body.id, name: "Lasanha", priceCents: 3000, recipe: [{ ingredientId: queijo.id, quantityMilli: 150 }] })
    ).body.id;
  });

  it("mostra o cardápio sem login, com produto esgotado marcado", async () => {
    const loja = storefrontSchema.parse((await http().get(`/api/storefront/${codigo}`).expect(200)).body);
    expect(loja.company).toEqual({ code: codigo, name: "Cantina da Nona", whatsapp: null, address: null });
    expect(loja.menu.categories[0]!.products[0]).toMatchObject({ name: "Lasanha", soldOut: false });

    await comDono.post(`/api/stock/ingredients/${queijo.id}/movements`).send({ kind: "perda", quantityMilli: 200 }).expect(201);
    const depois = storefrontSchema.parse((await http().get(`/api/storefront/${codigo}`).expect(200)).body);
    expect(depois.menu.categories[0]!.products[0]!.soldOut).toBe(true);
  });

  it("mostra o endereço em uma linha quando o cadastro tem rua e cidade", async () => {
    const endereco = async () => storefrontSchema.parse((await http().get(`/api/storefront/${codigo}`).expect(200)).body).company.address;
    await banco.db.update(companies).set({ addressStreet: "Rua A", addressNumber: "10" }).where(eq(companies.id, empresa));
    expect(await endereco()).toBeNull();
    await banco.db.update(companies).set({ addressCity: "Santos", addressState: "SP" }).where(eq(companies.id, empresa));
    expect(await endereco()).toBe("Rua A, 10, Santos/SP");
  });

  it("mais pedidos: do mais vendido para o menos, sem cancelado, fora de venda ou de outro restaurante", async () => {
    const cat = (await comDono.post("/api/catalog/categories").send({ name: "Bebidas" })).body.id;
    const criar = async (name: string) =>
      (await comDono.post("/api/catalog/products").send({ categoryId: cat, name, priceCents: 500 }).expect(201)).body.id as string;
    const [suco, cha, agua] = [await criar("Suco"), await criar("Chá"), await criar("Água")];
    const mais = async () => storefrontSchema.parse((await http().get(`/api/storefront/${codigo}`).expect(200)).body).featured;
    expect(await mais()).toEqual([]);

    await pedir(pedido({ items: [{ productId: suco, quantity: 2 }, { productId: cha, quantity: 5 }] })).expect(201);
    await pedir(pedido({ items: [{ productId: agua, quantity: 3 }] })).expect(201);
    const cancelado = (await pedir(pedido({ items: [{ productId: suco, quantity: 9 }] })).expect(201)).body;
    await comDono.post(`/api/orders/${cancelado.id}/cancel`).send({ reason: "Desistiu" }).expect(200);
    expect(await mais()).toEqual([cha, agua, suco]);

    await banco.db.update(products).set({ active: false }).where(eq(products.id, agua));
    expect(await mais()).toEqual([cha, suco]);

    const b = await criarRestaurante(banco);
    const [c] = await banco.db.select({ code: companies.code }).from(companies).where(eq(companies.id, b.companyId));
    expect((await http().get(`/api/storefront/${c!.code}`).expect(200)).body.featured).toEqual([]);
  });

  it("restaurante bloqueado ou código que não existe dá 404", async () => {
    await http().get("/api/storefront/999999").expect(404);
    await http().get("/api/storefront/abc").expect(400);
    await banco.db.update(companies).set({ status: "blocked" }).where(eq(companies.id, empresa));
    await http().get(`/api/storefront/${codigo}`).expect(404);
    await pedir(pedido()).expect(404);
  });

  it("pedido do celular entra na fila da cozinha como vitrine, com telefone, e o cliente acompanha", async () => {
    const res = await pedir(pedido({ notes: "Sem pressa" })).expect(201);
    const publico = publicOrderSchema.parse(res.body);
    expect(publico).toMatchObject({ number: 1, status: "novo", totalCents: 3000, company: { name: "Cantina da Nona" } });
    // Dados internos não vão para o cliente
    expect(res.body).not.toHaveProperty("customerPhone");
    expect(res.body).not.toHaveProperty("createdByName");

    const fila = (await comDono.get("/api/orders").expect(200)).body as Order[];
    expect(fila).toHaveLength(1);
    expect(fila[0]).toMatchObject({ origin: "vitrine", customerName: "Bia", customerPhone: "11988887777", createdByName: null });

    await comDono.post(`/api/orders/${publico.id}/cancel`).send({ reason: "Fechamos mais cedo" }).expect(200);
    const acompanhado = (await http().get(`/api/storefront/${codigo}/orders/${publico.id}`).expect(200)).body;
    expect(acompanhado).toMatchObject({ status: "cancelado", cancelReason: "Fechamos mais cedo" });
  });

  it("não aceita desconto pela vitrine, exige nome e telefone e repete sem duplicar", async () => {
    const r = await pedir(pedido({ customerPhone: "123" })).expect(400);
    expect(r.body.issues[0].path).toBe("customerPhone");
    await pedir(pedido({ customerName: "" })).expect(400);
    // desconto é ignorado (o schema da vitrine nem tem o campo)
    const corpo = pedido({ discount: { kind: "percentual", value: 100 } });
    const p1 = await pedir(corpo).expect(201);
    expect(p1.body.totalCents).toBe(3000);
    const p2 = await pedir(corpo).expect(200);
    expect(p2.body.id).toBe(p1.body.id);
  });

  describe("com entrega", () => {
    let pinheiros: string;
    const endereco = (extra: Record<string, unknown> = {}) => ({
      areaId: pinheiros, cep: "05422-010", street: "Rua dos Pinheiros", number: "870", complement: "apto 12", reference: "portão azul", ...extra,
    });
    const dono_ = {
      put: (url: string) => http().put(url).set("Authorization", `Bearer ${dono}`),
      patch: (url: string) => http().patch(url).set("Authorization", `Bearer ${dono}`),
    };
    const mudar = (id: string, from: string, to: string) => dono_.patch(`/api/orders/${id}/status`).send({ from, to });
    const acompanhar = async (id: string) => publicOrderSchema.parse((await http().get(`/api/storefront/${codigo}/orders/${id}`).expect(200)).body);

    beforeEach(async () => {
      const r = await comDono.post("/api/delivery/areas").send({ state: "SP", city: "São Paulo", districts: ["Pinheiros"], feeCents: 800 }).expect(201);
      pinheiros = r.body.areas[0].id;
    });

    it("soma a taxa do bairro, guarda uma cópia do endereço e calcula o troco com a taxa", async () => {
      const loja = storefrontSchema.parse((await http().get(`/api/storefront/${codigo}`).expect(200)).body);
      expect(loja.deliveryAreas).toEqual([{ id: pinheiros, state: "SP", city: "São Paulo", district: "Pinheiros", feeCents: 800 }]);

      const res = await pedir(pedido({ delivery: endereco(), expectedTotalCents: 3800, paymentMethod: "dinheiro", receivedCents: 5000 })).expect(201);
      const lido = orderSchema.parse((await comDono.get(`/api/orders/${res.body.id}`).expect(200)).body);
      expect(lido).toMatchObject({
        subtotalCents: 3000, deliveryFeeCents: 800, totalCents: 3800, receivedCents: 5000, changeCents: 1200,
        deliveryAddress: {
          cep: "05422010", street: "Rua dos Pinheiros", number: "870", complement: "apto 12", reference: "portão azul",
          district: "Pinheiros", city: "São Paulo", state: "SP",
        },
      });

      // Mudar ou apagar o bairro depois não mexe no pedido já feito.
      await dono_.put(`/api/delivery/areas/${pinheiros}`).send({ district: "Pinheiros Novo", feeCents: 2000 }).expect(200);
      expect((await comDono.get(`/api/orders/${res.body.id}`)).body).toMatchObject({ deliveryFeeCents: 800, deliveryAddress: { district: "Pinheiros" } });
    });

    it("retirada continua sem taxa nem endereço, mesmo com entrega ligada", async () => {
      const res = await pedir(pedido({ expectedTotalCents: 3000 })).expect(201);
      expect(res.body).toMatchObject({ totalCents: 3000, delivery: null });
      expect((await comDono.get(`/api/orders/${res.body.id}`)).body).toMatchObject({ deliveryFeeCents: 0, deliveryAddress: null });
    });

    it("se a taxa ou o preço mudou, avisa o novo total em vez de cobrar outro valor", async () => {
      await dono_.put(`/api/delivery/areas/${pinheiros}`).send({ district: "Pinheiros", feeCents: 1000 }).expect(200);
      const corpo = pedido({ delivery: endereco(), expectedTotalCents: 3800 });
      const r = await pedir(corpo).expect(409);
      expect(r.body.message.replace(/\u00a0/g, " ")).toContain("O total agora é R$ 40,00");
      expect(r.body.issues[0].path).toBe("expectedTotalCents");
      expect((await comDono.get("/api/orders")).body).toEqual([]);
      await pedir({ ...corpo, expectedTotalCents: 4000 }).expect(201);
    });

    it("recusa bairro que não é atendido, entrega desligada e endereço incompleto", async () => {
      await pedir(pedido({ delivery: endereco({ areaId: randomUUID() }) })).expect(409);
      // Bairro de outro restaurante não vale aqui.
      const b = await criarRestaurante(banco);
      const deB = await http().post("/api/delivery/areas").set("Authorization", `Bearer ${await emitir(b.authUserId)}`)
        .send({ state: "SP", city: "São Paulo", districts: ["Moema"], feeCents: 1 }).expect(201);
      await pedir(pedido({ delivery: endereco({ areaId: deB.body.areas[0].id }) })).expect(409);

      const r = await pedir(pedido({ delivery: endereco({ street: "", number: "" }) })).expect(400);
      expect(r.body.issues.map((i: { path: string }) => i.path)).toEqual(["delivery.street", "delivery.number"]);

      await dono_.put("/api/delivery").send({ enabled: false }).expect(200);
      expect((await pedir(pedido({ delivery: endereco() })).expect(409)).body.message).toContain("não está entregando");
      expect((await comDono.get("/api/orders")).body).toEqual([]);
    });

    it("passa por \"saiu para entrega\"; o endereço some do link público quando termina", async () => {
      const { id } = (await pedir(pedido({ delivery: endereco() })).expect(201)).body;
      expect((await acompanhar(id)).delivery).toMatchObject({ feeCents: 800, district: "Pinheiros", address: { street: "Rua dos Pinheiros" } });

      await mudar(id, "novo", "preparo").expect(200);
      await mudar(id, "preparo", "pronto").expect(200);
      await mudar(id, "pronto", "entregue").expect(400);
      await mudar(id, "pronto", "saiu").expect(200);
      expect((await comDono.get("/api/orders")).body.map((o: Order) => o.status)).toEqual(["saiu"]);
      // Toque errado: volta para pronto e sai de novo.
      await mudar(id, "saiu", "pronto").expect(200);
      await mudar(id, "pronto", "saiu").expect(200);
      expect((await acompanhar(id)).delivery?.address).not.toBeNull();
      await mudar(id, "saiu", "entregue").expect(200);

      const fim = await acompanhar(id);
      expect(fim).toMatchObject({ status: "entregue", delivery: { district: "Pinheiros", address: null } });
      // Textos com espaço: um número solto poderia aparecer por acaso dentro de um id.
      for (const trecho of ["Rua dos Pinheiros", "apto 12", "portão azul"]) expect(JSON.stringify(fim)).not.toContain(trecho);
      expect((await comDono.get("/api/orders")).body).toEqual([]);
    });

    it("retirada não passa por \"saiu\"", async () => {
      const { id } = (await pedir(pedido()).expect(201)).body;
      await mudar(id, "novo", "pronto").expect(200);
      await mudar(id, "pronto", "saiu").expect(400);
      await mudar(id, "pronto", "entregue").expect(200);
    });

    it("cancelar antes de sair devolve o estoque; depois que saiu, não", async () => {
      const saldo = async () => ((await comDono.get("/api/stock/ingredients")).body as Ingredient[]).find((i) => i.id === queijo.id)!.stockMilli;
      const cancelar = (id: string) => comDono.post(`/api/orders/${id}/cancel`).send({ reason: "Cliente não estava" });

      const a = (await pedir(pedido({ delivery: endereco() })).expect(201)).body.id;
      await mudar(a, "novo", "pronto").expect(200);
      expect(await saldo()).toBe(150);
      await cancelar(a).expect(200);
      expect(await saldo()).toBe(300);

      const b = (await pedir(pedido({ delivery: endereco() })).expect(201)).body.id;
      await mudar(b, "novo", "pronto").expect(200);
      await mudar(b, "pronto", "saiu").expect(200);
      expect((await cancelar(b).expect(200)).body).toMatchObject({ status: "cancelado", cancelReason: "Cliente não estava" });
      expect(await saldo()).toBe(150);
      await cancelar(b).expect(409);
      expect((await acompanhar(b)).delivery?.address).toBeNull();
    });
  });

  it("fechado: mostra o cardápio e recusa o pedido novo; repetir um que já entrou devolve ele", async () => {
    // Turnos relativos a agora, para o teste valer a qualquer hora (São Paulo = UTC-3).
    const turno = (daqui: number, dura: number) => {
      const t = new Date(Date.now() - 3 * 3_600_000 + daqui * 60_000);
      const open = t.getUTCHours() * 60 + t.getUTCMinutes();
      return { day: t.getUTCDay(), open, close: (open + dura) % 1440 };
    };
    const salvar = (hours: object[]) => comDono.put("/api/company/hours").send({ hours }).expect(200);
    const corpo = { clientRequestId: randomUUID(), customerName: "Bia", customerPhone: "11988887777", paymentMethod: "pix", items: [{ productId: lasanha, quantity: 1 }] };
    const pedir = (extra = {}) => http().post(`/api/storefront/${codigo}/orders`).set("X-Forwarded-For", `10.9.0.${ip}`).send({ ...corpo, ...extra });

    await salvar([turno(-60, 120)]);
    const { id } = (await pedir().expect(201)).body;
    await salvar([turno(120, 60)]);
    const loja = storefrontSchema.parse((await http().get(`/api/storefront/${codigo}`).expect(200)).body);
    expect(loja.hours).toHaveLength(1);
    expect(loja.menu.categories).toHaveLength(1);
    const r = await pedir({ clientRequestId: randomUUID() }).expect(409);
    expect(r.body.message).toContain("Fechado, abre");
    expect(r.body.issues[0].path).toBe("hours");
    expect((await pedir()).body.id).toBe(id);
    // O balcão não depende do horário.
    await comDono.post("/api/orders").send({ clientRequestId: randomUUID(), paymentMethod: "pix", items: corpo.items }).expect(201);
  });

  it("sem estoque avisa o cliente sem mostrar saldo", async () => {
    const res = await pedir(pedido({ items: [{ productId: lasanha, quantity: 3 }] })).expect(409);
    expect(res.body.message).toBe("Não há muçarela para a quantidade pedida. Diminua a quantidade ou tire o item.");
    expect(res.body).not.toHaveProperty("shortages");
    // A tela usa isto para levar o cliente de volta aos itens.
    expect(res.body.issues[0].path).toBe("items");
  });

  it("pedido de outro restaurante não aparece no acompanhamento", async () => {
    const b = await criarRestaurante(banco);
    const [c] = await banco.db.select({ code: companies.code }).from(companies).where(eq(companies.id, b.companyId));
    const p = (await pedir(pedido()).expect(201)).body;
    await http().get(`/api/storefront/${c!.code}/orders/${p.id}`).expect(404);
  });

  it(`limita a ${LIMITE_PEDIDOS} pedidos por aparelho em 10 minutos`, async () => {
    await comDono.post(`/api/stock/ingredients/${queijo.id}/movements`).send({ kind: "entrada", quantityMilli: 100_000 });
    for (let i = 0; i < LIMITE_PEDIDOS; i++) await pedir(pedido(), "10.9.9.9").expect(201);
    const r = await pedir(pedido(), "10.9.9.9").expect(429);
    expect(r.body.message).toContain("Muitos pedidos");
    await pedir(pedido(), "10.9.9.10").expect(201);
  });
});
