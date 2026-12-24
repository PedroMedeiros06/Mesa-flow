// Troca os dados do restaurante de teste por um restaurante fictício completo: cardápio, estoque,
// bairros de entrega, duas semanas de vendas, mesas abertas e pedidos na cozinha e na rua. Rodar de novo deixa tudo como novo.
//
//   npm run ficticio -w @mesaflow/backend                   só mostra o que seria apagado
//   npm run ficticio -w @mesaflow/backend -- --confirmar    faz backup, apaga e monta
//
// Ficam como estão: o código do restaurante, os logins (CPF, e-mail e senha), o admin e os planos.
// Recusa um banco com mais de um restaurante, para nunca apagar um cliente de verdade.
// Fotos: ponha arquivos em backend/fotos-ficticias/<nome-do-produto>.(jpg|png|webp). São opcionais.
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

const PASTA_FOTOS = join(dirname(fileURLToPath(import.meta.url)), "..", "fotos-ficticias");
const FUSO = "America/Sao_Paulo";

// Da que depende para a que é dependida: as chaves "restrict" não deixam apagar tudo por cascata.
const APAGAR = [
  s.waiterCalls, s.tabEvents, s.tabPayments, s.orderItems, s.orders, s.tabs, s.orderCounters, s.tableCodes,
  s.stockMovements, s.productIngredients, s.productImages, s.productAddons, s.products, s.categories, s.ingredients,
  s.deliveryAreas, s.invoices, s.subscriptionAddons, s.subscriptions,
];

export const apelido = (nome) =>
  nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// nome: [unidade, saldo de hoje, mínimo]
const INGREDIENTES = {
  "Pão brioche": ["un", 86, 30], "Blend bovino 160 g": ["un", 64, 25], "Hambúrguer de grão-de-bico": ["un", 22, 10],
  "Frango empanado": ["un", 31, 12], "Queijo cheddar": ["kg", 4.2, 1], "Queijo muçarela": ["kg", 6.5, 2],
  "Queijo gorgonzola": ["kg", 1.4, 0.5], Bacon: ["kg", 0.8, 1], Alface: ["kg", 1.6, 0.5], "Repolho roxo": ["kg", 2.1, 0.5], "Cebola roxa": ["kg", 3, 1],
  Tomate: ["kg", 5, 1.5], Batata: ["kg", 18, 5], "Massa de pizza": ["un", 27, 10], "Molho de tomate": ["l", 6, 2],
  Calabresa: ["kg", 3.5, 1], "Lata de refrigerante": ["un", 96, 24], Chope: ["l", 42, 15], "Água mineral": ["un", 60, 24],
  Limão: ["kg", 4, 1], Morango: ["kg", 0, 1],
};

