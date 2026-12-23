import { sql } from "drizzle-orm";
import type { Database, Transaction } from "../db/database.module.js";
import { consultar, lerBackup, listarMigracoes, listarTabelas, nomeSql, type Contagens } from "./formato.js";

const POR_VEZ = 500;

/** Ordem em que dá para inserir sem quebrar chave estrangeira: primeiro as tabelas que as outras apontam. */
async function emOrdem(tx: Transaction, tabelas: string[]): Promise<string[]> {
  const chaves = await consultar<{ filha: string; mae: string }>(
    tx,
    sql`select fn.nspname || '.' || f.relname as filha, mn.nspname || '.' || m.relname as mae
        from pg_constraint c
        join pg_class f on f.oid = c.conrelid join pg_namespace fn on fn.oid = f.relnamespace
        join pg_class m on m.oid = c.confrelid join pg_namespace mn on mn.oid = m.relnamespace
        where c.contype = 'f' and c.conrelid <> c.confrelid`,
  );
  const faltam = new Set(tabelas);
  const ordem: string[] = [];
  while (faltam.size) {
    const livres = [...faltam].filter((t) => !chaves.some((c) => c.filha === t && faltam.has(c.mae)));
    if (!livres.length) throw new Error(`Tabelas que dependem umas das outras: ${[...faltam].join(", ")}`);
    for (const t of livres) {
      ordem.push(t);
      faltam.delete(t);
    }
  }
  return ordem;
}

/**
 * Restaura um backup num banco NOVO, já com as migrações aplicadas. Recusa um banco que já tenha
 * restaurante ou login. Tudo numa transação: se algo falhar, o banco fica como estava.
 */
export async function restaurarBackup(db: Database, arquivo: string): Promise<Contagens> {
  const dados = new Map<string, string[]>();
  const { cabecalho, contagens } = await lerBackup(arquivo, (t, linha) => {
    const lista = dados.get(t);
    if (lista) lista.push(linha);
    else dados.set(t, [linha]);
  });

  await db.transaction(async (tx) => {
    const migracoes = await listarMigracoes(tx);
    if (migracoes.join() !== cabecalho.migracoes.join()) {
      throw new Error("O banco de destino está em outra versão (migrações diferentes das do backup). Nada foi alterado.");
    }
    const tabelas = await listarTabelas(tx);
    const desconhecida = Object.keys(contagens).find((t) => !tabelas.includes(t));
    if (desconhecida) throw new Error(`O banco de destino não tem a tabela ${desconhecida}. Nada foi alterado.`);
    for (const t of tabelas) {
      // As migrações já criam os planos e pacotes de fábrica; qualquer outra linha é dado de alguém.
      if (t === "app.plans" || t === "app.addons") continue;
      const [cheia] = await consultar(tx, sql`select 1 from ${nomeSql(t)} limit 1`);
      if (cheia) throw new Error(`O banco de destino não está vazio (${t} tem dados). Nada foi alterado.`);
    }
    await tx.execute(sql`delete from app.addons`);
    await tx.execute(sql`delete from app.plans`);

    for (const t of await emOrdem(tx, Object.keys(contagens))) {
      const linhas = dados.get(t) ?? [];
      const [esquema, nome] = t.split(".");
      // Colunas calculadas pelo banco (ex.: auth.users.confirmed_at) não aceitam valor.
      const colunas = await consultar<{ c: string }>(
        tx,
        sql`select column_name as c from information_schema.columns
            where table_schema = ${esquema} and table_name = ${nome} and is_generated = 'NEVER' order by ordinal_position`,
      );
      const lista = sql.join(
        colunas.map((c) => sql.identifier(c.c)),
        sql`, `,
      );
      for (let i = 0; i < linhas.length; i += POR_VEZ) {
        const lote = `[${linhas.slice(i, i + POR_VEZ).join(",")}]`;
        await tx.execute(
          sql`insert into ${nomeSql(t)} (${lista}) select ${lista} from json_populate_recordset(null::${nomeSql(t)}, ${lote}::text::json)`,
        );
      }
      const [{ n }] = (await consultar<{ n: number }>(tx, sql`select count(*)::int as n from ${nomeSql(t)}`)) as [{ n: number }];
      if (n !== contagens[t]) throw new Error(`${t}: esperava ${contagens[t]} linhas e ficaram ${n}. Nada foi alterado.`);
    }
  });
  return contagens;
}
