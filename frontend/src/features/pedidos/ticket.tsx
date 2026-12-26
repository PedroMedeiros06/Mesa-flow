import { addonLabel, addressLines, formatMoney, PAYMENT_LABELS, type Order } from "@mesaflow/shared";
import { mascaraTelefone } from "@/lib/contato";
import { cobranca, destinoDo } from "./entrega";

export function minutosDesde(iso: string, agora: number) {
  return Math.max(0, Math.floor((agora - new Date(iso).getTime()) / 60_000));
}

export function hora(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/**
 * O que sai na impressora térmica de 80 mm. Fica escondido na tela; só aparece na impressão. Pedido para entrega
 * sai com o endereço, o telefone e quanto receber: é o papel que o entregador leva.
 */
export function TicketImpresso({ pedido, restaurante }: { pedido: Order; restaurante: string }) {
  const endereco = pedido.deliveryAddress;
  return (
    <div className="so-impressao" aria-hidden="true">
      <div>{restaurante}</div>
      <h1>Pedido {pedido.number}</h1>
      <div>
        {endereco ? <strong>ENTREGA</strong> : destinoDo(pedido)}, {hora(pedido.createdAt)}
        {pedido.customerName && `, ${pedido.customerName}`}
      </div>
      {endereco && (
        <>
          <hr />
          <div className="ticket-endereco">
            <strong>{addressLines(endereco)[0]}</strong>
            <br />
            {addressLines(endereco)[1]}
            {endereco.reference && (
              <>
                <br />
                Ref.: {endereco.reference}
              </>
            )}
            {pedido.customerPhone && (
              <>
                <br />
                Tel.: {mascaraTelefone(pedido.customerPhone)}
              </>
            )}
          </div>
        </>
      )}
      <hr />
      <ul>
        {pedido.items.filter((i) => !i.cancelled).map((i) => (
          <li key={i.id}>
            <strong>
              {i.quantity}x {i.name}
            </strong>
            {i.addons.map(addonLabel).map((texto) => (
              <div key={texto}>{texto}</div>
            ))}
            {i.removed.map((r) => (
              <div key={r}>SEM {r.toUpperCase()}</div>
            ))}
            {i.notes && <div>Obs.: {i.notes}</div>}
          </li>
        ))}
      </ul>
      {pedido.notes && (
        <>
          <hr />
          <div>Obs.: {pedido.notes}</div>
        </>
      )}
      <hr />
      {endereco ? (
        <>
          <div>Itens {formatMoney(pedido.subtotalCents - pedido.discountCents)}</div>
          <div>Entrega {pedido.deliveryFeeCents ? formatMoney(pedido.deliveryFeeCents) : "grátis"}</div>
          <div>
            <strong>{cobranca(pedido)}</strong>
          </div>
        </>
      ) : (
        <div>
          {pedido.tabLabel ? "Rodada" : "Total"} {formatMoney(pedido.totalCents)}
          {pedido.paymentMethod && ` (${PAYMENT_LABELS[pedido.paymentMethod]})`}
        </div>
      )}
    </div>
  );
}
