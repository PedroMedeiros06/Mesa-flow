import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import { abrirConexao, type Conexao } from "./conexao.js";
import * as schema from "./schema.js";

// Tipo base do Drizzle para Postgres: vale para o postgres-js (produção) e para o pglite (testes).
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export const DB = Symbol("DB");
const CONEXAO = Symbol("CONEXAO");
/** Confere a conexão antes de atender quem chega depois de uma pausa. null = sem banco configurado. */
export const BANCO_PRONTO = Symbol("BANCO_PRONTO");
export type BancoPronto = (() => Promise<void>) | null;

// Sem DATABASE_URL a API sobe mesmo assim (o /health avisa "not_configured"),
// para dar para rodar o front e os testes sem banco.
@Global()
@Module({
  providers: [
    {
      provide: CONEXAO,
      useFactory: (): Conexao | null => (process.env.DATABASE_URL ? abrirConexao(process.env.DATABASE_URL) : null),
    },
    {
      provide: DB,
      inject: [CONEXAO],
      useFactory: (c: Conexao | null): Database | null => (c ? drizzle(c.cliente, { schema }) : null),
    },
    {
      provide: BANCO_PRONTO,
      inject: [CONEXAO, DB],
      useFactory: (c: Conexao | null, db: Database | null): BancoPronto => (c && db ? () => c.pronta((q) => db.execute(q)) : null),
    },
  ],
  exports: [DB, BANCO_PRONTO],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(CONEXAO) private readonly conexao: Conexao | null) {}

  async onApplicationShutdown(): Promise<void> {
    await this.conexao?.cliente.end({ timeout: 5 });
  }
}
