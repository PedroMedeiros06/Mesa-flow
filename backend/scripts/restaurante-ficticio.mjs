// Preenche um restaurante de teste com dados fictícios completos: cardápio, estoque, bairros de entrega,
// duas semanas de vendas e o movimento de agora. Rodar de novo deixa tudo como novo.
//
//   npm run ficticio -w @mesaflow/backend -- <modelo> <código>                só mostra o que seria apagado
//   npm run ficticio -w @mesaflow/backend -- <modelo> <código> --confirmar    faz backup, apaga e monta
//
// Modelos (pasta ficticios/): bistro, marmitaria.
// Só mexe no restaurante do código. Ficam como estão: o código, os logins (CPF, e-mail e senha), o admin e os planos.
// Recusa um restaurante que já tem pedidos e outro nome, para nunca apagar um cliente de verdade.
// Fotos, opcionais: backend/fotos-ficticias/<modelo>/<nome-do-produto>.(jpg|png|webp), ou direto em fotos-ficticias.
import "reflect-metadata";
import { randomInt, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Test } from "@nestjs/testing";
import { asc, eq, sql } from "drizzle-orm";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { AppModule } from "../dist/app.module.js";
import { TokenVerifier } from "../dist/auth/token-verifier.js";
import { escreverBackup, lerBackup } from "../dist/backup/formato.js";
import { configureApp } from "../dist/configure-app.js";
import { DB } from "../dist/db/database.module.js";
import * as s from "../dist/db/schema.js";
import { StorageClient } from "../dist/storage/storage.client.js";
import bistro from "./ficticios/bistro.mjs";
import marmitaria from "./ficticios/marmitaria.mjs";

export const MODELOS = { bistro, marmitaria };

const PASTA_FOTOS = join(dirname(fileURLToPath(import.meta.url)), "..", "fotos-ficticias");
const FUSO = "America/Sao_Paulo";

// Da que depende para a que é dependida: as chaves "restrict" não deixam apagar tudo por cascata.
const APAGAR = [
  s.waiterCalls, s.tabEvents, s.tabPayments, s.orderItems, s.orders, s.tabs, s.orderCounters, s.tableCodes,
  s.stockMovements, s.productIngredients, s.productImages, s.productAddons, s.productChoiceGroups, s.productSizes, s.products, s.categories, s.ingredients,
  s.deliveryAreas, s.invoices, s.subscriptionAddons, s.subscriptions,
];

export const apelido = (nome) =>
  nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const PAGAMENTOS = ["pix", "credito", "pix", "debito", "dinheiro", "credito"];
const DIAS = 14;

/** Dia da semana em São Paulo (0 = domingo), tantos dias atrás. */
const diaDaSemana = (atras) => new Date(new Date(Date.now() - atras * 86_400_000).toLocaleString("en-US", { timeZone: FUSO })).getDay();

/** Acha o restaurante e recusa se ele parecer de verdade: já tem pedidos e não é este modelo. */
async function escolher(db, nomeModelo, codigo) {
  const modelo = MODELOS[nomeModelo];
  if (!modelo) throw new Error(`Modelo desconhecido. Use: ${Object.keys(MODELOS).join(", ")}.`);
  const [empresa] = await db.select().from(s.companies).where(eq(s.companies.code, String(codigo)));
  if (!empresa) throw new Error(`Não há restaurante com o código ${codigo}.`);
  const pedidos = await db.$count(s.orders, eq(s.orders.companyId, empresa.id));
  if (pedidos && empresa.name !== modelo.empresa.name) {
    throw new Error(`${empresa.name} (${codigo}) já tem ${pedidos} pedidos e não é ${modelo.empresa.name}. Nada foi apagado.`);
  }
  return { modelo, empresa };
}

