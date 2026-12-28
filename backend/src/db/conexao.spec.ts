import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ServidorPg } from "../testing/servidor-pg.js";
import { abrirConexao, type Conexao, type OpcoesConexao } from "./conexao.js";

describe("conexão com o banco", () => {
  let servidor: ServidorPg;
  let conexao: Conexao;
  let db: ReturnType<typeof drizzle>;

  const abrir = (opcoes: OpcoesConexao = {}) => {
    // folga 0: confere sempre, como quem chega depois de uma pausa. ociosa alta: as conexões ficam abertas.
    conexao = abrirConexao(servidor.url, { limiteMs: 400, folgaMs: 0, ociosa: 600, ...opcoes });
    db = drizzle(conexao.cliente);
  };
  /** Uma visita: confere a conexão e faz várias consultas juntas, como o cardápio. */
  const visita = async () => {
    await conexao.pronta((q) => db.execute(q));
    const r = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => db.execute<{ n: number }>(sql`select ${n}::int as n`)));
    return r.map((x) => x[0]!.n);
  };

  beforeEach(async () => {
    servidor = await ServidorPg.abrir();
  });
  afterEach(async () => {
    await conexao.cliente.end({ timeout: 0 });
    await servidor.fechar();
  });

  it("reproduz o defeito: sem conferir, a conexão morta chega a quem está usando", async () => {
    abrir();
    await visita();
    expect(servidor.matar("avisa")).toBeGreaterThan(1);
    await expect(db.execute(sql`select 1`)).rejects.toThrow();
  });

  for (const jeito of ["avisa", "mudo"] as const) {
    it(`conexões mortas (${jeito}): a visita seguinte funciona`, async () => {
      abrir();
      await visita();
      servidor.matar(jeito);
      expect(await visita()).toEqual([1, 2, 3, 4, 5, 6]);
    });
  }

  it("rede recusa duas vezes, ou pooler lotado: tenta de novo sem erro", async () => {
    servidor.recusar = 2;
    abrir();
    expect(await visita()).toHaveLength(6);
    servidor.matar("mudo");
    servidor.lotado = 2;
    expect(await visita()).toHaveLength(6);
  });

  it("banco fora: desiste com erro, e volta sozinho quando o banco volta, sem perder vagas", async () => {
    abrir({ max: 2, limiteMs: 1500 });
    servidor.recusar = 1000;
    for (let i = 0; i < 2; i++) await expect(conexao.pronta((q) => db.execute(q))).rejects.toThrow();
    servidor.recusar = 0;
    expect(await visita()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("visitas juntas dividem a conferência, e em uso contínuo ela não se repete", async () => {
    abrir({ folgaMs: 60_000 });
    let conferencias = 0;
    const consultar = (q: Parameters<typeof db.execute>[0]) => (conferencias++, db.execute(q));
    await Promise.all([1, 2, 3].map(() => conexao.pronta(consultar)));
    await conexao.pronta(consultar);
    expect(conferencias).toBe(1);
  });

  it("fora deste computador, exige criptografia", () => {
    abrir();
    expect(conexao.cliente.options.ssl).toBe(false);
    expect(abrirConexao("postgres://u:s@banco.exemplo.com:5432/x").cliente.options.ssl).toBe("require");
  });
});
