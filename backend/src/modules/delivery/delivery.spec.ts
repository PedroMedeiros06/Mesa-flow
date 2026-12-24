import "reflect-metadata";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { eq } from "drizzle-orm";
import { deliverySettingsSchema, storefrontSchema } from "@mesaflow/shared";
import { AppModule } from "../../app.module.js";
import { TokenVerifier } from "../../auth/token-verifier.js";
import { configureApp } from "../../configure-app.js";
import { DB } from "../../db/database.module.js";
import { companies, plans, subscriptions } from "../../db/schema.js";
import { StorageClient } from "../../storage/storage.client.js";
import { criarBancoDeTeste, criarPessoa, criarRestaurante, type BancoDeTeste } from "../../testing/banco.js";
import { criarEmissorDeTokens } from "../../testing/tokens.js";

describe("Entrega: taxas por bairro", () => {
  let app: INestApplication;
  let banco: BancoDeTeste;
  let emitir: (sub: string) => Promise<string>;
  let dono: string;
  let garcom: string;
  let donoB: string;
  let empresa: string;
  let codigo: string;

  const http = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) => http().get(url).set("Authorization", `Bearer ${token}`),
    post: (url: string) => http().post(url).set("Authorization", `Bearer ${token}`),
    put: (url: string) => http().put(url).set("Authorization", `Bearer ${token}`),
    delete: (url: string) => http().delete(url).set("Authorization", `Bearer ${token}`),
  });
  const ler = async (t = dono) => deliverySettingsSchema.parse((await como(t).get("/api/delivery").expect(200)).body);
  const cadastrar = (districts: string[], extra: Record<string, unknown> = {}, t = dono) =>
    como(t).post("/api/delivery/areas").send({ state: "SP", city: "São Paulo", districts, feeCents: 800, ...extra });
  const clienteVeEntrega = async () =>
    storefrontSchema.parse((await http().get(`/api/storefront/${codigo}`).expect(200)).body).deliveryAreas.length > 0;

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
      .useValue({ publicUrl: (p: string) => p, upload: async () => {}, remove: async () => {} })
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
    empresa = a.companyId;
    const [c] = await banco.db
      .update(companies)
      .set({ addressCity: "São Paulo", addressState: "SP" })
      .where(eq(companies.id, empresa))
      .returning({ code: companies.code });
    codigo = c!.code;
    dono = await emitir(a.authUserId);
    garcom = await emitir((await criarPessoa(banco, empresa, { permissions: ["orders.view"] })).authUserId);
    donoB = await emitir((await criarRestaurante(banco)).authUserId);
  });

  it("sem taxa é só retirada; com taxa libera; desligar ou apagar a última volta para retirada", async () => {
    expect(await ler()).toEqual({ enabled: true, areas: [], home: { state: "SP", city: "São Paulo" } });
    expect(await clienteVeEntrega()).toBe(false);

    const r = (await cadastrar(["Pinheiros"]).expect(201)).body;
    expect(await clienteVeEntrega()).toBe(true);

    await como(dono).put("/api/delivery").send({ enabled: false }).expect(200);
    expect(await clienteVeEntrega()).toBe(false);
    expect((await ler()).areas).toHaveLength(1);

    await como(dono).put("/api/delivery").send({ enabled: true }).expect(200);
    await como(dono).delete(`/api/delivery/areas/${r.areas[0].id}`).expect(200);
    expect(await clienteVeEntrega()).toBe(false);
  });

  it("dispensou a entrega e depois cadastrou o primeiro bairro: liga sozinha", async () => {
    await como(dono).put("/api/delivery").send({ enabled: false }).expect(200);
    expect((await cadastrar(["Pinheiros"]).expect(201)).body.enabled).toBe(true);
    expect(await clienteVeEntrega()).toBe(true);

    // Desligou de propósito com bairros cadastrados: acrescentar outro não religa.
    await como(dono).put("/api/delivery").send({ enabled: false }).expect(200);
    expect((await cadastrar(["Moema"]).expect(201)).body.enabled).toBe(false);
    expect(await clienteVeEntrega()).toBe(false);
  });

  it("cadastra vários de uma vez, junta a cidade escrita de outro jeito e avisa os repetidos sem gravar nada", async () => {
    await cadastrar(["Vila Madalena", "Pinheiros", "pinheiros"]).expect(201);
    await cadastrar(["Itaim Bibi"], { city: "sao paulo", feeCents: 0 }).expect(201);
    await cadastrar(["Gonzaga"], { city: "Santos", feeCents: 1200 }).expect(201);
    expect((await ler()).areas.map((a) => [a.city, a.district, a.feeCents])).toEqual([
      ["Santos", "Gonzaga", 1200],
      ["São Paulo", "Itaim Bibi", 0],
      ["São Paulo", "Pinheiros", 800],
      ["São Paulo", "Vila Madalena", 800],
    ]);

    const r = await cadastrar(["Moema", "VILA MADALENA"]).expect(409);
    expect(r.body.message).toContain("Já tem taxa: Vila Madalena");
    expect((await ler()).areas).toHaveLength(4);
    // Mesmo nome em outra cidade é outro bairro.
    await cadastrar(["Pinheiros"], { city: "Santos" }).expect(201);
  });

  it("bairro que já tem taxa: troca ou mantém, conforme o dono escolher, e cadastra os novos", async () => {
    await cadastrar(["Moema", "Lapa"]).expect(201);
    const taxas = async () => Object.fromEntries((await ler()).areas.map((a) => [a.district, a.feeCents]));

    await cadastrar(["moema", "Itaim"], { feeCents: 1000, onExisting: "manter" }).expect(201);
    expect(await taxas()).toEqual({ Moema: 800, Lapa: 800, Itaim: 1000 });

    await cadastrar(["MOEMA", "Sé"], { feeCents: 1500, onExisting: "trocar" }).expect(201);
    expect(await taxas()).toEqual({ Moema: 1500, Lapa: 800, Itaim: 1000, "Sé": 1500 });

    // Só repetidos: não há o que inserir, e não é erro.
    await cadastrar(["Lapa"], { feeCents: 500, onExisting: "trocar" }).expect(201);
    expect((await taxas()).Lapa).toBe(500);
  });

  it("dois cadastros iguais ao mesmo tempo não duplicam", async () => {
    const r = await Promise.all([1, 2, 3].map(() => cadastrar(["Moema"])));
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409]);
    expect((await ler()).areas).toHaveLength(1);
  });

  it("muda nome e taxa, e recusa virar um bairro que já existe", async () => {
    const { areas } = (await cadastrar(["Moema", "Pinheiros"]).expect(201)).body;
    const [moema] = areas;
    const depois = (await como(dono).put(`/api/delivery/areas/${moema.id}`).send({ district: "Moema Índios", feeCents: 950 }).expect(200)).body;
    expect(depois.areas[0]).toMatchObject({ district: "Moema Índios", feeCents: 950 });
    await como(dono).put(`/api/delivery/areas/${moema.id}`).send({ district: "PINHEIROS", feeCents: 950 }).expect(409);
    await cadastrar(["Lapa"], { feeCents: -1 }).expect(400);
  });

  it("só quem cuida do restaurante mexe, e só nas próprias taxas", async () => {
    const id = (await cadastrar(["Moema"]).expect(201)).body.areas[0].id;
    await como(garcom).get("/api/delivery").expect(403);
    await cadastrar(["Lapa"], {}, garcom).expect(403);
    expect((await ler(donoB)).areas).toEqual([]);
    await como(donoB).put(`/api/delivery/areas/${id}`).send({ district: "X1", feeCents: 1 }).expect(404);
    await como(donoB).delete(`/api/delivery/areas/${id}`).expect(404);
    expect((await ler()).areas).toHaveLength(1);
  });

  it("plano sem cardápio online não tem entrega", async () => {
    const [p] = await banco.db.insert(plans).values({ name: `Sem site ${codigo}`, priceCents: 100, featureStorefront: false }).returning();
    await banco.db.insert(subscriptions).values({ companyId: empresa, planId: p!.id, plan: p!.name, priceCents: 100, dueDay: 1 });
    await como(dono).get("/api/delivery").expect(403);
    await banco.db.delete(plans).where(eq(plans.id, p!.id));
  });
});
