import { useState } from "react";
import { placeKey, type DeliveryArea } from "@mesaflow/shared";
import { Botao, Campo, Dialogo } from "@/ui/componentes";
import { porCidade, textoTaxa } from "../entrega/taxas";

/** Com poucos bairros a lista cabe na tela e a busca só atrapalha. */
const COM_BUSCA = 10;

/** Onde o restaurante entrega e por quanto, para o cliente saber antes de montar o pedido. */
export function BairrosAtendidos({ areas, aoFechar }: { areas: DeliveryArea[]; aoFechar: () => void }) {
  const [busca, setBusca] = useState("");
  const chave = placeKey(busca);
  const achadas = chave ? areas.filter((a) => placeKey(`${a.district} ${a.city}`).includes(chave)) : areas;

  return (
    <Dialogo
      aberto
      aoFechar={aoFechar}
      titulo="Onde entregamos"
      acoes={
        <Botao variante="claro" onClick={aoFechar}>
          Fechar
        </Botao>
      }
    >
      {areas.length > COM_BUSCA && (
        <Campo rotulo="Buscar bairro" value={busca} onChange={(e) => setBusca(e.target.value)} autoComplete="off" />
      )}
      {achadas.length === 0 && <p className="suave">Ainda não entregamos em “{busca.trim()}”. Dá para retirar no local.</p>}
      {porCidade(achadas).map((g) => (
        <section key={g.chave} className="bairros-cidade">
          <h3>
            {g.city}, {g.state}
          </h3>
          <ul>
            {g.areas.map((a) => (
              <li key={a.id}>
                <span>{a.district}</span>
                <strong className="num">{textoTaxa(a.feeCents)}</strong>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Dialogo>
  );
}