// categoria: [nome, descrição, preço, receita {ingrediente: quantidade ou [quantidade, pode tirar]}, extras]
const CARDAPIO = {
  Hambúrgueres: [
    ["Laranjeira Burger", "Blend 160 g, cheddar, cebola roxa caramelizada e maionese da casa no brioche.", 3890,
      { "Pão brioche": 1, "Blend bovino 160 g": 1, "Queijo cheddar": 0.04, "Cebola roxa": [0.03, true] },
      { addons: [["Bacon extra", 600], ["Ovo", 300], ["Cheddar extra", 500]] }],
    ["Smash Duplo", "Dois discos prensados na chapa, cheddar duplo e picles.", 3490,
      { "Pão brioche": 1, "Blend bovino 160 g": 1, "Queijo cheddar": 0.06 }, { promo: 2990, addons: [["Bacon extra", 600]] }],
    ["Bacon Lovers", "Blend 160 g, muito bacon crocante, cheddar e barbecue.", 4290,
      { "Pão brioche": 1, "Blend bovino 160 g": 1, "Bacon": 0.05, "Queijo cheddar": 0.04 }],
    ["Crispy Chicken", "Frango empanado crocante, repolho roxo e picles no pão com gergelim.", 3690,
      { "Pão brioche": 1, "Frango empanado": 1, "Repolho roxo": [0.04, true] }],
    ["Veggie da Horta", "Hambúrguer de grão-de-bico, aspargos grelhados, tomate e alface.", 3590,
      { "Pão brioche": 1, "Hambúrguer de grão-de-bico": 1, Alface: [0.03, true], Tomate: [0.04, true] }],
  ],
  Pizzas: [
    ["Margherita", "Molho de tomate, muçarela, tomate e manjericão fresco. 8 fatias.", 5690,
      { "Massa de pizza": 1, "Molho de tomate": 0.12, "Queijo muçarela": 0.25, Tomate: [0.1, true] }],
    ["Calabresa", "Calabresa fatiada, cebola roxa e azeitonas. 8 fatias.", 5890,
      { "Massa de pizza": 1, "Molho de tomate": 0.12, "Queijo muçarela": 0.15, Calabresa: 0.15, "Cebola roxa": [0.05, true] }],
    ["Quatro Queijos", "Muçarela, gorgonzola, parmesão e catupiry. 8 fatias.", 6490,
      { "Massa de pizza": 1, "Molho de tomate": 0.1, "Queijo muçarela": 0.2, "Queijo gorgonzola": 0.08 }],
  ],
  Porções: [
    ["Fritas rústicas", "Batata com casca, alecrim e páprica. Serve duas pessoas.", 2690, { Batata: 0.4 },
      { addons: [["Cheddar e bacon", 900], ["Maionese da casa", 300]] }],
    ["Onion rings", "Anéis de cebola empanados com molho barbecue.", 2490, { "Cebola roxa": 0.25 }],
    ["Bolinho de costela", "Seis unidades, com geleia de pimenta.", 3290, {}],
  ],
  Bebidas: [
    ["Chope Pilsen 400 ml", "Gelado, tirado na hora.", 1490, { Chope: 0.4 }],
    ["Limonada suíça", "Limão batido com leite condensado.", 1290, { Limão: 0.15 }],
    ["Refrigerante", "Cola, guaraná ou laranja. 350 ml.", 790, { "Lata de refrigerante": 1 }],
    ["Água mineral", "Com ou sem gás. 500 ml.", 590, { "Água mineral": 1 }],
  ],
  Sobremesas: [
    ["Bolo de chocolate", "Em camadas, com calda quente e chantilly.", 2290, {}],
    ["Petit gâteau", "Bolinho quente de recheio cremoso, com sorvete de baunilha.", 2490, {}],
    // O morango está zerado: mostra como fica um produto esgotado.
    ["Torta de morango", "Pão de ló, morangos frescos e chantilly.", 1990, { Morango: 0.15 }],
  ],
};

// [taxa em centavos, bairros], perto é mais barato.
const ENTREGA = [
  [500, ["Pinheiros", "Vila Madalena"]],
  [800, ["Jardim Paulista", "Sumaré", "Alto de Pinheiros"]],
  [1200, ["Perdizes", "Itaim Bibi", "Butantã"]],
];

const CLIENTES = ["João", "Fernanda", "Lucas", "Camila", "Pedro", "Beatriz", "Rafael", "Juliana", "Marcos", "Aline"];
// Pedidos típicos; os mais comuns aparecem mais vezes.
const COMBOS = [
  [["Laranjeira Burger", 1], ["Fritas rústicas", 1], ["Refrigerante", 1]],
  [["Smash Duplo", 2], ["Refrigerante", 2]],
  [["Smash Duplo", 1], ["Limonada suíça", 1]],
  [["Laranjeira Burger", 2], ["Chope Pilsen 400 ml", 2]],
  [["Margherita", 1], ["Refrigerante", 2]],
  [["Bacon Lovers", 1], ["Fritas rústicas", 1], ["Chope Pilsen 400 ml", 1]],
  [["Smash Duplo", 1], ["Fritas rústicas", 1]],
  [["Calabresa", 1], ["Chope Pilsen 400 ml", 3]],
  [["Crispy Chicken", 1], ["Limonada suíça", 1], ["Bolo de chocolate", 1]],
  [["Laranjeira Burger", 1], ["Petit gâteau", 1]],
  [["Quatro Queijos", 1], ["Água mineral", 2]],
  [["Veggie da Horta", 1], ["Limonada suíça", 1]],
  [["Bolinho de costela", 1], ["Chope Pilsen 400 ml", 4]],
];
const PAGAMENTOS = ["pix", "credito", "pix", "debito", "dinheiro", "credito"];
// Vendas por dia da semana (domingo a sábado).
const POR_DIA = [9, 4, 5, 6, 7, 11, 13];
const DIAS = 14;

/** O que existe hoje: nome do restaurante e quantas linhas sairiam de cada tabela. */
export async function situacao(db) {
  const empresas = await db.select().from(s.companies);
  const linhas = {};
  for (const t of APAGAR) {
    const n = await db.$count(t);
    if (n) linhas[t[Symbol.for("drizzle:Name")]] = n;
  }
  return { empresas, linhas };
}