/** Quantas linhas deste restaurante sairiam de cada tabela. */
export async function situacao(db, nomeModelo, codigo) {
  const { empresa } = await escolher(db, nomeModelo, codigo);
  const linhas = {};
  for (const t of APAGAR) {
    const n = await db.$count(t, eq(t.companyId, empresa.id));
    if (n) linhas[t[Symbol.for("drizzle:Name")]] = n;
  }
  return { empresa, linhas };
}

export async function montar(db, storage, nomeModelo, codigo, log = console.log) {
  const { modelo, empresa } = await escolher(db, nomeModelo, codigo);
  const R = empresa.id;
  const equipe = await db.select().from(s.members).where(eq(s.members.companyId, R)).orderBy(asc(s.members.createdAt));
  const dono = equipe.find((m) => m.role === "owner" && m.status === "active");
  if (!dono) throw new Error("O restaurante não tem dono ativo. Nada foi apagado.");
  const garcom = equipe.find((m) => m.role === "employee" && m.status === "active");
  const fotosVelhas = (await db.select({ path: s.productImages.path }).from(s.productImages).where(eq(s.productImages.companyId, R))).map((f) => f.path);

  await db.transaction(async (tx) => {
    for (const t of APAGAR) await tx.delete(t).where(eq(t.companyId, R));
    await tx
      .update(s.companies)
      .set({
        legalName: null, document: null, whatsapp: null, addressComplement: null, ...modelo.empresa,
        status: "active", blockedReason: null, trialEndsAt: null, trialPlanId: null, deliveryEnabled: true, openingHours: [], usesTables: true,
      })
      .where(eq(s.companies.id, R));
    await tx.update(s.members).set({ name: modelo.dono }).where(eq(s.members.id, dono.id));
    if (garcom) await tx.update(s.members).set({ name: modelo.garcom }).where(eq(s.members.id, garcom.id));
    const planos = await tx.select().from(s.plans).orderBy(asc(s.plans.position));
    const plano = planos.find((p) => /completo/i.test(p.name)) ?? planos.at(-1);
    if (plano) await tx.insert(s.subscriptions).values({ companyId: R, planId: plano.id, plan: plano.name, priceCents: plano.priceCents, dueDay: 28 });
  });
  if (fotosVelhas.length) await storage.remove(fotosVelhas).catch(() => log("Aviso: a foto antiga não saiu do Storage."));
  log("Dados antigos apagados.");

  // A API de verdade, só neste processo e só neste PC, para valerem as mesmas regras de preço e estoque.
  // Os tokens são de uma chave criada agora, que nenhum outro servidor aceita.
  const par = await generateKeyPair("ES256", { extractable: true });
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(par.publicKey)), kid: "ficticio", alg: "ES256" }] });
  const emissor = "http://localhost/ficticio";
  const token = (sub) =>
    new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: "ficticio" }).setSubject(sub).setIssuer(emissor)
      .setAudience("authenticated").setIssuedAt().setExpirationTime("2h").sign(par.privateKey);
  const modulo = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DB).useValue(db)
    .overrideProvider(TokenVerifier).useValue(new TokenVerifier(emissor, jwks))
    .overrideProvider(StorageClient).useValue(storage)
    .compile();
  const app = modulo.createNestApplication({ logger: ["error"] });
  configureApp(app);
  await app.listen(0, "127.0.0.1");
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const tDono = await token(dono.authUserId);
  const tGarcom = garcom ? await token(garcom.authUserId) : tDono;

  async function api(method, caminho, corpo, tk = tDono) {
    const form = corpo instanceof FormData;
    const res = await fetch(base + caminho, {
      method,
      headers: { ...(tk && { Authorization: `Bearer ${tk}` }), ...(corpo && !form && { "Content-Type": "application/json" }) },
      body: corpo && (form ? corpo : JSON.stringify(corpo)),
    });
    const texto = await res.text();
    if (!res.ok) throw new Error(`${method} ${caminho}: ${res.status} ${texto}`);
    return texto ? JSON.parse(texto) : null;
  }

  try {
    // ---------- estoque e cardápio ----------
    const ing = {};
    for (const [name, [unit, saldo, minimo]] of Object.entries(modelo.ingredientes)) {
      // Sobra para as vendas das duas semanas; no fim a contagem deixa o saldo de hoje.
      const inicial = Math.round((saldo || 1) * 1000) * 40;
      ing[name] = (await api("POST", "/stock/ingredients", { name, unit, minStockMilli: minimo * 1000, initialStockMilli: inicial })).id;
    }
    const prod = {};
    // [nome, preço em centavos, ingrediente que gasta, quanto]. Preço e quanto podem ser listas, uma por tamanho.
    const mil = (q) => Math.round(q * 1000);
    const opcao = ([name, preco, gasta, quanto]) => {
      const precos = [preco].flat(), quantos = [quanto].flat();
      const n = Math.max(precos.length, quantos.length);
      const valor = (i) => ({ priceCents: precos[i] ?? precos[0], quantityMilli: gasta ? mil(quantos[i] ?? quantos[0]) : null });
      return { name, ...valor(0), ...(gasta && { ingredientId: ing[gasta] }), ...(n > 1 && { sizeValues: Array.from({ length: n }, (_, i) => valor(i)) }) };
    };
    let fotos = 0;
    for (const [categoria, itens] of Object.entries(modelo.cardapio)) {
      const categoryId = (await api("POST", "/catalog/categories", { name: categoria })).id;
      for (const [name, description, priceCents, receita, extra = {}] of itens) {
        const p = await api("POST", "/catalog/products", {
          categoryId, name, description, priceCents,
          ...(extra.promo && { promoPriceCents: extra.promo }),
          sizes: (extra.tamanhos ?? []).map(([n, priceCents, promoPriceCents = null]) => ({ name: n, priceCents, promoPriceCents })),
          groups: (extra.grupos ?? []).map(([n, min, max, , repeat = false]) => ({ name: n, min, max, repeat })),
          addons: [
            ...(extra.grupos ?? []).flatMap(([, , , opcoes], group) => opcoes.map((o) => ({ ...opcao(o), group }))),
            ...(extra.addons ?? []).map(opcao),
          ],
          // quantidade, [quantidade, pode tirar] ou { por: [uma por tamanho], tirar }
          recipe: Object.entries(receita).map(([n, q]) => ({
            ingredientId: ing[n],
            quantityMilli: mil(q.por ? q.por.find((x) => x > 0) : Array.isArray(q) ? q[0] : q),
            removable: q.por ? !!q.tirar : Array.isArray(q) && q[1],
            ...(q.por && { sizeQuantities: q.por.map(mil) }),
          })),
        });
        prod[name] = p;
        const foto = [nomeModelo, "."].flatMap((p) => ["jpg", "png", "webp"].map((e) => join(PASTA_FOTOS, p, `${apelido(name)}.${e}`))).find(existsSync);
        if (foto) {
          const form = new FormData();
          form.append("foto", new Blob([readFileSync(foto)]), "foto");
          await api("POST", `/catalog/products/${p.id}/images`, form);
          fotos++;
        }
      }
    }
    log(`Cardápio pronto: ${Object.keys(prod).length} produtos, ${fotos} com foto.`);

    const bairros = {};
    for (const [feeCents, districts] of modelo.entrega) {
      const { areas } = await api("POST", "/delivery/areas", { state: modelo.empresa.addressState, city: modelo.empresa.addressCity, districts, feeCents });
      for (const a of areas) bairros[a.district] = a.id;
    }
    log(`Entrega em ${Object.keys(bairros).length} bairros.`);

    // Escolha obrigatória que o modelo não disse: fica com as primeiras opções do grupo.
    // Sem dizer o tamanho, vai o do meio (ou o primeiro de dois).
    const item = (nome, quantity = 1, { addonIds = [], tamanho, ...extra } = {}) => {
      const { id, groups, addons, sizes } = prod[nome];
      const doTamanho = tamanho ? sizes.find((t) => t.name === tamanho) : sizes[Math.floor((sizes.length - 1) / 2)];
      const padrao = groups.flatMap((g) => {
        const opcoes = addons.filter((a) => a.groupId === g.id).map((a) => a.id);
        const faltam = Math.max(0, g.min - addonIds.filter((o) => opcoes.includes(o)).length);
        if (g.repeat) return Array.from({ length: faltam }, (_, n) => opcoes[n % opcoes.length]);
        return opcoes.filter((o) => !addonIds.includes(o)).slice(0, faltam);
      });
      return { productId: id, sizeId: doTamanho?.id ?? null, quantity, ...extra, addonIds: [...addonIds, ...padrao] };
    };
    const doCombo = (c) => c.map(([n, q]) => item(n, q));
    const vender = (itens, extra = {}) =>
      api("POST", "/orders", { clientRequestId: randomUUID(), paymentMethod: "pix", items: itens, ...extra });

    // ---------- vendas das últimas duas semanas ----------
    const [abre, fecha] = modelo.horario;
    let vendas = 0;
    for (let atras = DIAS; atras >= 1; atras--) {
      const semana = diaDaSemana(atras);
      const combos = modelo.combos(semana);
      const ids = [];
      for (let n = 0; n < modelo.porDia[semana]; n++) {
        const p = await vender(doCombo(combos[randomInt(combos.length)]), {
          paymentMethod: PAGAMENTOS[randomInt(PAGAMENTOS.length)],
          customerName: modelo.clientes[randomInt(modelo.clientes.length)],
        });
        ids.push(p.id);
      }
      // Leva o lote para o dia certo, espalhado no horário de funcionamento, e zera o contador para o próximo dia.
      await db.transaction(async (tx) => {
        for (const [i, id] of ids.entries()) {
          const minutos = Math.round(abre + ((i + 0.5) * (fecha - abre)) / ids.length);
          const quando = sql`((((now() at time zone ${FUSO})::date - ${atras}::int) + make_interval(mins => ${minutos}::int)) at time zone ${FUSO})`;
          await tx.execute(sql`update app.orders set status = 'entregue', day = (now() at time zone ${FUSO})::date - ${atras}::int,
            created_at = ${quando}, status_changed_at = ${quando} + interval '25 minutes' where id = ${id}`);
        }
        await tx.execute(sql`delete from app.order_counters where company_id = ${R}`);
        await tx.execute(sql`update app.stock_movements set created_at = created_at - make_interval(days => ${atras}::int)
          where company_id = ${R} and kind = 'venda' and created_at > now() - interval '12 hours'`);
      });
      vendas += ids.length;
    }
    await db.execute(sql`update app.stock_movements set created_at = created_at - make_interval(days => ${DIAS + 1}::int)
      where company_id = ${R} and kind = 'entrada'`);
    await db.execute(sql`insert into app.order_counters (company_id, day, last)
      select company_id, day, max(number) from app.orders where company_id = ${R} group by company_id, day`);
    log(`${vendas} vendas em ${DIAS} dias.`);

    // ---------- agora: mesas, cozinha e entregas ----------
    const PASSOS = ["novo", "preparo", "pronto", "entregue"];
    const avancar = async (id, ate) => {
      for (let i = 0; i < PASSOS.indexOf(ate); i++) await api("PATCH", `/orders/${id}/status`, { from: PASSOS[i], to: PASSOS[i + 1] });
    };
    const mesa = async (tableNumber, rodadas) => {
      const t = await api("POST", "/tabs", { tableNumber }, tGarcom);
      for (const items of rodadas) await api("POST", `/tabs/${t.id}/rounds`, { clientRequestId: randomUUID(), items }, tGarcom);
      return api("GET", `/tabs/${t.id}`);
    };
    const fechar = async (numero, rodadas, formas) => {
      const t = await mesa(numero, rodadas);
      for (const o of t.orders) await avancar(o.id, "entregue");
      const total = t.totals.totalCents;
      const parte = Math.floor(total / formas.length);
      for (const [i, method] of formas.entries()) {
        await api("POST", `/tabs/${t.id}/payments`, {
          clientRequestId: randomUUID(), method,
          amountCents: i === formas.length - 1 ? total - parte * i : parte,
          payerLabel: formas.length > 1 ? `Pessoa ${i + 1}` : "",
        });
      }
      await api("POST", `/tabs/${t.id}/close`);
    };
    // Cardápio online. Telefone que não existe: ninguém recebe mensagem por engano.
    const online = (customerName, paymentMethod, items, extra = {}) =>
      api("POST", `/storefront/${empresa.code}/orders`, { clientRequestId: randomUUID(), customerName, customerPhone: "11900000000", paymentMethod, items, ...extra }, null);
    const para = (bairro, street, number, extra = {}) => ({ delivery: { areaId: bairros[bairro], street, number, ...extra } });
    const sair = async (id) => {
      await avancar(id, "pronto");
      await api("PATCH", `/orders/${id}/status`, { from: "pronto", to: "saiu" });
    };
    await modelo.agora({ api, ing, prod, item, doCombo, vender, avancar, mesa, fechar, online, para, sair });

    // Saldo de hoje.
    for (const [n, [, saldo]] of Object.entries(modelo.ingredientes)) {
      await api("POST", `/stock/ingredients/${ing[n]}/movements`, { kind: "contagem", quantityMilli: Math.round(saldo * 1000), reason: "Contagem do dia" });
    }
    // Por último: com o restaurante fechado, a API recusaria os pedidos online de exemplo.
    await db.update(s.companies).set({ openingHours: modelo.turnos ?? [], usesTables: modelo.usaMesas ?? true }).where(eq(s.companies.id, R));
    log("Mesas, cozinha e estoque prontos.");
  } finally {
    await app.close();
  }
  return { codigo: empresa.code };
}

