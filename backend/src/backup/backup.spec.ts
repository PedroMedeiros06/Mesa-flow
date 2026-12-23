import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, truncate, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "../db/schema.js";
import type { StorageClient } from "../storage/storage.client.js";
import { criarBancoDeTeste, criarRestaurante, type BancoDeTeste } from "../testing/banco.js";
import { BackupService, diaDoBackup, GUARDAR } from "./backup.service.js";
import { consultar, escreverBackup, lerBackup, listarTabelas, nomeSql } from "./formato.js";
import { restaurarBackup } from "./restaurar.js";

const storage = { publicUrl: (p: string) => `https://fotos.teste/${p}` } as StorageClient;

/** Conteúdo de todas as tabelas, em texto do próprio Postgres, para comparar dois bancos. */
async function retrato(banco: BancoDeTeste) {
  const tudo: Record<string, string[]> = {};
  for (const t of await listarTabelas(banco.db)) {
    tudo[t] = (await consultar<{ r: string }>(banco.db, sql`select x::text as r from ${nomeSql(t)} x order by 1`)).map((l) => l.r);
  }
  return tudo;
}

async function encher(banco: BancoDeTeste) {
  const { companyId, memberId } = await criarRestaurante(banco, { permissions: ["orders.create", 'aspas " e, vírgula'] });
  const db = banco.db;
  const [cat] = await db.insert(s.categories).values({ companyId, name: "Lanches" }).returning();
  const [prod] = await db
    .insert(s.products)
    .values({ companyId, categoryId: cat!.id, name: "X-Açaí 🍔", description: "linha 1\nlinha 2 \\ \"fim\"", priceCents: 1990 })
    .returning();
  await db.insert(s.productImages).values({ companyId, productId: prod!.id, path: `${companyId}/a.jpg` });
  const [ing] = await db.insert(s.ingredients).values({ companyId, name: "Pão", unit: "un", stockMilli: 5000 }).returning();
  await db.insert(s.productIngredients).values({ companyId, productId: prod!.id, ingredientId: ing!.id, quantityMilli: 1000 });
  const [tab] = await db.insert(s.tabs).values({ companyId, label: "Mesa 1", tableNumber: 1, serviceFeeBps: 1000, openedBy: memberId }).returning();
  const [ped] = await db
    .insert(s.orders)
    .values({ companyId, day: "2026-12-23", number: 1, origin: "mesa", subtotalCents: 1990, totalCents: 1990, clientRequestId: randomUUID(), tabId: tab!.id })
    .returning();
  await db.insert(s.orderItems).values({
    companyId, orderId: ped!.id, productId: prod!.id, position: 0, name: "X-Açaí", quantity: 1, unitPriceCents: 1990,
    addons: [{ name: "Bacon\nextra", priceCents: 300 }], removed: ["cebola"], totalCents: 1990,
    consumption: [{ ingredientId: ing!.id, quantityMilli: 1000 }],
  });
  const [plano] = await db.select().from(s.plans).limit(1);
  await db.insert(s.subscriptions).values({ companyId, planId: plano!.id, plan: plano!.name, priceCents: 9990, dueDay: 10 });
  // Mais linhas que um lote da restauração.
  await db.insert(s.stockMovements).values(
    Array.from({ length: 1203 }, (_, i) => ({ companyId, ingredientId: ing!.id, kind: "entrada" as const, deltaMilli: i, balanceAfterMilli: i })),
  );
  return companyId;
}

