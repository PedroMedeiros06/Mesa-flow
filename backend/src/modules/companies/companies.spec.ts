import "reflect-metadata";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../../app.module.js";
import { TokenVerifier } from "../../auth/token-verifier.js";
import { configureApp } from "../../configure-app.js";
import { DB } from "../../db/database.module.js";
import { StorageClient } from "../../storage/storage.client.js";
import { criarBancoDeTeste, criarPessoa, criarRestaurante, type BancoDeTeste } from "../../testing/banco.js";
import { criarEmissorDeTokens } from "../../testing/tokens.js";

describe("Ajustes do restaurante", () => {
  let app: INestApplication;
  let banco: BancoDeTeste;
  let emitir: (sub: string) => Promise<string>;
  let dono: string;
  let garcom: string;
  let donoB: string;
  let codigo: string;

  const http = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) => http().get(url).set("Authorization", `Bearer ${token}`),
    post: (url: string) => http().post(url).set("Authorization", `Bearer ${token}`),
    put: (url: string) => http().put(url).set("Authorization", `Bearer ${token}`),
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
    const a = await criarRestaurante(banco, { nome: "Cantina da Nona" });
    const g = await criarPessoa(banco, a.companyId, { permissions: ["tabs.view"] });
    const b = await criarRestaurante(banco, { nome: "Bistrô B" });
    dono = await emitir(a.authUserId);
    garcom = await emitir(g.authUserId);
    donoB = await emitir(b.authUserId);
    codigo = (await como(dono).get("/api/company").expect(200)).body.code;
  });

  it("salva os dados normalizados e o cardápio online mostra o WhatsApp", async () => {
    const r = await como(dono)
      .put("/api/company")
      .send({ name: " Cantina da Nonna ", legalName: "Nonna LTDA", document: "12.345.678/0001-95", whatsapp: "+55 (55) 99999-8888", serviceFeeBps: 1000 })
      .expect(200);
    expect(r.body).toEqual({
      code: codigo,
      name: "Cantina da Nonna",
      legalName: "Nonna LTDA",
      document: "12345678000195",
      // DDD 55 (RS) continua: só o 55 do país sai.
      whatsapp: "55999998888",
      serviceFeeBps: 1000,
      usesTables: true,
      hours: [],
    });
    const loja = await http().get(`/api/storefront/${codigo}`).expect(200);
    expect(loja.body.company).toMatchObject({ name: "Cantina da Nonna", whatsapp: "55999998888" });

    // Campo vazio apaga.
    const limpo = await como(dono).put("/api/company").send({ name: "Cantina", legalName: "", document: "", whatsapp: " ", serviceFeeBps: 1000 }).expect(200);
    expect(limpo.body).toMatchObject({ legalName: null, document: null, whatsapp: null });
    // O nome novo aparece no perfil da sessão.
    expect((await como(dono).get("/api/auth/me")).body.company.name).toBe("Cantina");
  });

  it("recusa dados inválidos, quem não pode e não mexe em outro restaurante", async () => {
    await como(dono).put("/api/company").send({ name: "X", document: "123", whatsapp: "999", serviceFeeBps: 1000 }).expect(400);
    await como(dono).put("/api/company").send({ name: "Cantina", serviceFeeBps: 2500 }).expect(400);
    await como(dono).put("/api/company").send({ name: "Cantina" }).expect(400); // a taxa é obrigatória
    await como(garcom).get("/api/company").expect(403);
    await como(garcom).put("/api/company").send({ name: "Invadido", serviceFeeBps: 0 }).expect(403);
    await como(donoB).put("/api/company").send({ name: "Bistrô Novo", serviceFeeBps: 0 }).expect(200);
    expect((await como(dono).get("/api/company")).body).toMatchObject({ name: "Cantina da Nona", serviceFeeBps: 1000 });
  });

  it("a taxa padrão vale para as mesas abertas depois; as já abertas não mudam", async () => {
    const antes = (await como(dono).post("/api/tabs").send({ tableNumber: 1 }).expect(201)).body;
    expect(antes.serviceFeeBps).toBe(1000);
    await como(dono).put("/api/company").send({ name: "Cantina da Nona", serviceFeeBps: 1250 }).expect(200);
    const depois = (await como(dono).post("/api/tabs").send({ tableNumber: 2 }).expect(201)).body;
    expect(depois.serviceFeeBps).toBe(1250);
    expect((await como(dono).get(`/api/tabs/${antes.id}`)).body.serviceFeeBps).toBe(1000);
    // Sem taxa: a mesa abre com 0%.
    await como(dono).put("/api/company").send({ name: "Cantina da Nona", serviceFeeBps: 0 }).expect(200);
    expect((await como(dono).post("/api/tabs").send({ tableNumber: 3 }).expect(201)).body.serviceFeeBps).toBe(0);
  });

  it("salva o horário sem mexer no resto, recusa turnos sobrepostos e quem não é dono", async () => {
    const turnos = [{ day: 2, open: 660, close: 900 }, { day: 1, open: 1080, close: 120 }];
    const r = await como(dono).put("/api/company/hours").send({ hours: turnos }).expect(200);
    expect(r.body).toMatchObject({ name: "Cantina da Nona", hours: [turnos[1], turnos[0]] });
    await como(dono).put("/api/company/hours").send({ hours: [turnos[0], { day: 2, open: 800, close: 1000 }] }).expect(400);
    await como(garcom).put("/api/company/hours").send({ hours: [] }).expect(403);
    // Salvar os dados do restaurante não apaga o horário.
    expect((await como(dono).put("/api/company").send({ name: "Cantina", serviceFeeBps: 0 }).expect(200)).body.hours).toHaveLength(2);
    expect((await como(donoB).get("/api/company")).body.hours).toEqual([]);
  });

  it("desliga as mesas só sem conta aberta, e o perfil da equipe fica sabendo", async () => {
    const dados = { name: "Cantina da Nona", serviceFeeBps: 1000 };
    const mesa = (await como(dono).post("/api/tabs").send({ tableNumber: 1 }).expect(201)).body;
    const r = await como(dono).put("/api/company").send({ ...dados, usesTables: false }).expect(409);
    expect(r.body.issues[0].path).toBe("usesTables");
    await como(dono).post(`/api/tabs/${mesa.id}/close`).expect((x) => expect(x.status).toBeLessThan(300));
    await como(dono).put("/api/company").send({ ...dados, usesTables: false }).expect(200);
    expect((await como(garcom).get("/api/auth/me").expect(200)).body.company.usesTables).toBe(false);
    // Sem dizer nada, fica como está.
    expect((await como(dono).put("/api/company").send(dados).expect(200)).body.usesTables).toBe(false);
  });
});