async function principal() {
  const [nomeModelo, codigo] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!nomeModelo || !codigo) throw new Error("Diga o modelo e o código do restaurante. Ex.: npm run ficticio -w @mesaflow/backend -- marmitaria 123456");
  const { default: postgres } = await import("postgres");
  const { drizzle } = await import("drizzle-orm/postgres-js");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL vazio no .env");
  const cliente = postgres(process.env.DATABASE_URL, { prepare: false, max: 3, idle_timeout: 20, onnotice: () => {} });
  try {
    const db = drizzle(cliente, { schema: s });
    const { empresa, linhas } = await situacao(db, nomeModelo, codigo);
    console.log(`Restaurante: ${empresa.name} (${empresa.code})`);
    console.log("Linhas que serão apagadas:");
    console.table(linhas);
    if (!process.argv.includes("--confirmar")) {
      console.log("Nada foi alterado. Para apagar e montar o restaurante fictício, rode com --confirmar.");
      return;
    }
    const pasta = join(homedir(), "MesaFlow-backups");
    mkdirSync(pasta, { recursive: true });
    const arquivo = join(pasta, `antes-do-ficticio-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl.gz`);
    await escreverBackup(db, arquivo);
    await lerBackup(arquivo);
    console.log("Backup conferido:", arquivo);
    const { codigo } = await montar(db, new StorageClient(), nomeModelo, codigo);
    console.log(`\nPronto. Cardápio: http://localhost:5173/loja/${codigo}`);
    console.log("Entre com o mesmo CPF e a mesma senha de antes.");
  } finally {
    await cliente.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  principal().catch((erro) => {
    console.error("Parou:", erro.message, erro.cause?.message ?? "");
    process.exitCode = 1;
  });
}
