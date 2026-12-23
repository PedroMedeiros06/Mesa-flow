import { existsSync } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import type { HealthResponse } from "@mesaflow/shared";
import { DB, type Database } from "../db/database.module.js";
import { productImages } from "../db/schema.js";
import { StorageClient } from "../storage/storage.client.js";
import { escreverBackup, lerBackup } from "./formato.js";

const HORA = 60 * 60_000;
/** Quantos backups diários ficam guardados. */
export const GUARDAR = 14;
/** Os backups começam às 4h de São Paulo, com o restaurante fechado. */
const HORA_DO_BACKUP = 4;
/** Sem backup há mais tempo que isto, o /health avisa. */
const ATRASO = 36 * HORA;
/** Depois de uma falha (banco fora, por exemplo), espera antes de tentar de novo. */
const ESPERA_APOS_FALHA = 15 * 60_000;
/** Trava esquecida por um processo que morreu no meio. */
const TRAVA_VELHA = HORA;
const NOME = /^mesaflow-(\d{4}-\d{2}-\d{2})\.jsonl\.gz$/;

/** Dia do backup: antes das 4h ainda vale o de ontem. */
export function diaDoBackup(agora: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(agora.getTime() - HORA_DO_BACKUP * HORA));
}

/**
 * Backup diário em arquivo, ligado por BACKUP_DIR (uma pasta fora do site).
 * Não depende de agendador: a cada checagem o app vê se o backup do dia já existe. A checagem roda ao
 * iniciar, de hora em hora e a cada /health, porque a hospedagem pode encerrar o processo parado.
 */
@Injectable()
export class BackupService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger("Backup");
  private timer: NodeJS.Timeout | undefined;
  private emCurso: Promise<boolean> | undefined;
  private ultimaFalha = 0;

  constructor(
    @Inject(DB) private readonly db: Database | null,
    private readonly storage: StorageClient,
  ) {}

  private get pasta(): string | undefined {
    return process.env.BACKUP_DIR?.trim() || undefined;
  }

  onApplicationBootstrap(): void {
    if (!this.pasta || !this.db) return;
    this.verificar();
    this.timer = setInterval(() => this.verificar(), HORA);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.emCurso;
  }

  /** Dispara o backup do dia em segundo plano, se faltar. Nunca lança erro nem atrasa quem chamou. */
  verificar(): void {
    if (!this.pasta || !this.db || this.emCurso) return;
    if (Date.now() - this.ultimaFalha < ESPERA_APOS_FALHA) return;
    this.emCurso = this.fazerSeFaltar()
      .catch((erro: unknown) => {
        this.ultimaFalha = Date.now();
        this.log.error(`Falhou: ${erro instanceof Error ? erro.message : String(erro)}`);
        return false;
      })
      .finally(() => {
        this.emCurso = undefined;
      });
  }

  /** Situação para o /health: "late" quando o último backup bom tem mais de 36 horas (ou nunca houve). */
  async situacao(agora = new Date()): Promise<NonNullable<HealthResponse["backup"]>> {
    const pasta = this.pasta;
    if (!pasta) return "off";
    const ultimo = (await this.arquivos(pasta)).at(-1);
    if (!ultimo) return "late";
    const { mtimeMs } = await stat(join(pasta, ultimo));
    return agora.getTime() - mtimeMs > ATRASO ? "late" : "ok";
  }

  /** Devolve true se fez um backup agora. */
  async fazerSeFaltar(agora = new Date()): Promise<boolean> {
    const pasta = this.pasta;
    if (!pasta || !this.db) return false;
    const destino = join(pasta, `mesaflow-${diaDoBackup(agora)}.jsonl.gz`);
    if (existsSync(destino)) return false;
    await mkdir(pasta, { recursive: true, mode: 0o700 });
    const soltar = await this.travar(join(pasta, ".trava"));
    if (!soltar) return false;
    const temporario = `${destino}.tmp`;
    try {
      if (existsSync(destino)) return false;
      const contagens = await escreverBackup(this.db, temporario, agora);
      // Relê o arquivo antes de valer: um backup que não abre é pior que nenhum.
      await lerBackup(temporario);
      await rename(temporario, destino);
      const total = Object.values(contagens).reduce((s, n) => s + n, 0);
      this.log.log(`Backup do dia feito: ${total} linhas de ${Object.keys(contagens).length} tabelas.`);
      for (const velho of (await this.arquivos(pasta)).slice(0, -GUARDAR)) await rm(join(pasta, velho), { force: true });
      await this.copiarFotos(join(pasta, "fotos"));
      return true;
    } finally {
      await rm(temporario, { force: true });
      await soltar();
    }
  }

  /** Só os backups prontos, do mais velho para o mais novo. */
  private async arquivos(pasta: string): Promise<string[]> {
    if (!existsSync(pasta)) return [];
    return (await readdir(pasta)).filter((n) => NOME.test(n)).sort();
  }

  /** A hospedagem pode rodar mais de um processo: só um faz o backup. */
  private async travar(arquivo: string): Promise<(() => Promise<void>) | null> {
    const idade = await stat(arquivo).then((s) => Date.now() - s.mtimeMs, () => null);
    if (idade !== null && idade > TRAVA_VELHA) await rm(arquivo, { force: true });
    try {
      await (await open(arquivo, "wx", 0o600)).close();
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code === "EEXIST") return null;
      throw erro;
    }
    return () => rm(arquivo, { force: true });
  }

  /** Baixa só as fotos que ainda não estão na pasta. Uma foto com erro não estraga o backup do banco. */
  private async copiarFotos(pasta: string): Promise<void> {
    const raiz = resolve(pasta);
    const fotos = await this.db!.select({ path: productImages.path }).from(productImages);
    let novas = 0;
    let falhas = 0;
    for (const { path } of fotos) {
      const destino = resolve(raiz, path);
      if (!destino.startsWith(raiz + sep) || existsSync(destino)) continue;
      try {
        const res = await fetch(this.storage.publicUrl(path), { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(String(res.status));
        const bytes = Buffer.from(await res.arrayBuffer());
        await mkdir(dirname(destino), { recursive: true, mode: 0o700 });
        await writeFile(`${destino}.tmp`, bytes, { mode: 0o600 });
        await rename(`${destino}.tmp`, destino);
        novas++;
      } catch {
        falhas++;
      }
    }
    if (novas || falhas) this.log.log(`Fotos: ${novas} copiada(s), ${falhas} com erro (tenta de novo no próximo backup).`);
  }
}
