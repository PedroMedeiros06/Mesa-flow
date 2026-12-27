import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { sql } from "drizzle-orm";
import { orderSchema, sellableMenuSchema, type Ingredient, type Order } from "@mesaflow/shared";
import { AppModule } from "../../app.module.js";
import { TokenVerifier } from "../../auth/token-verifier.js";
import { configureApp } from "../../configure-app.js";
import { DB } from "../../db/database.module.js";
import { StorageClient } from "../../storage/storage.client.js";
import { criarBancoDeTeste, criarPessoa, criarRestaurante, type BancoDeTeste } from "../../testing/banco.js";
import { criarEmissorDeTokens } from "../../testing/tokens.js";

describe("pedidos", () => {
  let app: INestApplication;
  let banco: BancoDeTeste;
  let emitir: (sub: string) => Promise<string>;

  let donoA: string;
  let caixaA: string; // orders.create + orders.view
  let cozinhaA: string; // orders.view + orders.change_status
  let donoB: string;

  // Cardápio do A: lasanha (30,00; promo 25,00) com adicional bacon 4,00 e cebola opcional
  let queijo: Ingredient;
  let cebola: Ingredient;
  let lasanha: string;
  let bacon: string;
  let suco: string; // sem ficha técnica

  const http = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) => http().get(url).set("Authorization", `Bearer ${token}`),
    post: (url: string) => http().post(url).set("Authorization", `Bearer ${token}`),
    patch: (url: string) => http().patch(url).set("Authorization", `Bearer ${token}`),
    delete: (url: string) => http().delete(url).set("Authorization", `Bearer ${token}`),
  });

  const pedido = (itens: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({
    clientRequestId: randomUUID(),
    paymentMethod: "pix",
    items: itens,
    ...extra,
  });

  const saldo = async (id: string) =>
    ((await como(donoA).get("/api/stock/ingredients")).body as Ingredient[]).find((i) => i.id === id)!.stockMilli;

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
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await banco.fechar();
  });

  beforeEach(async () => {
    await banco.limpar();
    const a = await criarRestaurante(banco);
    const caixa = await criarPessoa(banco, a.companyId, { permissions: ["orders.create", "orders.view"] });
    const cozinha = await criarPessoa(banco, a.companyId, { permissions: ["orders.view", "orders.change_status"] });
    const b = await criarRestaurante(banco);
    donoA = await emitir(a.authUserId);
    caixaA = await emitir(caixa.authUserId);
    cozinhaA = await emitir(cozinha.authUserId);
    donoB = await emitir(b.authUserId);

    queijo = (await como(donoA).post("/api/stock/ingredients").send({ name: "Muçarela", unit: "kg", initialStockMilli: 3000 })).body;
    cebola = (await como(donoA).post("/api/stock/ingredients").send({ name: "Cebola", unit: "g", initialStockMilli: 1_000_000 })).body;
    const cat = await como(donoA).post("/api/catalog/categories").send({ name: "Massas" });
    const res = await como(donoA)
      .post("/api/catalog/products")
      .send({
        categoryId: cat.body.id,
        name: "Lasanha",
        priceCents: 3000,
        promoPriceCents: 2500,
        addons: [{ name: "Bacon", priceCents: 400 }],
        recipe: [
          { ingredientId: queijo.id, quantityMilli: 150 },
          { ingredientId: cebola.id, quantityMilli: 30_000, removable: true },
        ],
      })
      .expect(201);
    lasanha = res.body.id;
    bacon = res.body.addons[0].id;
    suco = (await como(donoA).post("/api/catalog/products").send({ categoryId: cat.body.id, name: "Suco", priceCents: 800 })).body.id;
  });

  describe("cardápio para vender", () => {
    it("caixa vê só o que está ativo, com promocional, adicionais e o que dá para tirar", async () => {
      const cat = await como(donoA).post("/api/catalog/categories").send({ name: "Escondida", active: false });
      await como(donoA).post("/api/catalog/products").send({ categoryId: cat.body.id, name: "Oculto", priceCents: 1 });
      const menu = sellableMenuSchema.parse((await como(caixaA).get("/api/orders/menu").expect(200)).body);
      expect(menu.categories).toHaveLength(1);
      expect(menu.categories[0]!.products[0]).toMatchObject({
        name: "Lasanha",
        priceCents: 3000,
        promoPriceCents: 2500,
        addons: [{ name: "Bacon", priceCents: 400 }],
        removable: [{ ingredientId: cebola.id, name: "Cebola" }],
      });
      await como(cozinhaA).get("/api/orders/menu").expect(403);
    });
  });

  describe("criar", () => {
    it("calcula o preço no servidor, guarda cópia dos itens, numera e baixa o estoque", async () => {
      const res = await como(caixaA)
        .post("/api/orders")
        .send(
          pedido(
            [
              { productId: lasanha, quantity: 2, addonIds: [bacon] },
              { productId: lasanha, quantity: 1, removedIngredientIds: [cebola.id], notes: "bem passada" },
              { productId: suco, quantity: 1 },
            ],
            { customerName: "Ana", paymentMethod: "dinheiro", receivedCents: 10000 },
          ),
        )
        .expect(201);
      const o = orderSchema.parse(res.body);
      // (25 + 4) x 2 + 25 + 8 = 91
      expect(o).toMatchObject({
        number: 1,
        status: "novo",
        origin: "balcao",
        customerName: "Ana",
        subtotalCents: 9100,
        discountCents: 0,
        totalCents: 9100,
        receivedCents: 10000,
        changeCents: 900,
      });
      expect(o.items[0]).toMatchObject({ name: "Lasanha", unitPriceCents: 2900, totalCents: 5800, addons: [{ name: "Bacon", priceCents: 400 }] });
      expect(o.items[1]).toMatchObject({ removed: ["Cebola"], notes: "bem passada" });
      expect(await saldo(queijo.id)).toBe(3000 - 3 * 150);
      expect(await saldo(cebola.id)).toBe(1_000_000 - 2 * 30_000);

      const segundo = await como(caixaA).post("/api/orders").send(pedido([{ productId: suco, quantity: 1 }])).expect(201);
      expect(segundo.body.number).toBe(2);
    });

    it("o mesmo clientRequestId duas vezes vira um pedido só e baixa uma vez", async () => {
      const corpo = pedido([{ productId: lasanha, quantity: 1 }]);
      const primeiro = await como(caixaA).post("/api/orders").send(corpo).expect(201);
      const repetido = await como(caixaA).post("/api/orders").send(corpo).expect(200);
      expect(repetido.body.id).toBe(primeiro.body.id);
      expect(await saldo(queijo.id)).toBe(3000 - 150);
    });

    it("sem estoque recusa com o que falta e não grava pedido, número nem movimento", async () => {
      const res = await como(caixaA).post("/api/orders").send(pedido([{ productId: lasanha, quantity: 21 }])).expect(409);
      expect(res.body.message).toBe("Estoque insuficiente: Muçarela (tem 3 kg, precisa de 3,15 kg).");
      expect(res.body.shortages).toHaveLength(1);
      const contagem = await banco.db.execute(sql`select
        (select count(*) from app.orders)::int as pedidos,
        (select count(*) from app.order_counters)::int as contadores,
        (select count(*) from app.stock_movements where kind = 'venda')::int as vendas`);
      expect((contagem as unknown as { rows: unknown[] }).rows[0]).toEqual({ pedidos: 0, contadores: 0, vendas: 0 });
      // e o próximo pedido que cabe é o número 1
      expect((await como(caixaA).post("/api/orders").send(pedido([{ productId: lasanha, quantity: 20 }])).expect(201)).body.number).toBe(1);
    });

    it("recusa produto inativo, adicional de outro produto e tirar ingrediente obrigatório", async () => {
      const r1 = await como(caixaA).post("/api/orders").send(pedido([{ productId: suco, quantity: 1, addonIds: [bacon] }])).expect(400);
      expect(r1.body.issues[0].path).toBe("items.0.addonIds");
      await como(caixaA)
        .post("/api/orders")
        .send(pedido([{ productId: lasanha, quantity: 1, removedIngredientIds: [queijo.id] }]))
        .expect(400);
      const menu = (await como(donoA).get("/api/catalog")).body.categories[0].products.find((p: { id: string }) => p.id === suco);
      await como(donoA)
        .patch(`/api/catalog/products/${suco}`)
        .send({ categoryId: menu.categoryId, name: "Suco", priceCents: 800, active: false })
        .expect(200);
      const r3 = await como(caixaA).post("/api/orders").send(pedido([{ productId: suco, quantity: 1 }])).expect(400);
      expect(r3.body.issues[0].message).toContain("não está à venda agora");
    });

    it("desconto exige permissão própria e o troco não pode faltar", async () => {
      const desconto = { discount: { kind: "percentual", value: 10 } };
      await como(caixaA).post("/api/orders").send(pedido([{ productId: suco, quantity: 1 }], desconto)).expect(403);
      const res = await como(donoA).post("/api/orders").send(pedido([{ productId: suco, quantity: 3 }], desconto)).expect(201);
      expect(res.body).toMatchObject({ subtotalCents: 2400, discountCents: 240, totalCents: 2160 });
      const r = await como(donoA)
        .post("/api/orders")
        .send(pedido([{ productId: suco, quantity: 1 }], { paymentMethod: "dinheiro", receivedCents: 500 }))
        .expect(400);
      expect(r.body.issues[0].path).toBe("receivedCents");
    });

    it("20 pedidos ao mesmo tempo com queijo para 15: passam 15, números de 1 a 15 e o estoque zera", async () => {
      await como(donoA)
        .post(`/api/stock/ingredients/${queijo.id}/movements`)
        .send({ kind: "contagem", quantityMilli: 15 * 150 })
        .expect(201);
      const respostas = await Promise.all(
        Array.from({ length: 20 }, () => como(caixaA).post("/api/orders").send(pedido([{ productId: lasanha, quantity: 1 }]))),
      );
      const criados = respostas.filter((r) => r.status === 201);
      expect(criados).toHaveLength(15);
      expect(respostas.filter((r) => r.status === 409)).toHaveLength(5);
      expect(criados.map((r) => r.body.number).sort((a: number, b: number) => a - b)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
      expect(await saldo(queijo.id)).toBe(0);
    });
  });

  describe("cozinha", () => {
    async function criar(token = caixaA): Promise<Order> {
      return orderSchema.parse((await como(token).post("/api/orders").send(pedido([{ productId: lasanha, quantity: 1 }])).expect(201)).body);
    }

    it("a fila mostra os ativos do mais antigo ao mais novo e o status anda passo a passo", async () => {
      const p1 = await criar();
      const p2 = await criar();
      const fila = async () => ((await como(cozinhaA).get("/api/orders").expect(200)).body as Order[]).map((o) => o.number);
      expect(await fila()).toEqual([1, 2]);

      const mudar = (id: string, from: string, to: string) => como(cozinhaA).patch(`/api/orders/${id}/status`).send({ from, to });
      expect((await mudar(p1.id, "novo", "preparo").expect(200)).body.status).toBe("preparo");
      // outra tela ainda via "novo": recusa em vez de pular
      const conflito = await mudar(p1.id, "novo", "preparo").expect(409);
      expect(conflito.body.message).toContain("já está como Em preparo");
      await mudar(p1.id, "preparo", "entregue").expect(400);
      await mudar(p1.id, "preparo", "pronto").expect(200);
      await mudar(p1.id, "pronto", "entregue").expect(200);
      expect(await fila()).toEqual([p2.number]);

      const dia = (await como(cozinhaA).get("/api/orders?scope=dia").expect(200)).body as Order[];
      expect(dia.map((o) => o.number)).toEqual([2, 1]);
    });

    it("cancelar exige orders.cancel e motivo, devolve o estoque uma vez só e não vale para entregue", async () => {
      const p = await criar();
      await como(cozinhaA).post(`/api/orders/${p.id}/cancel`).send({ reason: "Cliente desistiu" }).expect(403);
      await como(donoA).post(`/api/orders/${p.id}/cancel`).send({ reason: "" }).expect(400);

      const duplo = await Promise.all([
        como(donoA).post(`/api/orders/${p.id}/cancel`).send({ reason: "Cliente desistiu" }),
        como(donoA).post(`/api/orders/${p.id}/cancel`).send({ reason: "Cliente desistiu" }),
      ]);
      expect(duplo.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await saldo(queijo.id)).toBe(3000);
      const cancelado = (await como(donoA).get(`/api/orders/${p.id}`).expect(200)).body as Order;
      expect(cancelado).toMatchObject({ status: "cancelado", cancelReason: "Cliente desistiu" });

      const entregue = await criar();
      await como(donoA).patch(`/api/orders/${entregue.id}/status`).send({ from: "novo", to: "pronto" }).expect(200);
      await como(donoA).patch(`/api/orders/${entregue.id}/status`).send({ from: "pronto", to: "entregue" }).expect(200);
      const r = await como(donoA).post(`/api/orders/${entregue.id}/cancel`).send({ reason: "Engano" }).expect(409);
      expect(r.body.message).toContain("já foi entregue");
    });

    it("cancelamento segue mesmo se um ingrediente da venda foi apagado depois", async () => {
      const p = await criar();
      const cat = (await como(donoA).get("/api/catalog")).body.categories[0];
      await como(donoA)
        .patch(`/api/catalog/products/${lasanha}`)
        .send({ categoryId: cat.id, name: "Lasanha", priceCents: 3000, recipe: [{ ingredientId: queijo.id, quantityMilli: 150 }] })
        .expect(200);
      await como(donoA).delete(`/api/stock/ingredients/${cebola.id}`).expect(204);
      await como(donoA).post(`/api/orders/${p.id}/cancel`).send({ reason: "Cliente desistiu" }).expect(200);
      expect(await saldo(queijo.id)).toBe(3000);
    });

    it("produto apagado não quebra o histórico do pedido", async () => {
      const p = await como(caixaA).post("/api/orders").send(pedido([{ productId: suco, quantity: 2 }])).expect(201);
      await como(donoA).delete(`/api/catalog/products/${suco}`).expect(204);
      const lido = (await como(donoA).get(`/api/orders/${p.body.id}`).expect(200)).body as Order;
      expect(lido.items[0]).toMatchObject({ productId: null, name: "Suco", totalCents: 1600 });
    });
  });

  describe("tamanhos", () => {
    let bacon: Ingredient;
    let categoryId: string;
    type Pizza = { id: string; priceCents: number; sizes: { id: string }[]; addons: { id: string; sizeValues: unknown }[]; recipe: { sizeQuantities: number[] }[] };
    let pizza: Pizza;

    const corpo = () => ({
      categoryId, name: "Pizza", priceCents: 1,
      sizes: [{ name: "Média", priceCents: 4000 }, { name: "Grande", priceCents: 6000, promoPriceCents: 5500 }],
      addons: [
        { name: "Bacon", priceCents: 500, ingredientId: bacon.id, quantityMilli: 200, sizeValues: [{ priceCents: 500, quantityMilli: 200 }, { priceCents: 900, quantityMilli: 300 }] },
        { name: "Orégano", priceCents: 0 },
      ],
      recipe: [
        { ingredientId: queijo.id, quantityMilli: 250, sizeQuantities: [250, 400] },
        { ingredientId: cebola.id, quantityMilli: 20_000, sizeQuantities: [0, 20_000], removable: true },
      ],
    });
    const pedir = (extra: object, quantity = 1) => como(donoA).post("/api/orders").send(pedido([{ productId: pizza.id, quantity, ...extra }]));
    const noMenu = async () =>
      sellableMenuSchema.parse((await como(donoA).get("/api/orders/menu")).body).categories.flatMap((x) => x.products).find((x) => x.id === pizza.id)!;

    beforeEach(async () => {
      bacon = (await como(donoA).post("/api/stock/ingredients").send({ name: "Bacon", unit: "kg", initialStockMilli: 500 }).expect(201)).body;
      categoryId = (await como(donoA).post("/api/catalog/categories").send({ name: "Pizzas" })).body.id;
      pizza = (await como(donoA).post("/api/catalog/products").send(corpo()).expect(201)).body;
    });

    it("cobra e baixa o estoque do tamanho pedido, e devolve no cancelamento", async () => {
      expect(pizza.priceCents).toBe(4000);
      const [media, grande] = pizza.sizes.map((t) => t.id);
      const r = await pedir({ sizeId: grande, addonIds: [pizza.addons[0]!.id] }).expect(201);
      expect(r.body.items[0]).toMatchObject({ name: "Pizza (Grande)", unitPriceCents: 6400, addons: [{ name: "Bacon", priceCents: 900 }] });
      expect([await saldo(queijo.id), await saldo(cebola.id), await saldo(bacon.id)]).toEqual([2600, 980_000, 200]);
      const m = await pedir({ sizeId: media }).expect(201);
      expect(m.body.totalCents).toBe(4000);
      // A média não leva cebola.
      expect([await saldo(queijo.id), await saldo(cebola.id)]).toEqual([2350, 980_000]);
      await como(donoA).post(`/api/orders/${r.body.id}/cancel`).send({ reason: "Desistiu" }).expect(200);
      expect([await saldo(queijo.id), await saldo(bacon.id)]).toEqual([2750, 500]);
    });

    it("exige o tamanho, e recusa tamanho de outro produto ou em produto sem tamanhos", async () => {
      expect((await pedir({}).expect(400)).body.issues[0]).toEqual({ path: "items.0.sizeId", message: "Escolha o tamanho de Pizza." });
      await pedir({ sizeId: randomUUID() }).expect(400);
      await como(donoA).post("/api/orders").send(pedido([{ productId: suco, quantity: 1, sizeId: pizza.sizes[0]!.id }])).expect(400);
    });

    it("acabou só para a grande: ela esgota, a média continua", async () => {
      await como(donoA).post(`/api/stock/ingredients/${queijo.id}/movements`).send({ kind: "contagem", quantityMilli: 300 }).expect(201);
      await como(donoA).post(`/api/stock/ingredients/${bacon.id}/movements`).send({ kind: "contagem", quantityMilli: 250 }).expect(201);
      let p = await noMenu();
      expect(p.sizes.map((t) => t.soldOut)).toEqual([false, true]);
      expect(p.soldOut).toBe(false);
      expect(p.sizes.map((t) => p.addons[0]!.bySize![t.id])).toEqual([{ priceCents: 500, soldOut: false }, { priceCents: 900, soldOut: true }]);
      await pedir({ sizeId: pizza.sizes[1]!.id }).expect(409);
      await pedir({ sizeId: pizza.sizes[0]!.id }).expect(201);
      p = await noMenu();
      expect(p.soldOut).toBe(true);
    });

    it("editar mantém os ids e os valores certos ao trocar a ordem ou tirar os tamanhos", async () => {
      const [media, grande] = corpo().sizes.map((t, i) => ({ ...t, id: pizza.sizes[i]!.id }));
      const c = corpo();
      const salvar = async (extra: object) => (await como(donoA).patch(`/api/catalog/products/${pizza.id}`).send({ ...c, ...extra }).expect(200)).body as Pizza;
      const trocada = await salvar({ sizes: [grande, media], recipe: [{ ...c.recipe[0], sizeQuantities: [400, 250] }] });
      expect(trocada.sizes.map((t) => t.id)).toEqual([grande!.id, media!.id]);
      expect(trocada.recipe[0]!.sizeQuantities).toEqual([400, 250]);
      await pedir({ sizeId: media!.id }).expect(201);
      expect(await saldo(queijo.id)).toBe(2750);
      const unica = await salvar({ sizes: [], priceCents: 4500, addons: [], recipe: [{ ingredientId: queijo.id, quantityMilli: 300 }] });
      expect(unica).toMatchObject({ sizes: [], priceCents: 4500 });
      expect((await pedir({}).expect(201)).body.items[0].name).toBe("Pizza");
    });
  });

  describe("dias da semana", () => {
    it("só vende e só mostra no dia marcado; sem dia marcado, vende sempre", async () => {
      // No Brasil não há mais horário de verão: São Paulo é sempre UTC-3.
      const hoje = new Date(Date.now() - 3 * 3_600_000).getUTCDay();
      const outros = [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== hoje);
      const cat = (await como(donoA).get("/api/catalog")).body.categories[0].id;
      const salvar = async (weekdays: number[]) =>
        (await como(donoA).patch(`/api/catalog/products/${suco}`).send({ categoryId: cat, name: "Suco", priceCents: 800, weekdays }).expect(200)).body.weekdays;
      const aparece = async () => JSON.stringify((await como(donoA).get("/api/orders/menu")).body).includes(suco);
      const vender = () => como(caixaA).post("/api/orders").send(pedido([{ productId: suco, quantity: 1 }]));

      expect(await salvar([...outros].reverse())).toEqual(outros);
      expect(await aparece()).toBe(false);
      expect((await vender().expect(400)).body.issues[0].path).toBe("items.0.productId");
      expect(await salvar([hoje])).toEqual([hoje]);
      expect(await aparece()).toBe(true);
      await vender().expect(201);
      expect(await salvar([0, 1, 2, 3, 4, 5, 6])).toEqual([]);
      await vender().expect(201);
      await como(donoA).patch(`/api/catalog/products/${suco}`).send({ categoryId: cat, name: "Suco", priceCents: 800, weekdays: [7] }).expect(400);
    });
  });

  describe("isolamento", () => {
    it("restaurante B não vê, não muda e não cancela pedido do A, nem vende produto do A", async () => {
      const p = (await como(caixaA).post("/api/orders").send(pedido([{ productId: lasanha, quantity: 1 }])).expect(201)).body as Order;
      expect((await como(donoB).get("/api/orders?scope=dia").expect(200)).body).toEqual([]);
      await como(donoB).get(`/api/orders/${p.id}`).expect(404);
      await como(donoB).patch(`/api/orders/${p.id}/status`).send({ from: "novo", to: "preparo" }).expect(404);
      await como(donoB).post(`/api/orders/${p.id}/cancel`).send({ reason: "Invasão" }).expect(404);
      await como(donoB).post("/api/orders").send(pedido([{ productId: lasanha, quantity: 1 }])).expect(400);
      expect(await saldo(queijo.id)).toBe(3000 - 150);
    });
  });

  describe("escolhas do produto", () => {
    type Produto = { id: string; categoryId: string; addons: { id: string; name: string; groupId: string | null }[]; groups: { id: string; name: string; min: number; max: number }[] };
    let frango: Ingredient;
    let carne: Ingredient;
    let marmita: Produto;

    const corpo = (categoryId: string) => ({
      categoryId,
      name: "Monte a sua",
      priceCents: 2000,
      groups: [{ name: "Proteína", min: 1, max: 1 }, { name: "Acompanhamento", min: 0, max: 2 }],
      addons: [
        { name: "Frango", priceCents: 0, group: 0, ingredientId: frango.id, quantityMilli: 1000 },
        { name: "Carne", priceCents: 300, group: 0, ingredientId: carne.id, quantityMilli: 1000 },
        { name: "Salada", priceCents: 0, group: 1 },
        { name: "Farofa", priceCents: 0, group: 1 },
        { name: "Legumes", priceCents: 0, group: 1 },
        { name: "Queijo a mais", priceCents: 500, ingredientId: queijo.id, quantityMilli: 100 },
      ],
      recipe: [{ ingredientId: queijo.id, quantityMilli: 50 }],
    });
    const opcao = (nome: string) => marmita.addons.find((a) => a.name === nome)!.id;
    const pedir = (nomes: string[], quantity = 1) =>
      como(donoA).post("/api/orders").send(pedido([{ productId: marmita.id, quantity, addonIds: nomes.map(opcao) }]));
    const naVenda = async () =>
      sellableMenuSchema.parse((await como(donoA).get("/api/orders/menu")).body).categories.flatMap((c) => c.products).find((p) => p.id === marmita.id)!;

    beforeEach(async () => {
      const novo = async (name: string, n: number) =>
        (await como(donoA).post("/api/stock/ingredients").send({ name, unit: "un", initialStockMilli: n * 1000 }).expect(201)).body as Ingredient;
      frango = await novo("Frango (porção)", 5);
      carne = await novo("Carne (porção)", 1);
      const cat = (await como(donoA).post("/api/catalog/categories").send({ name: "Marmitas" })).body.id;
      marmita = (await como(donoA).post("/api/catalog/products").send(corpo(cat)).expect(201)).body;
    });

    it("recusa escolha de menos e de mais, sem mexer no estoque", async () => {
      for (const [nomes, texto] of [
        [[], "Monte a sua, Proteína: escolha 1."],
        [["Salada"], "Monte a sua, Proteína: escolha 1."],
        [["Frango", "Carne"], "Monte a sua, Proteína: escolha 1."],
        [["Frango", "Salada", "Farofa", "Legumes"], "Monte a sua, Acompanhamento: escolha até 2."],
      ] as const) {
        const r = await pedir([...nomes]).expect(400);
        expect(r.body.issues).toEqual([{ path: "items.0.addonIds", message: texto }]);
      }
      expect(await saldo(frango.id)).toBe(5000);
    });

    it("baixa o estoque da opção, soma com a ficha e devolve tudo no cancelamento", async () => {
      const r = await pedir(["Queijo a mais", "Legumes", "Frango"], 2).expect(201);
      expect(r.body.totalCents).toBe(5000);
      // Sai na ordem do cardápio, com o nome do grupo.
      expect(r.body.items[0].addons).toEqual([
        { name: "Frango", priceCents: 0, group: "Proteína" },
        { name: "Legumes", priceCents: 0, group: "Acompanhamento" },
        { name: "Queijo a mais", priceCents: 500, group: null },
      ]);
      expect(await saldo(frango.id)).toBe(3000);
      expect(await saldo(queijo.id)).toBe(3000 - 2 * 150);
      await como(donoA).post(`/api/orders/${r.body.id}/cancel`).send({ reason: "Desistiu" }).expect(200);
      expect([await saldo(frango.id), await saldo(queijo.id)]).toEqual([5000, 3000]);
    });

    it("opção sem estoque aparece esgotada; sem nenhuma proteína, o produto esgota", async () => {
      expect((await pedir(["Carne"], 2).expect(409)).body.shortages[0].name).toBe("Carne (porção)");
      await pedir(["Carne"]).expect(201);
      let p = await naVenda();
      expect(p.addons.filter((a) => a.soldOut).map((a) => a.name)).toEqual(["Carne"]);
      expect(p.soldOut).toBe(false);
      await pedir(["Frango"], 5).expect(201);
      p = await naVenda();
      expect(p.soldOut).toBe(true);
    });

    it("kit com sabores repetidos: cada unidade cobra e baixa estoque; sem repetir, recusa", async () => {
      const kit = (repeat: boolean) => ({
        categoryId: marmita.categoryId, name: "Kit", priceCents: 9000,
        groups: [{ name: "Sabor", min: 3, max: 3, repeat }],
        addons: [
          { name: "Frango", priceCents: 0, group: 0, ingredientId: frango.id, quantityMilli: 1000 },
          { name: "Carne", priceCents: 200, group: 0, ingredientId: carne.id, quantityMilli: 1000 },
          { name: "Molho", priceCents: 0, group: repeat ? null : 0 },
        ],
      });
      const p: Produto = (await como(donoA).post("/api/catalog/products").send(kit(true)).expect(201)).body;
      const [f, c, molho] = p.addons.map((a) => a.id) as [string, string, string];
      const pedirKit = (addonIds: string[], quantity = 1) => como(donoA).post("/api/orders").send(pedido([{ productId: p.id, quantity, addonIds }]));
      const noMenu = async () =>
        sellableMenuSchema.parse((await como(donoA).get("/api/orders/menu")).body).categories.flatMap((x) => x.products).find((x) => x.id === p.id)!;

      await pedirKit([f, f]).expect(400);
      await pedirKit([f, f, f, molho, molho]).expect(400);
      expect((await pedirKit([f, c, c]).expect(409)).body.shortages[0]).toMatchObject({ name: "Carne (porção)", neededMilli: 2000 });

      const r = await pedirKit([f, c, f]).expect(201);
      expect(r.body.totalCents).toBe(9200);
      expect(r.body.items[0].addons).toEqual([
        { name: "Frango", priceCents: 0, group: "Sabor", quantity: 2 },
        { name: "Carne", priceCents: 200, group: "Sabor" },
      ]);
      expect([await saldo(frango.id), await saldo(carne.id)]).toEqual([3000, 0]);
      // Restam 3 frangos: ainda dá um kit. Depois de um avulso, não dá mais.
      expect((await noMenu()).soldOut).toBe(false);
      await pedir(["Frango"]).expect(201);
      expect((await noMenu()).soldOut).toBe(true);
      await como(donoA).post(`/api/orders/${r.body.id}/cancel`).send({ reason: "Desistiu" }).expect(200);
      expect([await saldo(frango.id), await saldo(carne.id)]).toEqual([4000, 1000]);

      const fixo: Produto = (await como(donoA).post("/api/catalog/products").send({ ...kit(false), name: "Kit fixo" }).expect(201)).body;
      const ids = fixo.addons.map((a) => a.id);
      await como(donoA).post("/api/orders").send(pedido([{ productId: fixo.id, quantity: 1, addonIds: [ids[0], ids[0], ids[1]] }])).expect(400);
    });

    it("salvar o produto mantém os ids; tirar uma opção ou um grupo apaga só ela", async () => {
      const editar = (groups: object[], addons: object[]) =>
        como(donoA).patch(`/api/catalog/products/${marmita.id}`).send({ ...corpo(marmita.categoryId), groups, addons });
      const entrada = (p: Produto) => p.addons.map(({ groupId, ...a }) => ({ ...a, group: groupId && p.groups.findIndex((g) => g.id === groupId) }));

      const igual: Produto = (await editar(marmita.groups, entrada(marmita)).expect(200)).body;
      expect(igual.addons).toEqual(marmita.addons);
      expect(igual.groups).toEqual(marmita.groups);

      const soProteina: Produto = (await editar([{ ...marmita.groups[0]!, name: "Carne ou frango" }], entrada(marmita).slice(0, 2)).expect(200)).body;
      expect(soProteina.addons.map((a) => a.id)).toEqual([opcao("Frango"), opcao("Carne")]);
      expect(soProteina.groups).toEqual([{ ...marmita.groups[0], name: "Carne ou frango" }]);
    });

    it("id de opção de outro produto não é alterado, vira uma opção nova", async () => {
      const r = await como(donoA).post("/api/catalog/products").send({
        ...corpo(marmita.categoryId), name: "Outra", groups: [], addons: [{ id: opcao("Frango"), name: "Roubada", priceCents: 1 }],
      }).expect(201);
      expect(r.body.addons[0].id).not.toBe(opcao("Frango"));
      expect((await naVenda()).addons[0]!.name).toBe("Frango");
    });

    it("ingrediente usado em opção conta no estoque, não apaga e não vale para outro restaurante", async () => {
      const lista = (await como(donoA).get("/api/stock/ingredients")).body as Ingredient[];
      expect(lista.find((i) => i.id === frango.id)!.usedIn).toBe(1);
      // Na ficha e numa opção do mesmo produto: conta uma vez (mais a lasanha).
      expect(lista.find((i) => i.id === queijo.id)!.usedIn).toBe(2);
      expect((await como(donoA).delete(`/api/stock/ingredients/${frango.id}`).expect(409)).body.message).toContain("Monte a sua");

      const cat = (await como(donoB).post("/api/catalog/categories").send({ name: "B" })).body.id;
      const r = await como(donoB).post("/api/catalog/products").send({
        categoryId: cat, name: "X", priceCents: 1, addons: [{ name: "Y", priceCents: 0, ingredientId: frango.id, quantityMilli: 1 }],
      }).expect(400);
      expect(r.body.issues[0].path).toBe("addons");
    });
  });
});
