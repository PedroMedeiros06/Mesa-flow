import { addressLines, type Order } from "@mesaflow/shared";
import { linkMapa, linkWhatsapp, mascaraTelefone } from "@/lib/contato";
import { cobranca } from "./entrega";

/** O que quem entrega precisa saber: onde é, com quem falar e quanto receber. */
export function DadosEntrega({ pedido, mensagem }: { pedido: Order; /** Texto pronto para o WhatsApp do cliente. */ mensagem?: string }) {
  const endereco = pedido.deliveryAddress;
  if (!endereco) return null;
  const [rua, lugar] = addressLines(endereco);
  return (
    <div className="dados-entrega">
      <p>
        <a href={linkMapa(endereco)} target="_blank" rel="noreferrer" title="Abrir no mapa">
          {rua}
        </a>
        <span>{lugar}</span>
        {endereco.reference && <span>Referência: {endereco.reference}</span>}
      </p>
      <p>
        <strong>{pedido.customerName}</strong>{" "}
        {pedido.customerPhone && (
          <a href={linkWhatsapp(pedido.customerPhone, mensagem)} target="_blank" rel="noreferrer" title="Falar no WhatsApp">
            {mascaraTelefone(pedido.customerPhone)}
          </a>
        )}
      </p>
      <p className="dados-entrega-cobrar">{cobranca(pedido)}</p>
    </div>
  );
}
