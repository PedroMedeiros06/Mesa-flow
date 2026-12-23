// Restaura um backup num banco NOVO e vazio, já com as migrações aplicadas. Passo a passo em docs/BACKUP.md.
//   npm run backup:conferir -w @mesaflow/backend -- <arquivo.jsonl.gz>
//   npm run backup:restaurar -w @mesaflow/backend -- <arquivo.jsonl.gz>
// O destino vem de RESTORE_DATABASE_URL, nunca de DATABASE_URL, para não acertar o banco em uso por engano.
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { lerBackup } from "../dist/backup/formato.js";
import { restaurarBackup } from "../dist/backup/restaurar.js";

const args = process.argv.slice(2);
const soConferir = args.includes("--conferir");
const arquivo = args.find((a) => !a.startsWith("--"));
if (!arquivo) {
  console.error("Informe o arquivo de backup (caminho completo).");
  process.exit(1);
}

if (soConferir) {
  const { cabecalho, contagens } = await lerBackup(resolve(arquivo));
  console.log(`Backup íntegro, feito em ${cabecalho.criadoEm}.`);
  console.table(contagens);
  process.exit(0);
}

const url = process.env.RESTORE_DATABASE_URL?.trim();
if (!url) {
  console.error("Defina RESTORE_DATABASE_URL no .env com o endereço do banco novo.");
  process.exit(1);
}
if (url === process.env.DATABASE_URL?.trim()) {
  console.error("RESTORE_DATABASE_URL é igual a DATABASE_URL. Use um banco novo.");
  process.exit(1);
}
console.log("Destino:", url.split("@")[1]?.split("/")[0] ?? "(formato inesperado)");
const cliente = postgres(url, { prepare: false, max: 1, connect_timeout: 15, onnotice: () => {} });
try {
  console.table(await restaurarBackup(drizzle(cliente), resolve(arquivo)));
  console.log("Restaurado.");
} catch (erro) {
  console.error("Não restaurou:", erro.message);
  process.exitCode = 1;
} finally {
  await cliente.end();
}