export async function montar(db, storage, log = console.log) {
  const empresas = await db.select().from(s.companies);
  if (empresas.length !== 1) throw new Error(`Esperava 1 restaurante no banco e achei ${empresas.length}. Nada foi apagado.`);
  const R = empresas[0].id;
  const equipe = await db.select().from(s.members).where(eq(s.members.companyId, R)).orderBy(asc(s.members.createdAt));
  const dono = equipe.find((m) => m.role === "owner" && m.status === "active");
  if (!dono) throw new Error("O restaurante não tem dono ativo. Nada foi apagado.");
  const garcom = equipe.find((m) => m.role === "employee" && m.status === "active");
  const fotosVelhas = (await db.select({ path: s.productImages.path }).from(s.productImages)).map((f) => f.path);

  await db.transaction(async (tx) => {
    for (const t of APAGAR) await tx.delete(t).where(eq(t.companyId, R));
    await tx
      .update(s.companies)
      .set({
        name: "Bistrô Laranjeira", legalName: null, document: null, whatsapp: null, serviceFeeBps: 1000,
        addressCep: "05422010", addressStreet: "Rua dos Pinheiros", addressNumber: "870", addressComplement: null,
        addressDistrict: "Pinheiros", addressCity: "São Paulo", addressState: "SP",
        status: "active", blockedReason: null, trialEndsAt: null, trialPlanId: null, deliveryEnabled: true,
      })
      .where(eq(s.companies.id, R));
    await tx.update(s.members).set({ name: "Marina Costa" }).where(eq(s.members.id, dono.id));
    if (garcom) await tx.update(s.members).set({ name: "Rafa Lima" }).where(eq(s.members.id, garcom.id));
    const planos = await tx.select().from(s.plans).orderBy(asc(s.plans.position));
    const plano = planos.find((p) => /completo/i.test(p.name)) ?? planos.at(-1);
    if (plano) await tx.insert(s.subscriptions).values({ companyId: R, planId: plano.id, plan: plano.name, priceCents: plano.priceCents, dueDay: 28 });
  });
  await storage.remove(fotosVelhas).catch(() => log("Aviso: a foto antiga não saiu do Storage."));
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
    for (const [name, [unit, saldo, minimo]] of Object.entries(INGREDIENTES)) {
      // Sobra para as vendas das duas semanas; no fim a contagem deixa o saldo de hoje.
      const inicial = Math.round((saldo || 1) * 1000) * 40;
      ing[name] = (await api("POST", "/stock/ingredients", { name, unit, minStockMilli: minimo * 1000, initialStockMilli: inicial })).id;
    }
    const prod = {};
    let fotos = 0;
    for (const [categoria, itens] of Object.entries(CARDAPIO)) {
      const categoryId = (await api("POST", "/catalog/categories", { name: categoria })).id;
      for (const [name, description, priceCents, receita, extra = {}] of itens) {
        const p = await api("POST", "/catalog/products", {
          categoryId, name, description, priceCents,
          ...(extra.promo && { promoPriceCents: extra.promo }),
          addons: (extra.addons ?? []).map(([n, c]) => ({ name: n, priceCents: c })),
          recipe: Object.entries(receita).map(([n, q]) => ({
            ingredientId: ing[n],
            quantityMilli: Math.round((Array.isArray(q) ? q[0] : q) * 1000),
            removable: Array.isArray(q) && q[1],
          })),
        });
        prod[name] = p;
        const foto = ["jpg", "png", "webp"].map((e) => join(PASTA_FOTOS, `${apelido(name)}.${e}`)).find(existsSync);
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
    for (const [feeCents, districts] of ENTREGA) {
      const { areas } = await api("POST", "/delivery/areas", { state: "SP", city: "São Paulo", districts, feeCents });
      for (const a of areas) bairros[a.district] = a.id;
    }
    log(`Entrega em ${Object.keys(bairros).length} bairros.`);

    const item = (nome, quantity = 1, extra = {}) => ({ productId: prod[nome].id, quantity, ...extra });
    const doCombo = (c) => c.map(([n, q]) => item(n, q));
    const vender = (itens, extra = {}) =>
      api("POST", "/orders", { clientRequestId: randomUUID(), paymentMethod: "pix", items: itens, ...extra });

    // ---------- vendas das últimas duas semanas ----------
    let vendas = 0;
    for (let atras = DIAS; atras >= 1; atras--) {
      const semana = new Date(Date.now() - atras * 86_400_000).getUTCDay();
      const ids = [];
      for (let n = 0; n < POR_DIA[semana]; n++) {
        const p = await vender(doCombo(COMBOS[randomInt(COMBOS.length)]), {
          paymentMethod: PAGAMENTOS[randomInt(PAGAMENTOS.length)],
          customerName: CLIENTES[randomInt(CLIENTES.length)],
        });
        ids.push(p.id);
      }
      // Leva o lote para o dia certo, espalhado entre 11h30 e 22h30, e zera o contador para o próximo dia.
      await db.transaction(async (tx) => {
        for (const [i, id] of ids.entries()) {
          const minutos = Math.round(690 + ((i + 0.5) * 660) / ids.length);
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

    // ---------- agora: mesas e cozinha ----------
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
    await fechar(3, [[item("Margherita"), item("Chope Pilsen 400 ml", 2)], [item("Bolo de chocolate")]], ["pix"]);
    await fechar(5, [[item("Laranjeira Burger", 2), item("Fritas rústicas"), item("Refrigerante", 2)]], ["credito", "pix"]);
    await fechar(8, [[item("Calabresa"), item("Limonada suíça", 3)]], ["debito", "debito", "pix"]);
    for (const c of [COMBOS[0], COMBOS[1], COMBOS[5]]) await avancar((await vender(doCombo(c), { customerName: "Aline" })).id, "entregue");

    const semCebola = { removedIngredientIds: [ing["Cebola roxa"]] };
    const comCheddar = { addonIds: [prod["Fritas rústicas"].addons[0].id] };
    const m2 = await mesa(2, [[item("Chope Pilsen 400 ml", 2), item("Onion rings")], [item("Laranjeira Burger", 2, semCebola), item("Fritas rústicas", 1, comCheddar)]]);
    await avancar(m2.orders[0].id, "entregue");
    await avancar(m2.orders[1].id, "preparo");
    const m4 = await mesa(4, [[item("Margherita"), item("Refrigerante", 2)], [item("Petit gâteau", 2)]]);
    await avancar(m4.orders[0].id, "entregue");
    const m7 = await mesa(7, [[item("Bacon Lovers"), item("Smash Duplo"), item("Limonada suíça", 2)]]);
    await avancar(m7.orders[0].id, "pronto");
    await mesa(10, [[item("Bolinho de costela"), item("Chope Pilsen 400 ml", 4)]]);
    await avancar((await vender([item("Smash Duplo", 2), item("Refrigerante", 2)], { customerName: "João" })).id, "preparo");
    // Cardápio online. Telefone que não existe: ninguém recebe mensagem por engano.
    const online = (customerName, paymentMethod, items, extra = {}) =>
      api("POST", `/storefront/${empresas[0].code}/orders`, { clientRequestId: randomUUID(), customerName, customerPhone: "11900000000", paymentMethod, items, ...extra }, null);
    const para = (bairro, street, number, extra = {}) => ({ delivery: { areaId: bairros[bairro], street, number, ...extra } });
    await online("Fernanda", "pix", [item("Laranjeira Burger"), item("Fritas rústicas"), item("Limonada suíça")], { notes: "Retiro às 20h" });
    await online("Camila", "credito", [item("Quatro Queijos"), item("Refrigerante", 2)], para("Vila Madalena", "Rua Harmonia", "210", { complement: "casa 2" }));
    const pronto = await online("Rafael", "dinheiro", [item("Smash Duplo", 2), item("Fritas rústicas")],
      { receivedCents: 15000, ...para("Pinheiros", "Rua dos Pinheiros", "1024", { complement: "apto 81", reference: "prédio de tijolinho" }) });
    await avancar(pronto.id, "pronto");
    const naRua = await online("Juliana", "pix", [item("Margherita"), item("Petit gâteau")], para("Sumaré", "Rua Oscar Freire", "2250", { cep: "05409-012" }));
    await avancar(naRua.id, "pronto");
    await api("PATCH", `/orders/${naRua.id}/status`, { from: "pronto", to: "saiu" });
    await api("GET", "/table-codes?from=1&to=12");

    // Saldo de hoje: bacon abaixo do mínimo e morango zerado.
    for (const [n, [, saldo]] of Object.entries(INGREDIENTES)) {
      await api("POST", `/stock/ingredients/${ing[n]}/movements`, { kind: "contagem", quantityMilli: Math.round(saldo * 1000), reason: "Contagem do dia" });
    }
    log("Mesas, cozinha e estoque prontos.");
  } finally {
    await app.close();
  }
  return { codigo: empresas[0].code };
}

async function principal() {
  const { default: postgres } = await import("postgres");
  const { drizzle } = await import("drizzle-orm/postgres-js");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL vazio no .env");
  const cliente = postgres(process.env.DATABASE_URL, { prepare: false, max: 3, idle_timeout: 20, onnotice: () => {} });
  try {
    const db = drizzle(cliente, { schema: s });
    const { empresas, linhas } = await situacao(db);
    console.log("Restaurantes no banco:", empresas.map((e) => `${e.name} (${e.code})`).join(", ") || "nenhum");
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
    const { codigo } = await montar(db, new StorageClient());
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
