import { ConflictException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  MAX_DELIVERY_AREAS,
  placeKey,
  type DeliveryAddress,
  type DeliveryArea,
  type deliveryAreaEditSchema,
  type deliveryAreasInputSchema,
  type deliveryInputSchema,
  type DeliverySettings,
} from "@mesaflow/shared";
import type { z } from "zod";
import { DB, type Database, type Transaction } from "../../db/database.module.js";
import { companies, deliveryAreas } from "../../db/schema.js";

const conflito = (message: string) => new ConflictException({ statusCode: 409, message });

/** Código de erro do Postgres, com ou sem o embrulho do Drizzle. */
function pgCode(erro: unknown): string | undefined {
  const e = erro as { code?: string; cause?: { code?: string } };
  return e.code ?? e.cause?.code;
}

const campos = {
  id: deliveryAreas.id,
  state: deliveryAreas.state,
  city: deliveryAreas.city,
  district: deliveryAreas.district,
  feeCents: deliveryAreas.feeCents,
};

/** Bairros atendidos e a taxa de cada um. */
@Injectable()
export class DeliveryService {
  constructor(@Inject(DB) private readonly db: Database | null) {}

  private get conn(): Database {
    if (!this.db) throw new ServiceUnavailableException({ statusCode: 503, message: "Banco não configurado." });
    return this.db;
  }

  async get(companyId: string): Promise<DeliverySettings> {
    const [[c], areas] = await Promise.all([
      this.conn
        .select({ enabled: companies.deliveryEnabled, state: companies.addressState, city: companies.addressCity })
        .from(companies)
        .where(eq(companies.id, companyId)),
      this.conn
        .select(campos)
        .from(deliveryAreas)
        .where(eq(deliveryAreas.companyId, companyId))
        .orderBy(asc(deliveryAreas.cityKey), asc(deliveryAreas.state), asc(deliveryAreas.districtKey)),
    ]);
    if (!c) throw new NotFoundException({ statusCode: 404, message: "Restaurante não encontrado." });
    return { enabled: c.enabled, areas, home: { state: c.state, city: c.city } };
  }

  /** Bairros em que o cliente pode pedir entrega. Vazio = só retirada: entrega desligada ou nenhuma taxa cadastrada. */
  async publicAreas(companyId: string): Promise<DeliveryArea[]> {
    return this.conn
      .select(campos)
      .from(deliveryAreas)
      .innerJoin(companies, eq(companies.id, deliveryAreas.companyId))
      .where(and(eq(deliveryAreas.companyId, companyId), eq(companies.deliveryEnabled, true)))
      .orderBy(asc(deliveryAreas.cityKey), asc(deliveryAreas.state), asc(deliveryAreas.districtKey));
  }

  /** Endereço e taxa para gravar no pedido. Bairro, cidade e taxa vêm do cadastro do restaurante, nunca do cliente. */
  async forOrder(
    tx: Transaction,
    companyId: string,
    dados: z.output<typeof deliveryInputSchema>,
  ): Promise<{ address: DeliveryAddress; feeCents: number }> {
    const [area] = await tx
      .select(campos)
      .from(deliveryAreas)
      .innerJoin(companies, eq(companies.id, deliveryAreas.companyId))
      .where(and(eq(deliveryAreas.companyId, companyId), eq(deliveryAreas.id, dados.areaId), eq(companies.deliveryEnabled, true)));
    if (!area) {
      const message = "O restaurante não está entregando nesse bairro agora. Escolha outro bairro ou retire no local.";
      throw new ConflictException({ statusCode: 409, message, issues: [{ path: "delivery.areaId", message }] });
    }
    const { cep, street, number, complement, reference } = dados;
    return {
      address: { cep, street, number, complement, reference, district: area.district, city: area.city, state: area.state },
      feeCents: area.feeCents,
    };
  }

  async setEnabled(companyId: string, enabled: boolean): Promise<DeliverySettings> {
    await this.conn.update(companies).set({ deliveryEnabled: enabled }).where(eq(companies.id, companyId));
    return this.get(companyId);
  }

