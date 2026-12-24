import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  formatMoney,
  orderTotals,
  parseMoney,
  PAYMENT_LABELS,
  PAYMENT_METHODS,
  storefrontOrderInputSchema,
  type PaymentMethod,
  type SellableProduct,
  type Storefront,
} from "@mesaflow/shared";
import { ApiErro } from "@/lib/http";
import { Aviso, Botao, Campo, CampoArea, CorteComanda, Dialogo, Etiqueta, Marca } from "@/ui/componentes";
import { Icone } from "@/ui/Icone";
import { adicionaisDa, adicionar, mudarQuantidade, paraPedido, temEscolhas, totalLinha, type LinhaCarrinho, type NovaLinha } from "../pedidos/carrinho";
import { EscolherItem } from "../pedidos/EscolherItem";
import { Quantidade } from "../pedidos/Quantidade";
import { apiLoja } from "./api";
import { guardarCarrinho, guardarUltimoPedido, lerCarrinho, lerUltimoPedido } from "./guardado";
import { buscar, destaques, iniciais } from "./vitrine";
import "../pedidos/pedidos.css";
import "./loja.css";

/** (11) 98888-7777 enquanto a pessoa digita. */
export function mascaraTelefone(texto: string) {
  const d = texto.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function linkWhatsapp(numero: string, texto?: string) {
  const d = numero.replace(/\D/g, "");
  // DDD + número tem 10 ou 11 dígitos (o DDD 55 existe, no RS); com mais que isso já veio com o país.
  const comPais = d.length <= 11 ? `55${d}` : d;
  return `https://wa.me/${comPais}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
}

function Preco({ p }: { p: SellableProduct }) {
  if (p.promoPriceCents === null) return <strong className="num">{formatMoney(p.priceCents)}</strong>;
  return (
    <span className="num">
      <strong>{formatMoney(p.promoPriceCents)}</strong>{" "}
      <s className="suave">
        <span className="so-leitor">antes </span>
        {formatMoney(p.priceCents)}
      </s>
    </span>
  );
}

/** Põe direto na sacola, ou abre as escolhas se o produto tiver. Depois mostra quantos já estão lá. */
function BotaoMais({ p, qtd, aoClicar }: { p: SellableProduct; qtd: number; aoClicar: () => void }) {
  return (
    <button
      type="button"
      className={`vit-mais ${qtd ? "vit-mais-tem" : ""}`}
      onClick={aoClicar}
      aria-label={`Adicionar ${p.name}${qtd ? `, ${qtd} na sacola` : ""}`}
    >
      {qtd ? <span className="num">{qtd}</span> : <Icone nome="mais" tamanho={20} />}
    </button>
  );
}

type AcoesProduto = {
  qtdDe: (id: string) => number;
  aoAbrir: (p: SellableProduct) => void;
  aoSomar: (p: SellableProduct) => void;
};

function ListaProdutos({ produtos, qtdDe, aoAbrir, aoSomar }: AcoesProduto & { produtos: SellableProduct[] }) {
  return (
    <ul className="vit-lista">
      {produtos.map((p) => (
        <li key={p.id} className={`${p.imageUrl ? "com-foto" : ""} ${p.soldOut ? "esgotado" : ""}`}>
          <button type="button" className="vit-prod" disabled={p.soldOut} onClick={() => aoAbrir(p)}>
            <span className="vit-prod-texto">
              <strong className="vit-nome">{p.name}</strong>
              {p.description && <span className="suave vit-desc">{p.description}</span>}
              {p.soldOut ? (
                <Etiqueta tom="neutra" icone="relogio">
                  Esgotado
                </Etiqueta>
              ) : (
                <Preco p={p} />
              )}
            </span>
            {p.imageUrl && <img src={p.imageUrl} alt="" loading="lazy" />}
          </button>
          {!p.soldOut && <BotaoMais p={p} qtd={qtdDe(p.id)} aoClicar={() => aoSomar(p)} />}
        </li>
      ))}
    </ul>
  );
}

/** Abas presas no topo: "Todos" (null) e uma por categoria. */
function Abas({
  cats,
  aba,
  aoTrocar,
}: {
  cats: Storefront["menu"]["categories"];
  aba: string | null;
  aoTrocar: (id: string | null) => void;
}) {
  const inicio = useRef<HTMLDivElement>(null);
  const faixa = useRef<HTMLDivElement>(null);

  // Rola só a faixa, para a aba escolhida ficar inteira na tela.
  useEffect(() => {
    const f = faixa.current;
    const item = f?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (f && item) f.scrollTo({ left: item.offsetLeft - (f.clientWidth - item.offsetWidth) / 2, behavior: "smooth" });
  }, [aba]);

  function trocar(id: string | null) {
    aoTrocar(id);
    // Quem já rolou a lista recomeça do topo da aba nova, com as abas ainda presas.
    const topo = inicio.current?.getBoundingClientRect().top ?? 0;
    if (topo < 0) window.scrollTo({ top: window.scrollY + topo, behavior: "instant" });
  }

  return (
    <>
      <div ref={inicio} className="vit-cats-inicio" />
      <div className="vit-cats" role="group" aria-label="Categorias">
        <div ref={faixa} className="vit-faixa">
          {[{ id: null, name: "Todos" }, ...cats].map((c) => (
            <button key={c.id ?? "todos"} type="button" aria-pressed={c.id === aba} onClick={() => trocar(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function Rodape({ loja }: { loja: Storefront["company"] }) {
  return (
    <footer className="vit-rodape">
      <div className="vit-largura">
        <Marca className="vit-rodape-marca" />
        <nav aria-label="Rodapé">
          <ul className="vit-rodape-links">
            {loja.whatsapp && (
              <li>
                <a href={linkWhatsapp(loja.whatsapp)} target="_blank" rel="noreferrer">
                  Fale com o restaurante
                </a>
              </li>
            )}
            {loja.address && (
              <li>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loja.address)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Como chegar
                </a>
              </li>
            )}
            <li>
              <Link to="/">Conheça o MesaFlow</Link>
            </li>
          </ul>
          <ul className="vit-rodape-links vit-rodape-menor">
            <li>
              <Link to="/privacidade">Privacidade</Link>
            </li>
            <li>
              <Link to="/termos">Termos de uso</Link>
            </li>
          </ul>
        </nav>
        <hr />
        <p className="vit-rodape-loja">
          <strong>{loja.name}</strong>
          {loja.address && <span>{loja.address}</span>}
        </p>
        <p className="vit-rodape-legal">
          Sujeito à disponibilidade em estoque. Imagens meramente ilustrativas. © {new Date().getFullYear()} MesaFlow.
        </p>
      </div>
    </footer>
  );
}

/** Cardápio público do restaurante, no celular do cliente: escolhe, monta o pedido e pede para retirar. */
export function Loja() {
  const { codigo = "" } = useParams();
  const navegar = useNavigate();
  const [loja, setLoja] = useState<Storefront | null>(null);
  const [erroLoja, setErroLoja] = useState<string | null>(null);
  const [escolhendo, setEscolhendo] = useState<SellableProduct | null>(null);
  const [linhas, setLinhas] = useState<LinhaCarrinho[]>([]);
  const [carrinhoAberto, setCarrinhoAberto] = useState(false);
  const [ultimo, setUltimo] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [aba, setAba] = useState<string | null>(null);
  const chave = useRef(0);

  useEffect(() => {
    let vivo = true;
    apiLoja.abrir(codigo).then(
      (l) => {
        if (!vivo) return;
        setLoja(l);
        setLinhas(lerCarrinho(codigo, l.menu));
        setUltimo(lerUltimoPedido(codigo));
        document.title = `${l.company.name} | Cardápio`;
      },
      (e: unknown) => vivo && setErroLoja(e instanceof ApiErro ? e.message : "Não foi possível abrir o cardápio."),
    );
    return () => {
      vivo = false;
    };
  }, [codigo]);

  const mudar = (f: (l: LinhaCarrinho[]) => LinhaCarrinho[]) =>
    setLinhas((atual) => {
      const novas = f(atual);
      guardarCarrinho(codigo, novas);
      return novas;
    });

  function porNoCarrinho(nova: NovaLinha) {
    mudar((l) => adicionar(l, nova, `n${++chave.current}`));
    setEscolhendo(null);
  }

  if (erroLoja) {
    return (
      <main className="loja loja-erro">
        <Marca />
        <Aviso>{erroLoja}</Aviso>
      </main>
    );
  }
  if (!loja) {
    return (
      <main className="loja">
        <p className="suave">Abrindo o cardápio...</p>
      </main>
    );
  }

  const total = linhas.reduce((s, l) => s + totalLinha(l), 0);
  const qtd = linhas.reduce((s, l) => s + l.quantidade, 0);
  const cats = loja.menu.categories;
  const procurando = busca.trim() !== "";
  const achados = buscar(loja.menu, busca);
  const maisPedidos = destaques(loja, aba);
  const acoes: AcoesProduto = {
    qtdDe: (id) => linhas.reduce((s, l) => s + (l.produto.id === id ? l.quantidade : 0), 0),
    aoAbrir: setEscolhendo,
    aoSomar: (p) =>
      temEscolhas(p) ? setEscolhendo(p) : porNoCarrinho({ produto: p, quantidade: 1, addonIds: [], removidos: [], obs: "" }),
  };

  return (
    <main className={`vitrine ${linhas.length > 0 ? "vitrine-com-sacola" : ""}`}>
      <header className="vit-topo">
        <div className="vit-largura">
          <span className="vit-selo" aria-hidden="true">
            {iniciais(loja.company.name)}
          </span>
          <div className="vit-nome-loja">
            <h1>{loja.company.name}</h1>
            <p>{loja.deliveryAvailable ? "Retire e pague no balcão" : "Pagamento na retirada"}</p>
          </div>
          {loja.company.whatsapp && (
            <a className="vit-zap" href={linkWhatsapp(loja.company.whatsapp)} target="_blank" rel="noreferrer" aria-label="Falar no WhatsApp">
              <Icone nome="whatsapp" tamanho={24} />
            </a>
          )}
        </div>
      </header>

      {cats.length > 0 && (
        <div className="vit-largura vit-busca" role="search">
          <Icone nome="busca" tamanho={20} />
          <input
            type="search"
            enterKeyHint="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar no cardápio"
            aria-label="Buscar no cardápio"
          />
          {procurando && (
            <button type="button" onClick={() => setBusca("")} aria-label="Limpar busca">
              <Icone nome="fechar" tamanho={18} />
            </button>
          )}
        </div>
      )}

      {!loja.deliveryAvailable && (
        <div className="vit-largura">
          <p className="vit-retirada">
            <Icone nome="loja" tamanho={20} />
            Este restaurante trabalha apenas com retirada no local.
          </p>
        </div>
      )}

      {ultimo && (
        <div className="vit-largura">
          <Link className="vit-ultimo" to={`/loja/${codigo}/pedido/${ultimo}`}>
            <Icone nome="conta" tamanho={20} />
            Acompanhar meu último pedido
            <Icone nome="seta" tamanho={18} />
          </Link>
        </div>
      )}

      {cats.length === 0 ? (
        <p className="suave vit-largura vit-vazio">O cardápio ainda está vazio. Volte mais tarde.</p>
      ) : procurando ? (
        <section className="vit-largura vit-cat" aria-labelledby="t-busca">
          <h2 id="t-busca" role="status">
            {achados.length === 0 ? "Nada encontrado" : `${achados.length} ${achados.length === 1 ? "produto" : "produtos"}`}
          </h2>
          {achados.length === 0 ? (
            <p className="suave">Tente outra palavra, ou limpe a busca para ver tudo.</p>
          ) : (
            <ListaProdutos produtos={achados} {...acoes} />
          )}
        </section>
      ) : (
        <>
          {cats.length > 1 && <Abas cats={cats} aba={aba} aoTrocar={setAba} />}
          <div className="vit-conteudo">
            {maisPedidos.length > 0 && (
              <section className="vit-destaques" aria-labelledby="t-mais">
                <h2 id="t-mais" className="vit-largura">
                  Mais pedidos
                </h2>
                {/* key: trocar de aba recomeça a faixa do início */}
                <ul key={aba}>
                  {maisPedidos.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => setEscolhendo(p)}>
                        {p.imageUrl ? (
                          <img src={p.imageUrl} alt="" />
                        ) : (
                          <span className="vit-sem-foto" aria-hidden="true">
                            {iniciais(p.name)}
                          </span>
                        )}
                        <strong className="vit-nome">{p.name}</strong>
                        <Preco p={p} />
                      </button>
                      <BotaoMais p={p} qtd={acoes.qtdDe(p.id)} aoClicar={() => acoes.aoSomar(p)} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {cats
              .filter((c) => aba === null || c.id === aba)
              .map((c) => (
                <section key={c.id} className="vit-largura vit-cat" aria-labelledby={`t-${c.id}`}>
                  {/* Numa aba sem destaques, o nome já está na própria aba. */}
                  <h2 id={`t-${c.id}`} className={aba === null || maisPedidos.length > 0 ? undefined : "so-leitor"}>
                    {c.name}
                  </h2>
                  <ListaProdutos produtos={c.products} {...acoes} />
                </section>
              ))}
          </div>
        </>
      )}

      <Rodape loja={loja.company} />

      {linhas.length > 0 && (
        <button type="button" className="loja-barra" onClick={() => setCarrinhoAberto(true)}>
          <span>
            <span className="loja-barra-qtd num">{qtd}</span>
            <span className="so-leitor">{qtd === 1 ? "item." : "itens."}</span> Ver sacola
          </span>
          <strong className="num">{formatMoney(total)}</strong>
        </button>
      )}

      {escolhendo && <EscolherItem comFoto produto={escolhendo} aoFechar={() => setEscolhendo(null)} aoAdicionar={porNoCarrinho} />}
      {carrinhoAberto && (
        <Carrinho
          codigo={codigo}
          linhas={linhas}
          aoMudar={mudar}
          aoFechar={() => setCarrinhoAberto(false)}
          aoPedir={(id) => {
            guardarCarrinho(codigo, []);
            guardarUltimoPedido(codigo, id);
            navegar(`/loja/${codigo}/pedido/${id}`);
          }}
        />
      )}
    </main>
  );
}

function Carrinho({
  codigo,
  linhas,
  aoMudar,
  aoFechar,
  aoPedir,
}: {
  codigo: string;
  linhas: LinhaCarrinho[];
  aoMudar: (f: (l: LinhaCarrinho[]) => LinhaCarrinho[]) => void;
  aoFechar: () => void;
  aoPedir: (id: string) => void;
}) {
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [pagamento, setPagamento] = useState<PaymentMethod | null>(null);
  const [troco, setTroco] = useState("");
  const [obs, setObs] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Mesmo id nas novas tentativas do mesmo pedido: rede ruim não vira pedido em dobro.
  const [requisicao, setRequisicao] = useState(() => crypto.randomUUID());

  const { totalCents } = orderTotals(linhas.map(totalLinha));

  const mudar = (f: (l: LinhaCarrinho[]) => LinhaCarrinho[]) => {
    aoMudar(f);
    setRequisicao(crypto.randomUUID());
  };

  async function pedir(e: FormEvent) {
    e.preventDefault();
    const trocoCents = troco.trim() ? parseMoney(troco) : null;
    const dados = storefrontOrderInputSchema.safeParse({
      clientRequestId: requisicao,
      customerName: nome,
      customerPhone: telefone,
      paymentMethod: pagamento ?? undefined,
      receivedCents: pagamento === "dinheiro" ? trocoCents : null,
      notes: obs,
      items: paraPedido(linhas),
    });
    const novos: Record<string, string> = {};
    if (!dados.success) for (const i of dados.error.issues) novos[i.path.join(".")] ??= i.message;
    if (troco.trim() && trocoCents === null) novos.receivedCents = "Valor inválido";
    else if (pagamento === "dinheiro" && trocoCents !== null && trocoCents < totalCents) {
      novos.receivedCents = "Precisa ser igual ou maior que o total";
    }
    setErros(novos);
    if (!dados.success || Object.keys(novos).length) return;

    setEnviando(true);
    setErro(null);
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
      setEnviando(false);
    }
  }

  return (
    <Dialogo aberto largo aoFechar={aoFechar} titulo="Seu pedido">
      {linhas.length === 0 ? (
        <div style={{ display: "grid", gap: 16 }}>
          <p className="suave">O pedido está vazio.</p>
          <Botao variante="claro" onClick={aoFechar}>
            Voltar ao cardápio
          </Botao>
        </div>
      ) : (
        <form onSubmit={pedir} noValidate style={{ display: "grid", gap: 16 }}>
          <ul className="linhas">
            {linhas.map((l) => (
              <li key={l.chave}>
                <div className="linha-topo">
                  <strong>{l.produto.name}</strong>
                  <span className="num">{formatMoney(totalLinha(l))}</span>
                </div>
                {(l.addonIds.length > 0 || l.removidos.length > 0 || l.obs) && (
                  <ul className="linha-extras suave">
                    {adicionaisDa(l).map((a) => (
                      <li key={a.id}>+ {a.name}</li>
                    ))}
                    {l.removidos.map((id) => (
                      <li key={id}>Sem {l.produto.removable.find((r) => r.ingredientId === id)?.name.toLowerCase()}</li>
                    ))}
                    {l.obs && <li>“{l.obs}”</li>}
                  </ul>
                )}
                <div className="linha-base">
                  <Quantidade valor={l.quantidade} nome={l.produto.name} aoMudar={(q) => mudar((ls) => mudarQuantidade(ls, l.chave, q))} />
                </div>
              </li>
            ))}
          </ul>
          <CorteComanda />
          <div className="mov-campos loja-dados">
            <Campo rotulo="Seu nome" value={nome} onChange={(e) => setNome(e.target.value)} erro={erros.customerName} autoComplete="given-name" maxLength={60} />
            <Campo
              rotulo="Telefone com DDD"
              inputMode="tel"
              autoComplete="tel-national"
              value={telefone}
              onChange={(e) => setTelefone(mascaraTelefone(e.target.value))}
              erro={erros.customerPhone}
              placeholder="(11) 98888-7777"
              ajuda="Só para o restaurante falar com você sobre o pedido."
            />
          </div>
          <fieldset className="pagamento">
            <legend>Como vai pagar na retirada</legend>
            <div className="segmentos segmentos-4">
              {PAYMENT_METHODS.map((m) => (
                <button key={m} type="button" aria-pressed={pagamento === m} onClick={() => setPagamento(m)}>
                  {PAYMENT_LABELS[m]}
                </button>
              ))}
            </div>
            {erros.paymentMethod && <span className="campo-erro">{erros.paymentMethod}</span>}
          </fieldset>
          {pagamento === "dinheiro" && (
            <Campo
              rotulo="Troco para quanto? (opcional)"
              inputMode="decimal"
              placeholder="Ex.: 100,00"
              value={troco}
              onChange={(e) => setTroco(e.target.value)}
              erro={erros.receivedCents}
            />
          )}
          <CampoArea
            rotulo="Observação (opcional)"
            value={obs}
            onChange={(e) => setObs(e.target.value)}
            maxLength={300}
            placeholder="Ex.: chego às 19h"
          />
          <p className="suave loja-aviso-dados">
            Seu nome e telefone vão só para o restaurante, para falar com você sobre este pedido.{" "}
            <Link to="/privacidade">Privacidade</Link>
          </p>
          {erro && <Aviso>{erro}</Aviso>}
          <div className="loja-total">
            <span>Total</span>
            <strong className="numeral">{formatMoney(totalCents)}</strong>
          </div>
          <div className="dialogo-acoes">
            <Botao variante="claro" onClick={aoFechar}>
              Continuar escolhendo
            </Botao>
            <Botao type="submit" carregando={enviando} textoCarregando="Enviando...">
              Fazer pedido
            </Botao>
          </div>
        </form>
      )}
    </Dialogo>
  );
}
