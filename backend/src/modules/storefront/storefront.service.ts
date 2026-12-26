import { ConflictException, HttpException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { ACTIVE_STATUSES, openingAt, type Order, type PublicOrder, type Storefront, type storefrontOrderInputSchema } from "@mesaflow/shared";
import type { z } from "zod";
import { DB, type Database } from "../../db/database.module.js";
import { companies } from "../../db/schema.js";
import type { Falta } from "../stock/stock.service.js";
import { DeliveryService } from "../delivery/delivery.service.js";
import { OrdersService } from "../orders/orders.service.js";
import { PlanLimitsService } from "../plan-limits/plan-limits.service.js";

type PedidoVitrine = z.output<typeof storefrontOrderInputSchema>;

/** Tamanho do ranking de mais pedidos. A tela separa por categoria, então vai bem além do que ela mostra. */
const MAIS_PEDIDOS = 200;

const indisponivel = () =>
  new NotFoundException({ statusCode: 404, message: "Este cardápio não existe ou está fora do ar no momento." });

/** "Rua dos Pinheiros, 870, Pinheiros, São Paulo/SP". Sem rua ou cidade não ajuda ninguém a chegar. */
function enderecoEmLinha(c: Pick<typeof companies.$inferSelect, "addressStreet" | "addressNumber" | "addressDistrict" | "addressCity" | "addressState">) {
  if (!c.addressStreet || !c.addressCity) return null;
  const cidade = c.addressState ? `${c.addressCity}/${c.addressState}` : c.addressCity;
  return [c.addressStreet, c.addressNumber, c.addressDistrict, cidade].filter(Boolean).join(", ");
}

/** Rotas públicas da vitrine: o cliente vê o cardápio, faz o pedido e acompanha, sem login. */
@Injectable()
export class StorefrontService {
  constructor(
    @Inject(DB) private readonly db: Database | null,
    private readonly orders: OrdersService,
    private readonly limites: PlanLimitsService,
    private readonly entrega: DeliveryService,
  ) {}

  private get conn(): Database {
    if (!this.db) throw new ServiceUnavailableException({ statusCode: 503, message: "Banco não configurado." });
    return this.db;
  }

  /** Restaurante ativo pelo código; bloqueado ou inexistente dá a mesma resposta (não revela o motivo). */
  private async loja(code: string) {
    const [loja] = await this.conn
      .select({ id: companies.id, code: companies.code, name: companies.name, whatsapp: companies.whatsapp, hours: companies.openingHours })
      .from(companies)
      .where(and(eq(companies.code, code), eq(companies.status, "active")));
    // Plano sem cardápio online: a vitrine fica fora do ar, com a mesma resposta de restaurante bloqueado.
    if (!loja || !(await this.limites.moduloLigado(loja.id, "storefront"))) throw indisponivel();
    return loja;
  }

  async show(code: string): Promise<Storefront> {
    const { id, hours, ...company } = await this.loja(code);
    const [menu, featured, deliveryAreas, [endereco]] = await Promise.all([
      this.orders.menu(id),
      this.orders.maisPedidos(id, MAIS_PEDIDOS),
      this.entrega.publicAreas(id),
      this.conn
        .select({
          addressStreet: companies.addressStreet,
          addressNumber: companies.addressNumber,
          addressDistrict: companies.addressDistrict,
          addressCity: companies.addressCity,
          addressState: companies.addressState,
        })
        .from(companies)
        .where(eq(companies.id, id)),
    ]);
    return { company: { ...company, address: endereco ? enderecoEmLinha(endereco) : null }, menu, hours, featured, deliveryAreas };
  }

  async order(code: string, data: PedidoVitrine): Promise<{ order: PublicOrder; created: boolean }> {
    const { id: companyId, hours, ...company } = await this.loja(code);
    const { delivery, ...pedido } = data;
    try {
      const { order, created } = await this.orders.registrar(companyId, null, {
        ...pedido,
        origin: "vitrine",
        discount: null,
        delivery: delivery ? (tx) => this.entrega.forOrder(tx, companyId, delivery) : undefined,
      }, async () => {
        // Aqui, e não antes: repetir um pedido que já entrou devolve o pedido, mesmo que tenha fechado nesse meio tempo.
        const agora = openingAt(hours, new Date());
        if (agora.open) return;
        const message = `${agora.label}. Sua sacola fica guardada neste aparelho.`;
        throw new ConflictException({ statusCode: 409, message, issues: [{ path: "hours", message }] });
      });
      return { order: publico(order, company), created };
    } catch (erro) {
      // Para o cliente, sem saldos internos: só o nome do que acabou.
      const corpo = erro instanceof HttpException ? (erro.getResponse() as { shortages?: Falta[] }) : null;
      if (erro instanceof ConflictException && corpo?.shortages) {
        const nomes = corpo.shortages.map((f) => f.name.toLowerCase()).join(", ");
        const message = `Não há ${nomes} para a quantidade pedida. Diminua a quantidade ou tire o item.`;
        throw new ConflictException({ statusCode: 409, message, issues: [{ path: "items", message }] });
      }
      throw erro;
    }
  }

  async track(code: string, id: string): Promise<PublicOrder> {
    const { id: companyId, hours: _, ...company } = await this.loja(code);
    const order = await this.orders.find(companyId, id);
    if (!order) throw new NotFoundException({ statusCode: 404, message: "Pedido não encontrado." });
    return publico(order, company);
  }
}

function publico(o: Order, company: PublicOrder["company"]): PublicOrder {
  const andando = (ACTIVE_STATUSES as readonly string[]).includes(o.status);
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    customerName: o.customerName,
    notes: o.notes,
    paymentMethod: o.paymentMethod,
    totalCents: o.totalCents,
    createdAt: o.createdAt,
    statusChangedAt: o.statusChangedAt,
    cancelReason: o.cancelReason,
    items: o.items,
    delivery: o.deliveryAddress && {
      feeCents: o.deliveryFeeCents,
      district: o.deliveryAddress.district,
      // Quem tem o link confere o endereço enquanto o pedido anda; depois ele não precisa ficar exposto.
      address: andando ? o.deliveryAddress : null,
    },
    company,
  };
}
