import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  formatMoney,
  orderTotals,
  parseMoney,
  PAYMENT_LABELS,
  PAYMENT_METHODS,
  storefrontOrderInputSchema,
  type PaymentMethod,
  type Storefront,
} from "@mesaflow/shared";
import { linkMapa, mascaraTelefone } from "@/lib/contato";
import { ApiErro } from "@/lib/http";
import { Aviso, Botao, Campo, CampoArea } from "@/ui/componentes";
import { Icone } from "@/ui/Icone";
import { resumoTaxas } from "../entrega/taxas";
import { adicionaisDa, mudarQuantidade, paraPedido, totalLinha, type LinhaCarrinho } from "../pedidos/carrinho";
import { Quantidade } from "../pedidos/Quantidade";
import { apiLoja } from "./api";
import { areaEscolhida, EnderecoEntrega, enderecoVazio, type EnderecoDigitado } from "./EnderecoEntrega";
import { iniciais } from "./vitrine";
import "./sacola.css";

type Etapa = "itens" | "dados";
type Recebimento = "entrega" | "retirada";

/**
 * Sacola do cliente, em dois passos: conferir os itens e depois dizer como recebe e paga. Fica montada mesmo
 * fechada: quem volta ao cardápio para pegar mais um item não perde o endereço que já digitou.
 */
