import { formatMoney, ORDER_ORIGIN_LABELS, type Order } from "@mesaflow/shared";

/** Para onde o pedido vai: a mesa, "Entrega", "Retirada" (cardápio online) ou "Balcão". */
export function destinoDo(pedido: Pick<Order, "tabLabel" | "deliveryAddress" | "origin">): string {
  if (pedido.tabLabel) return pedido.tabLabel;
  if (pedido.deliveryAddress) return "Entrega";
  return pedido.origin === "vitrine" ? "Retirada" : ORDER_ORIGIN_LABELS[pedido.origin];
}

const FORMA = { dinheiro: "em dinheiro", pix: "por Pix", credito: "no crédito", debito: "no débito" } as const;

/** O que quem entrega precisa receber e levar: "Receber R$ 46,90 em dinheiro. Levar R$ 3,10 de troco para R$ 50,00." */
export function cobranca(pedido: Pick<Order, "totalCents" | "paymentMethod" | "receivedCents" | "changeCents">): string {
  const receber = `Receber ${formatMoney(pedido.totalCents)}${pedido.paymentMethod ? ` ${FORMA[pedido.paymentMethod]}` : ""}.`;
  if (pedido.paymentMethod === "credito" || pedido.paymentMethod === "debito") return `${receber} Levar a maquininha.`;
  if (pedido.changeCents > 0 && pedido.receivedCents !== null) {
    return `${receber} Levar ${formatMoney(pedido.changeCents)} de troco para ${formatMoney(pedido.receivedCents)}.`;
  }
  return receber;
}
