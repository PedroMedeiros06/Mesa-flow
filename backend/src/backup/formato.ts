import { createReadStream, createWriteStream } from "node:fs";
import { createInterface } from "node:readline";
import { PassThrough, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import { sql, type SQL } from "drizzle-orm";
import type { Database, Transaction } from "../db/database.module.js";

/**
 * Arquivo de backup: texto comprimido (gzip) com um JSON por linha.
 *   1ª linha    {"formato":1,"criadoEm":"...","migracoes":["hash", ...]}
 *   linhas      {"t":"app.orders","r":{...linha como o Postgres devolve...}}
 *   última      {"fim":true,"contagens":{"app.orders":123, ...}}
 * Sem a última linha o arquivo está incompleto e é recusado.
 */
export const FORMATO = 1;

export type Cabecalho = { formato: number; criadoEm: string; migracoes: string[] };
export type Contagens = Record<string, number>;
type Conn = Database | Transaction;

/** O postgres-js devolve a lista direto; o pglite devolve { rows }. */
export async function consultar<T>(conn: Conn, consulta: SQL): Promise<T[]> {
  const res = (await conn.execute(consulta)) as unknown as T[] | { rows: T[] };
  return Array.isArray(res) ? [...res] : res.rows;
}

export const nomeSql = (tabela: string) => {
  const [esquema, nome] = tabela.split(".") as [string, string];
  return sql`${sql.identifier(esquema)}.${sql.identifier(nome)}`;
};

/**
 * Tabelas do backup, lidas do catálogo do banco: tabela nova entra sozinha.
 * Os logins (auth.users e auth.identities) vão junto, senão a equipe não conseguiria entrar depois.
 */
export async function listarTabelas(conn: Conn): Promise<string[]> {
  const linhas = await consultar<{ t: string }>(
    conn,
    sql`select n.nspname || '.' || c.relname as t
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and (n.nspname = 'app' or (n.nspname = 'auth' and c.relname in ('users', 'identities')))
        order by 1`,
  );
  return linhas.map((l) => l.t);
}

export async function listarMigracoes(conn: Conn): Promise<string[]> {
  return (await consultar<{ hash: string }>(conn, sql`select hash from drizzle.__migrations order by id`)).map((l) => l.hash);
}

/** Escreve o backup inteiro em `arquivo`. Uma transação só de leitura: todas as tabelas no mesmo instante. */
export async function escreverBackup(db: Database, arquivo: string, agora = new Date()): Promise<Contagens> {
  const contagens: Contagens = {};
  await db.transaction(
    async (tx) => {
      const tabelas = await listarTabelas(tx);
      const migracoes = await listarMigracoes(tx);
      async function* linhas() {
        yield `${JSON.stringify({ formato: FORMATO, criadoEm: agora.toISOString(), migracoes } satisfies Cabecalho)}\n`;
        for (const t of tabelas) {
          // O texto vem pronto do Postgres: passar por Date ou number do JavaScript perderia precisão.
          const dados = await consultar<{ r: string }>(tx, sql`select to_json(x)::text as r from ${nomeSql(t)} x`);
          contagens[t] = dados.length;
          // O to_json mantém quebras de linha só como \n escapado, mas um campo json guarda o texto original.
          for (const d of dados) yield `{"t":${JSON.stringify(t)},"r":${d.r.replace(/[\r\n]+/g, " ")}}\n`;
        }
        yield `${JSON.stringify({ fim: true, contagens })}\n`;
      }
      await pipeline(Readable.from(linhas()), createGzip(), createWriteStream(arquivo, { mode: 0o600 }));
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  return contagens;
}

/** Lê e confere o arquivo todo. `aoLer` recebe cada linha de dados (usado na restauração). */
export async function lerBackup(
  arquivo: string,
  aoLer: (tabela: string, linhaJson: string) => void = () => undefined,
): Promise<{ cabecalho: Cabecalho; contagens: Contagens }> {
  const saida = new PassThrough();
  // Um erro no gzip (arquivo cortado) precisa chegar em quem lê as linhas.
  const leitura = pipeline(createReadStream(arquivo), createGunzip(), saida);
  leitura.catch(() => undefined);
  let cabecalho: Cabecalho | undefined;
  let fim: Contagens | undefined;
  const lidas: Contagens = {};
  for await (const linha of createInterface({ input: saida, crlfDelay: Infinity })) {
    if (!cabecalho) {
      cabecalho = JSON.parse(linha) as Cabecalho;
      if (cabecalho.formato !== FORMATO) throw new Error("Este arquivo não é um backup do MesaFlow, ou é de outra versão.");
      continue;
    }
    const dado = JSON.parse(linha) as { t: string; r: unknown } | { fim: true; contagens: Contagens };
    if ("fim" in dado) {
      fim = dado.contagens;
      continue;
    }
    lidas[dado.t] = (lidas[dado.t] ?? 0) + 1;
    aoLer(dado.t, linha.slice(linha.indexOf(',"r":') + 5, -1));
  }
  await leitura;
  if (!cabecalho || !fim) throw new Error("Backup incompleto: falta o final do arquivo.");
  for (const [t, n] of Object.entries(fim)) {
    if ((lidas[t] ?? 0) !== n) throw new Error(`Backup com problema: ${t} deveria ter ${n} linhas e tem ${lidas[t] ?? 0}.`);
  }
  return { cabecalho, contagens: fim };
}