export function Sacola({
  aberta,
  codigo,
  loja,
  linhas,
  aoMudar,
  aoFechar,
  aoRecarregar,
  aoPedir,
}: {
  aberta: boolean;
  codigo: string;
  loja: Storefront;
  linhas: LinhaCarrinho[];
  aoMudar: (f: (l: LinhaCarrinho[]) => LinhaCarrinho[]) => void;
  aoFechar: () => void;
  /** Um preço, a taxa ou um produto mudou no meio do pedido: lê o cardápio de novo e diz o que saiu da sacola. */
  aoRecarregar: () => Promise<string[]>;
  aoPedir: (id: string) => void;
}) {
  const id = useId();
  const janela = useRef<HTMLDialogElement>(null);
  const corpo = useRef<HTMLDivElement>(null);
  const [etapa, setEtapa] = useState<Etapa>("itens");
  const [recebimento, setRecebimento] = useState<Recebimento | null>(null);
  const [endereco, setEndereco] = useState<EnderecoDigitado>(enderecoVazio);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [pagamento, setPagamento] = useState<PaymentMethod | null>(null);
  const [troco, setTroco] = useState("");
  const [obs, setObs] = useState("");
  const [erros, setErros] = useState<Record<string, string | undefined>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Mesmo id nas novas tentativas do mesmo pedido: rede ruim não vira pedido em dobro.
  const [requisicao, setRequisicao] = useState(() => crypto.randomUUID());

  const areas = loja.deliveryAreas;
  const modo = areas.length ? recebimento : "retirada";
  const area = modo === "entrega" ? areaEscolhida(endereco.bairro, areas) : undefined;
  const totais = orderTotals(linhas.map(totalLinha), null, area?.feeCents);

  useEffect(() => {
    const d = janela.current;
    if (!d) return;
    if (aberta && !d.open) {
      setEtapa("itens");
      setErro(null);
      d.showModal();
    } else if (!aberta && d.open) d.close();
  }, [aberta]);

  function irPara(nova: Etapa) {
    setEtapa(nova);
    corpo.current?.scrollTo({ top: 0 });
  }

  /** Guarda o campo e tira o erro dele: quem está corrigindo não precisa continuar vendo o aviso. */
  const limpar = (...campos: string[]) =>
    setErros((atuais) => ({ ...atuais, ...Object.fromEntries(campos.map((c) => [c, undefined])) }));

  const mudarItens = (chave: string, quantidade: number) => {
    aoMudar((ls) => mudarQuantidade(ls, chave, quantidade));
    setRequisicao(crypto.randomUUID());
    setErro(null);
  };

  async function pedir(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    const { bairro: _, cepErrado, ...onde } = endereco;
    const trocoCents = troco.trim() ? parseMoney(troco) : null;
    const dados = storefrontOrderInputSchema.safeParse({
      clientRequestId: requisicao,
      customerName: nome,
      customerPhone: telefone,
      paymentMethod: pagamento ?? undefined,
      receivedCents: pagamento === "dinheiro" ? trocoCents : null,
      notes: obs,
      items: paraPedido(linhas),
      delivery: modo === "entrega" ? { ...onde, cep: cepErrado ? "" : onde.cep, areaId: area?.id ?? "" } : null,
      expectedTotalCents: totais.totalCents,
    });
    const novos: Record<string, string> = {};
    if (!modo) novos.recebimento = "Escolha entrega ou retirada";
    if (!dados.success) for (const i of dados.error.issues) novos[i.path.join(".")] ??= i.message;
    if (pagamento === "dinheiro") {
      if (troco.trim() && trocoCents === null) novos.receivedCents = "Valor inválido. Use, por exemplo, 100,00";
      else if (trocoCents !== null && trocoCents < totais.totalCents) novos.receivedCents = `Precisa ser pelo menos ${formatMoney(totais.totalCents)}`;
    }
    setErros(novos);
    setErro(null);
    if (!dados.success || Object.keys(novos).length) {
      // Leva até o primeiro erro, que pode estar fora da vista.
      requestAnimationFrame(() => {
        const primeiro = corpo.current?.querySelector<HTMLElement>(".campo-erro");
        const campo = primeiro?.closest(".campo, fieldset");
        campo?.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true });
        campo?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return;
    }

    setEnviando(true);
    try {
      const pedido = await apiLoja.pedir(codigo, dados.data);
      aoPedir(pedido.id);
    } catch (falha) {
      setErro(
        falha instanceof ApiErro
          ? falha.message === "Dados inválidos"
            ? (falha.issues[0]?.message ?? falha.message)
            : falha.message
          : "Não foi possível enviar. Confira a internet e tente de novo.",
      );
      // Produto, preço ou taxa mudou: mostra os valores de agora junto do aviso.
      if (falha instanceof ApiErro && (falha.status === 409 || falha.status === 400)) {
        const sairam = await aoRecarregar().catch((): string[] => []);
        if (sairam.length) {
          // Nunca tira um item calado: o cliente pediria de novo sem perceber que falta um.
          const sobrou = linhas.some((l) => !sairam.includes(l.produto.name));
          setErro(
            `${juntar(sairam)} ${sairam.length === 1 ? "acabou e saiu" : "acabaram e saíram"} da sacola. ` +
              (sobrou ? "Confira os itens antes de pedir." : "Escolha outro item no cardápio."),
          );
          setRequisicao(crypto.randomUUID());
        }
        if (sairam.length || falha.issues.some((i) => i.path.split(".")[0] === "items")) irPara("itens");
      }
      setEnviando(false);
    }
  }

  const vazia = linhas.length === 0;
  return (
    <dialog
      ref={janela}
      className="sacola"
      aria-labelledby={`${id}-titulo`}
      onClose={aoFechar}
      onClick={(e) => {
        // clique no fundo escuro fecha
        if (e.target === e.currentTarget) aoFechar();
      }}
    >
      <div className="sacola-dentro">
        <header className="sacola-topo">
          {etapa === "dados" && !vazia && (
            <button type="button" className="icone-btn" onClick={() => irPara("itens")} aria-label="Voltar aos itens">
              <Icone nome="voltar" />
            </button>
          )}
          <h2 id={`${id}-titulo`}>{etapa === "itens" || vazia ? "Sua sacola" : "Finalizar pedido"}</h2>
          <button type="button" className="icone-btn" onClick={aoFechar} aria-label="Fechar">
            <Icone nome="fechar" />
          </button>
        </header>

        <div ref={corpo} className="sacola-corpo">
          {vazia ? (
            <p className="suave">Ainda não há nada aqui. Escolha um produto no cardápio e ele aparece nesta lista.</p>
          ) : etapa === "itens" ? (
            <>
              <ul className="sacola-itens">
                {linhas.map((l) => (
                  <li key={l.chave}>
                    {l.produto.imageUrl ? (
                      <img src={l.produto.imageUrl} alt="" />
                    ) : (
                      <span className="sacola-sem-foto" aria-hidden="true">
                        {iniciais(l.produto.name)}
                      </span>
                    )}
                    <div className="sacola-item">
                      <strong>{l.produto.name}</strong>
                      <Escolhas linha={l} />
                      <div className="sacola-item-base">
                        <Quantidade valor={l.quantidade} nome={l.produto.name} aoMudar={(q) => mudarItens(l.chave, q)} />
                        <strong className="num">{formatMoney(totalLinha(l))}</strong>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <button type="button" className="link-btn sacola-mais" onClick={aoFechar}>
                Adicionar mais itens
              </button>
            </>
          ) : (
            <form id={`${id}-form`} className="sacola-form" onSubmit={pedir} noValidate>
              {areas.length > 0 ? (
                <fieldset>
                  <legend>Como você quer receber?</legend>
                  <div className="sacola-modos">
                    {(
                      [
                        ["entrega", "Entrega", resumoTaxas(areas), "entrega"],
                        ["retirada", "Retirar no local", "Sem taxa", "loja"],
                      ] as const
                    ).map(([valor, rotulo, detalhe, icone]) => (
                      <button
                        key={valor}
                        type="button"
                        aria-pressed={modo === valor}
                        onClick={() => {
                          setRecebimento(valor);
                          limpar("recebimento", "receivedCents");
                        }}
                      >
                        <Icone nome={icone} tamanho={24} />
                        <strong>{rotulo}</strong>
                        <span>{detalhe}</span>
                      </button>
                    ))}
                  </div>
                  {erros.recebimento && <span className="campo-erro">{erros.recebimento}</span>}
                </fieldset>
              ) : (
                <p className="sacola-aviso">Este restaurante trabalha apenas com retirada no local.</p>
              )}

              {modo === "entrega" && (
                <fieldset>
                  <legend>Onde entregar</legend>
                  <EnderecoEntrega
                    valor={endereco}
                    areas={areas}
                    erros={erros}
                    aoMudar={(mudanca) => {
                      setEndereco((atual) => ({ ...atual, ...mudanca }));
                      limpar(...Object.keys(mudanca).map((c) => (c === "bairro" ? "delivery.areaId" : `delivery.${c}`)));
                    }}
                  />
                </fieldset>
              )}
              {modo === "retirada" && loja.company.address && (
                <p className="sacola-retirar">
                  <Icone nome="loja" tamanho={20} />
                  <span>
                    Retire em {loja.company.address}.{" "}
                    <a href={linkMapa(loja.company.address)} target="_blank" rel="noreferrer">
                      Como chegar
                    </a>
                  </span>
                </p>
              )}

              <fieldset>
                <legend>Seus dados</legend>
                <Campo
                  rotulo="Nome"
                  value={nome}
                  onChange={(e) => {
                    setNome(e.target.value);
                    limpar("customerName");
                  }}
                  erro={erros.customerName}
                  autoComplete="given-name"
                  maxLength={60}
                />
                <Campo
                  rotulo="Telefone com DDD"
                  inputMode="tel"
                  autoComplete="tel-national"
                  value={telefone}
                  onChange={(e) => {
                    setTelefone(mascaraTelefone(e.target.value));
                    limpar("customerPhone");
                  }}
                  erro={erros.customerPhone}
                  placeholder="(11) 98888-7777"
                  ajuda="Só para o restaurante falar com você sobre o pedido."
                />
              </fieldset>

              <fieldset>
                <legend>Como vai pagar{modo && ` na ${modo}`}</legend>
                <div className="segmentos segmentos-4">
                  {PAYMENT_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={pagamento === m}
                      onClick={() => {
                        setPagamento(m);
                        limpar("paymentMethod", "receivedCents");
                      }}
                    >
                      {PAYMENT_LABELS[m]}
                    </button>
                  ))}
                </div>
                {erros.paymentMethod && <span className="campo-erro">{erros.paymentMethod}</span>}
                {pagamento === "dinheiro" && (
                  <Campo
                    rotulo="Troco para quanto? (opcional)"
                    inputMode="decimal"
                    placeholder="100,00"
                    value={troco}
                    onChange={(e) => {
                      setTroco(e.target.value);
                      limpar("receivedCents");
                    }}
                    erro={erros.receivedCents}
                  />
                )}
              </fieldset>

              <CampoArea
                rotulo="Observação (opcional)"
                value={obs}
                onChange={(e) => setObs(e.target.value)}
                maxLength={300}
                rows={2}
                placeholder={modo === "entrega" ? "Ex.: o interfone não funciona, ligue ao chegar" : "Ex.: chego às 19h"}
              />

              <p className="suave sacola-privacidade">
                Seus dados vão só para o restaurante, para este pedido. <Link to="/privacidade">Privacidade</Link>
              </p>
            </form>
          )}
        </div>

        {vazia ? (
          <footer className="sacola-pe">
            {erro && <Aviso>{erro}</Aviso>}
            <Botao largo onClick={aoFechar}>
              Ver o cardápio
            </Botao>
          </footer>
        ) : (
          <footer className="sacola-pe">
            {erro && <Aviso>{erro}</Aviso>}
            <dl className="totais">
              {etapa === "dados" && modo === "entrega" && (
                <>
                  <div>
                    <dt>Itens</dt>
                    <dd className="num">{formatMoney(totais.subtotalCents)}</dd>
                  </div>
                  <div>
                    <dt>Entrega{area && ` em ${area.district}`}</dt>
                    <dd className="num">{area ? (area.feeCents ? formatMoney(area.feeCents) : "Grátis") : "escolha o bairro"}</dd>
                  </div>
                </>
              )}
              <div className="sacola-total">
                <dt>{etapa === "itens" && areas.length > 0 ? "Itens" : "Total"}</dt>
                <dd className="numeral">{formatMoney(etapa === "itens" ? totais.subtotalCents : totais.totalCents)}</dd>
              </div>
            </dl>
            {etapa === "itens" ? (
              <Botao key="continuar" largo onClick={() => irPara("dados")}>
                Continuar
              </Botao>
            ) : (
              <Botao key="pedir" largo type="submit" form={`${id}-form`} carregando={enviando} textoCarregando="Enviando...">
                Fazer pedido
              </Botao>
            )}
          </footer>
        )}
      </div>
    </dialog>
  );
}

/** "Bacon Lovers", "Bacon Lovers e Chope", "Bacon Lovers, Chope e Suco" */
const juntar = (nomes: string[]) => (nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : (nomes[0] ?? ""));

/** Adicionais, o que foi tirado e a observação de um item. */
function Escolhas({ linha }: { linha: LinhaCarrinho }) {
  const textos = [
    ...adicionaisDa(linha).map((a) => `+ ${a.name}`),
    ...linha.removidos.map((r) => `sem ${linha.produto.removable.find((x) => x.ingredientId === r)?.name.toLowerCase() ?? ""}`),
    ...(linha.obs ? [`“${linha.obs}”`] : []),
  ];
  return textos.length ? <span className="suave sacola-escolhas">{textos.join(", ")}</span> : null;
}
