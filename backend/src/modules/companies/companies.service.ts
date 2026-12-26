import { ConflictException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { CompanySettings, companySettingsInputSchema, Shift } from "@mesaflow/shared";
import type { z } from "zod";
import { DB, type Database } from "../../db/database.module.js";
import { companies, tabs } from "../../db/schema.js";

const campos = {
  code: companies.code,
  name: companies.name,
  legalName: companies.legalName,
  document: companies.document,
  whatsapp: companies.whatsapp,
  serviceFeeBps: companies.serviceFeeBps,
  usesTables: companies.usesTables,
  hours: companies.openingHours,
};

/** Dados do restaurante da sessão (tela Ajustes). */
@Injectable()
export class CompaniesService {
  constructor(@Inject(DB) private readonly db: Database | null) {}

  private get conn(): Database {
    if (!this.db) throw new ServiceUnavailableException({ statusCode: 503, message: "Banco não configurado." });
    return this.db;
  }

  async get(companyId: string): Promise<CompanySettings> {
    const [c] = await this.conn.select(campos).from(companies).where(eq(companies.id, companyId));
    if (!c) throw new NotFoundException({ statusCode: 404, message: "Restaurante não encontrado." });
    return c;
  }

  async update(companyId: string, dados: z.output<typeof companySettingsInputSchema>): Promise<CompanySettings> {
    if (dados.usesTables === false) {
      // Esconder a tela com conta aberta deixaria a conta sem como fechar.
      const abertas = await this.conn.$count(tabs, and(eq(tabs.companyId, companyId), eq(tabs.status, "aberta")));
      if (abertas) {
        const message = `Feche ${abertas === 1 ? "a mesa aberta" : `as ${abertas} mesas abertas`} antes de desligar o atendimento em mesas.`;
        throw new ConflictException({ statusCode: 409, message, issues: [{ path: "usesTables", message }] });
      }
    }
    return this.gravar(companyId, dados);
  }

  async setHours(companyId: string, openingHours: Shift[]): Promise<CompanySettings> {
    return this.gravar(companyId, { openingHours });
  }

  private async gravar(companyId: string, dados: Partial<typeof companies.$inferInsert>): Promise<CompanySettings> {
    const [c] = await this.conn.update(companies).set(dados).where(eq(companies.id, companyId)).returning(campos);
    if (!c) throw new NotFoundException({ statusCode: 404, message: "Restaurante não encontrado." });
    return c;
  }
}
