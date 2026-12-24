import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findArea, placeKey, type DeliveryArea } from "@mesaflow/shared";
import { buscarCep, mascaraCep } from "@/lib/cep";
import { Campo, SeletorBusca } from "@/ui/componentes";
import { nomeDaArea, textoTaxa } from "../entrega/taxas";

export interface EnderecoDigitado {
  cep: string;
  /** O CEP digitado não existe: não vai para o pedido, para não confundir quem entrega. */
  cepErrado: boolean;
  /** Texto do campo de bairro; vira uma área quando bate com um nome da lista. */
  bairro: string;
  street: string;
  number: string;
  complement: string;
  reference: string;
}
export const enderecoVazio: EnderecoDigitado = { cep: "", cepErrado: false, bairro: "", street: "", number: "", complement: "", reference: "" };

/** O bairro escolhido, se o texto for um dos nomes da lista. */
export const areaEscolhida = (bairro: string, areas: DeliveryArea[]): DeliveryArea | undefined =>
  placeKey(bairro) ? areas.find((a) => placeKey(nomeDaArea(a, areas)) === placeKey(bairro)) : undefined;

/**
 * Endereço de entrega. O CEP é um atalho: preenche a rua e escolhe o bairro na lista do restaurante, que é o que
 * define a taxa. Sem CEP, ou com o ViaCEP fora do ar, dá para preencher tudo à mão.
 */
export function EnderecoEntrega({
  valor,
  aoMudar,
  areas,
  erros,
}: {
  valor: EnderecoDigitado;
  aoMudar: (mudanca: Partial<EnderecoDigitado>) => void;
  areas: DeliveryArea[];
  /** Chaves como vêm da validação: "delivery.street", "delivery.areaId"... */
  erros: Record<string, string | undefined>;
}) {
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const ultimo = useRef("");
  /** Rua que veio do último CEP. Se a pessoa não mexeu nela, sai junto quando o CEP muda. */
  const ruaDoCep = useRef("");
  /** Valor mais novo, para ler depois da espera pelo CEP. */
  const valorAtual = useRef(valor);
  useEffect(() => {
    valorAtual.current = valor;
  }, [valor]);
  const rua = useRef<HTMLInputElement>(null);
  const numero = useRef<HTMLInputElement>(null);

  const nomes = useMemo(() => areas.map((a) => nomeDaArea(a, areas)), [areas]);
  const taxaDe = useCallback(
    (nome: string) => {
      const area = areaEscolhida(nome, areas);
      return area && textoTaxa(area.feeCents);
    },
    [areas],
  );

  async function aoDigitarCep(texto: string) {
    const cep = mascaraCep(texto);
    aoMudar({ cep, cepErrado: false });
    if (cep === ultimo.current) return;
    ultimo.current = cep;
    setAviso(null);
    // Incompleto: esquece também uma busca que ainda não respondeu.
    setBuscando(cep.length === 9);
    if (cep.length < 9) return;

    const achado = await buscarCep(cep);
    // Mudou o CEP enquanto esperava: esta resposta não vale mais.
    if (ultimo.current !== cep) return;
    setBuscando(false);
    if (achado === "falhou") return setAviso("Não deu para buscar o CEP agora. Preencha o endereço à mão.");
    const ruaNova = achado === "nao-existe" ? "" : achado.street;
    const mudarRua = ruaNova || valorAtual.current.street === ruaDoCep.current ? { street: ruaNova } : {};
    ruaDoCep.current = ruaNova;
    if (achado === "nao-existe") {
      aoMudar({ cepErrado: true, ...mudarRua });
      return setAviso("CEP não encontrado. Confira o número, ou preencha o endereço à mão.");
    }

    const area = findArea(areas, achado);
    aoMudar({ bairro: area ? nomeDaArea(area, areas) : "", ...mudarRua });
    if (area) {
      (achado.street ? numero : rua).current?.focus();
      return;
    }
    const cidadeAtendida = areas.some((a) => a.state === achado.state && placeKey(a.city) === placeKey(achado.city));
    if (!cidadeAtendida) setAviso(`Ainda não entregamos em ${achado.city}. Dá para retirar no local.`);
    else if (!achado.district) setAviso(`Achamos ${achado.city}. Escolha o bairro na lista.`);
    else {
      setAviso(
        `O bairro desse CEP, ${achado.district}, não está na lista de entrega. Se ele aparecer com outro nome, escolha abaixo. Se não, dá para retirar no local.`,
      );
    }
  }

  return (
    <div className="sacola-endereco">
      <Campo
        rotulo="CEP (opcional)"
        inputMode="numeric"
        autoComplete="postal-code"
        placeholder="00000-000"
        value={valor.cep}
        onChange={(e) => void aoDigitarCep(e.target.value)}
        erro={erros["delivery.cep"]}
        ajuda={buscando ? "Buscando o endereço..." : aviso ? undefined : "Com ele, preenchemos a rua e o bairro para você."}
      />
      {aviso && (
        <p className="sacola-aviso" role="status">
          {aviso}
        </p>
      )}
      <SeletorBusca
        rotulo="Bairro"
        valor={valor.bairro}
        aoMudar={(bairro) => aoMudar({ bairro })}
        opcoes={nomes}
        detalhe={taxaDe}
        placeholder="Escolha ou digite"
        vazio="Ainda não entregamos nesse bairro. Dá para retirar no local."
        erro={erros["delivery.areaId"]}
      />
      <Campo
        ref={rua}
        rotulo="Rua"
        autoComplete="address-line1"
        value={valor.street}
        onChange={(e) => aoMudar({ street: e.target.value })}
        erro={erros["delivery.street"]}
        maxLength={120}
      />
      <div className="sacola-dupla">
        <Campo
          ref={numero}
          rotulo="Número"
          value={valor.number}
          onChange={(e) => aoMudar({ number: e.target.value })}
          erro={erros["delivery.number"]}
          maxLength={20}
          placeholder="ou S/N"
        />
        <Campo
          rotulo="Complemento"
          autoComplete="address-line2"
          value={valor.complement}
          onChange={(e) => aoMudar({ complement: e.target.value })}
          erro={erros["delivery.complement"]}
          maxLength={80}
          placeholder="Apto, bloco"
        />
      </div>
      <Campo
        rotulo="Ponto de referência (opcional)"
        value={valor.reference}
        onChange={(e) => aoMudar({ reference: e.target.value })}
        erro={erros["delivery.reference"]}
        maxLength={120}
        placeholder="Portão azul, ao lado da padaria"
      />
    </div>
  );
}