  /**
   * Vários bairros da mesma cidade com a mesma taxa. Os que já têm taxa seguem o onExisting; no padrão
   * ("avisar") nada é gravado e a mensagem diz quais são.
   */
  async addAreas(companyId: string, dados: z.output<typeof deliveryAreasInputSchema>): Promise<DeliverySettings> {
    const cityKey = placeKey(dados.city);
    // Repetido no mesmo envio conta uma vez, com a primeira grafia.
    const pedidos = new Map<string, string>();
    for (const d of dados.districts) if (!pedidos.has(placeKey(d))) pedidos.set(placeKey(d), d);
    try {
      await this.conn.transaction(async (tx) => {
        const daCidade = and(eq(deliveryAreas.companyId, companyId), eq(deliveryAreas.state, dados.state), eq(deliveryAreas.cityKey, cityKey));
        const repetidos = await tx
          .select({ id: deliveryAreas.id, district: deliveryAreas.district, districtKey: deliveryAreas.districtKey })
          .from(deliveryAreas)
          .where(and(daCidade, inArray(deliveryAreas.districtKey, [...pedidos.keys()])))
          .orderBy(asc(deliveryAreas.districtKey));
        if (repetidos.length && dados.onExisting === "avisar") {
          const nomes = repetidos.map((r) => r.district).join(", ");
          throw conflito(`Já ${repetidos.length === 1 ? "tem" : "têm"} taxa: ${nomes}. Atualize a tela e confira a lista.`);
        }
        if (repetidos.length && dados.onExisting === "trocar") {
          await tx
            .update(deliveryAreas)
            .set({ feeCents: dados.feeCents })
            .where(inArray(deliveryAreas.id, repetidos.map((r) => r.id)));
        }
        const novos = new Map(pedidos);
        for (const r of repetidos) novos.delete(r.districtKey);
        if (!novos.size) return;
        const total = await tx.$count(deliveryAreas, eq(deliveryAreas.companyId, companyId));
        if (total + novos.size > MAX_DELIVERY_AREAS) throw conflito(`O limite é de ${MAX_DELIVERY_AREAS} bairros por restaurante.`);
        // Primeiro bairro: quem tinha dispensado a entrega mudou de ideia, então ela liga junto. Se já havia
        // bairros e o dono desligou, continua desligada: ele pode estar só arrumando as taxas.
        if (total === 0) await tx.update(companies).set({ deliveryEnabled: true }).where(eq(companies.id, companyId));
        // "sao paulo" entra no mesmo grupo de "São Paulo", com o nome que já estava lá.
        const [existente] = await tx.select({ city: deliveryAreas.city }).from(deliveryAreas).where(daCidade).limit(1);
        await tx.insert(deliveryAreas).values(
          [...novos].map(([districtKey, district]) => ({
            companyId,
            state: dados.state,
            city: existente?.city ?? dados.city,
            cityKey,
            district,
            districtKey,
            feeCents: dados.feeCents,
          })),
        );
      });
    } catch (erro) {
      // Outra tela cadastrou o mesmo bairro ao mesmo tempo.
      if (pgCode(erro) === "23505") throw conflito("Um desses bairros acabou de ser cadastrado. Atualize a tela.");
      throw erro;
    }
    return this.get(companyId);
  }

  async updateArea(companyId: string, id: string, dados: z.output<typeof deliveryAreaEditSchema>): Promise<DeliverySettings> {
    let mudou;
    try {
      mudou = await this.conn
        .update(deliveryAreas)
        .set({ district: dados.district, districtKey: placeKey(dados.district), feeCents: dados.feeCents })
        .where(and(eq(deliveryAreas.companyId, companyId), eq(deliveryAreas.id, id)))
        .returning({ id: deliveryAreas.id });
    } catch (erro) {
      if (pgCode(erro) === "23505") throw conflito("Esse bairro já tem taxa nesta cidade.");
      throw erro;
    }
    if (!mudou.length) throw new NotFoundException({ statusCode: 404, message: "Bairro não encontrado." });
    return this.get(companyId);
  }

  async removeArea(companyId: string, id: string): Promise<DeliverySettings> {
    const apagadas = await this.conn
      .delete(deliveryAreas)
      .where(and(eq(deliveryAreas.companyId, companyId), eq(deliveryAreas.id, id)))
      .returning({ id: deliveryAreas.id });
    if (!apagadas.length) throw new NotFoundException({ statusCode: 404, message: "Bairro não encontrado." });
    return this.get(companyId);
  }
}