describe("backup", () => {
  let origem: BancoDeTeste;
  let pasta: string;
  let companyId: string;

  beforeAll(async () => {
    origem = await criarBancoDeTeste();
    companyId = await encher(origem);
  });
  afterAll(() => origem.fechar());

  beforeEach(async () => {
    pasta = await mkdtemp(join(tmpdir(), "mesaflow-backup-"));
    process.env.BACKUP_DIR = pasta;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("foto")));
  });
  afterEach(async () => {
    delete process.env.BACKUP_DIR;
    vi.unstubAllGlobals();
    await rm(pasta, { recursive: true, force: true });
  });

  it("restaura num banco novo exatamente o que havia, e recusa repetir por cima", async () => {
    const arquivo = join(pasta, "b.gz");
    const contagens = await escreverBackup(origem.db, arquivo);
    expect(contagens["app.stock_movements"]).toBe(1203);
    expect(contagens["auth.users"]).toBe(1);

    const destino = await criarBancoDeTeste();
    try {
      await restaurarBackup(destino.db, arquivo);
      expect(await retrato(destino)).toEqual(await retrato(origem));
      await expect(restaurarBackup(destino.db, arquivo)).rejects.toThrow("não está vazio");
      expect(await retrato(destino)).toEqual(await retrato(origem));
    } finally {
      await destino.fechar();
    }
  });

  it("recusa arquivo cortado", async () => {
    const arquivo = join(pasta, "b.gz");
    await escreverBackup(origem.db, arquivo);
    await truncate(arquivo, 2000);
    await expect(lerBackup(arquivo)).rejects.toThrow();
  });

  it("faz um por dia, copia as fotos novas e guarda só os últimos", async () => {
    for (let d = 1; d <= GUARDAR + 2; d++) await writeFile(join(pasta, `mesaflow-2026-11-${String(d).padStart(2, "0")}.jsonl.gz`), "x");
    await writeFile(join(pasta, "outro-arquivo.txt"), "não apagar");
    const servico = new BackupService(origem.db, storage);
    const agora = new Date("2026-12-23T12:00:00Z");

    expect(await servico.fazerSeFaltar(agora)).toBe(true);
    expect(await servico.fazerSeFaltar(agora)).toBe(false);

    const nomes = (await readdir(pasta)).sort();
    const backups = nomes.filter((n) => n.startsWith("mesaflow-"));
    expect(backups).toHaveLength(GUARDAR);
    expect(backups.at(-1)).toBe("mesaflow-2026-12-23.jsonl.gz");
    expect(nomes.filter((n) => !n.startsWith("mesaflow-"))).toEqual(["fotos", "outro-arquivo.txt"]);
    expect(await readFile(join(pasta, "fotos", companyId, "a.jpg"), "utf8")).toBe("foto");

    await servico.fazerSeFaltar(new Date("2026-12-24T12:00:00Z"));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("dois processos ao mesmo tempo fazem um backup só", async () => {
    const agora = new Date("2026-12-23T12:00:00Z");
    const feitos = await Promise.all([1, 2, 3].map(() => new BackupService(origem.db, storage).fazerSeFaltar(agora)));
    expect(feitos.filter(Boolean)).toHaveLength(1);
  });

  it("foto com erro não derruba o backup; banco com erro não deixa arquivo", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    expect(await new BackupService(origem.db, storage).fazerSeFaltar()).toBe(true);
    for (const n of await readdir(pasta)) await rm(join(pasta, n), { recursive: true });

    const quebrado = { transaction: async () => { throw new Error("sem banco"); } } as unknown as typeof origem.db;
    await expect(new BackupService(quebrado, storage).fazerSeFaltar()).rejects.toThrow("sem banco");
    expect(await readdir(pasta)).toEqual([]);
  });

  it("situação: desligado, atrasado e em dia", async () => {
    const servico = new BackupService(origem.db, storage);
    expect(await servico.situacao()).toBe("late");
    await servico.fazerSeFaltar();
    expect(await servico.situacao()).toBe("ok");
    const [arquivo] = (await readdir(pasta)).filter((n) => n.startsWith("mesaflow-"));
    const velho = new Date(Date.now() - 37 * 3_600_000);
    await utimes(join(pasta, arquivo!), velho, velho);
    expect(await servico.situacao()).toBe("late");
    delete process.env.BACKUP_DIR;
    expect(await servico.situacao()).toBe("off");
  });

  it("o dia vira às 4h de São Paulo", () => {
    expect(diaDoBackup(new Date("2026-12-23T06:59:00Z"))).toBe("2026-12-22");
    expect(diaDoBackup(new Date("2026-12-23T07:00:00Z"))).toBe("2026-12-23");
  });
});
