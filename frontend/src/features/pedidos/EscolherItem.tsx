import { useId, useRef, useState } from "react";
import { addonForSize, choiceHint, currentPrice, formatMoney, MAX_ITEM_QUANTITY, wrongChoice, type ChoiceGroup, type SellableProduct } from "@mesaflow/shared";
import { Botao, Campo, Dialogo, Marcador } from "@/ui/componentes";
import { precoUnitario, type NovaLinha } from "./carrinho";
import { Quantidade } from "./Quantidade";

type Opcao = SellableProduct["addons"][number];
const TAMANHO = "tamanho";

/** Escolhas do produto (proteína, sabor), adicionais, "sem cebola", observação e quantidade antes de pôr o item no pedido. */
export function EscolherItem({
  produto,
  comFoto,
  aoFechar,
  aoAdicionar,
}: {
  /** Mostra a foto grande (cardápio do cliente). No balcão ela só atrasaria. */
  comFoto?: boolean;
  produto: SellableProduct;
  aoFechar: () => void;
  aoAdicionar: (linha: NovaLinha) => void;
}) {
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [removidos, setRemovidos] = useState<string[]>([]);
  const [obs, setObs] = useState("");
  const [quantidade, setQuantidade] = useState(1);

  const alternar = (lista: string[], id: string) => (lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]);
  const id = useId();
  const corpo = useRef<HTMLDivElement>(null);
  const [faltando, setFaltando] = useState<string | null>(null);
  const comTamanhos = produto.sizes.length > 0;
  const [tamanhoId, setTamanhoId] = useState<string | null>(null);
  const noTamanho = (a: Opcao) => addonForSize(a, tamanhoId);
  /** Antes de escolher o tamanho, não mostra um preço que ainda pode mudar. */
  const rotuloDe = (a: Opcao) => {
    const precos = new Set(Object.values(a.bySize ?? {}).map((v) => v.priceCents));
    if (comTamanhos && !tamanhoId && precos.size > 1) return a.name;
    const { priceCents } = comTamanhos && !tamanhoId ? { priceCents: [...precos][0] ?? a.priceCents } : noTamanho(a);
    return priceCents > 0 ? `${a.name} (+ ${formatMoney(priceCents)})` : a.name;
  };
  const opcoesDe = (grupo: string | null) => produto.addons.filter((a) => a.groupId === grupo);
  const soltos = opcoesDe(null);

  function escolher(g: ChoiceGroup, opcao: string) {
    const doGrupo = opcoesDe(g.id).map((a) => a.id);
    setAddonIds((l) => (g.max === 1 && !l.includes(opcao) ? [...l.filter((x) => !doGrupo.includes(x)), opcao] : alternar(l, opcao)));
    setFaltando(null);
  }

  function escolherTamanho(id: string) {
    setTamanhoId(id);
    // O que acabou no tamanho novo sai da escolha.
    setAddonIds((l) => l.filter((x) => !produto.addons.some((a) => a.id === x && addonForSize(a, id).soldOut)));
    setFaltando(null);
  }

  /** Grupo que aceita repetir: o id entra na lista uma vez por unidade. */
  function repetir(opcao: string, vezes: number) {
    setAddonIds((l) => [...l.filter((x) => x !== opcao), ...Array<string>(vezes).fill(opcao)]);
    setFaltando(null);
  }

  function confirmar() {
    const errado = wrongChoice(produto.groups, produto.addons, addonIds);
    const falta = comTamanhos && !tamanhoId ? TAMANHO : errado?.id;
    if (!falta) return aoAdicionar({ produto, quantidade, tamanhoId, addonIds, removidos, obs });
    setFaltando(falta);
    const grupo = corpo.current?.querySelector<HTMLElement>(`[data-grupo="${falta}"]`);
    grupo?.scrollIntoView({ block: "center", behavior: "smooth" });
    grupo?.querySelector<HTMLElement>("input:not(:disabled), button:not(:disabled)")?.focus({ preventScroll: true });
  }

  const total = precoUnitario({ produto, addonIds, tamanhoId }) * quantidade;

  return (
    <Dialogo
      aberto
      aoFechar={aoFechar}
      titulo={produto.name}
      acoes={
        <>
          <Botao variante="claro" onClick={aoFechar}>
            Voltar
          </Botao>
          <Botao icone="mais" onClick={confirmar}>
            {comTamanhos && !tamanhoId ? "Escolher o tamanho" : `Adicionar ${formatMoney(total)}`}
          </Botao>
        </>
      }
    >
      <div ref={corpo} style={{ display: "grid", gap: 18 }}>
        {comFoto && produto.imageUrl && <img className="escolha-foto" src={produto.imageUrl} alt="" />}
        {produto.description && <p className="suave">{produto.description}</p>}
        {comTamanhos && (
          <fieldset className="escolhas" data-grupo={TAMANHO} aria-describedby={`${id}-tamanho`}>
            <legend>Tamanho</legend>
            <p id={`${id}-tamanho`} className={faltando === TAMANHO ? "campo-erro" : "campo-ajuda"} role={faltando === TAMANHO ? "alert" : undefined}>
              Escolha 1
            </p>
            {produto.sizes.map((t) => (
              <Marcador
                key={t.id}
                unico
                name={`${id}-tamanho`}
                rotulo={t.soldOut ? `${t.name}, esgotado` : `${t.name}, ${formatMoney(currentPrice(t))}`}
                disabled={t.soldOut}
                checked={tamanhoId === t.id}
                onChange={() => escolherTamanho(t.id)}
              />
            ))}
          </fieldset>
        )}
        {produto.groups.map((g) => {
          const opcoes = opcoesDe(g.id);
          const marcadas = addonIds.filter((x) => opcoes.some((a) => a.id === x)).length;
          return (
            <fieldset key={g.id} className="escolhas" data-grupo={g.id} aria-describedby={`${id}-${g.id}`}>
              <legend>{g.name}</legend>
              <p id={`${id}-${g.id}`} className={faltando === g.id ? "campo-erro" : "campo-ajuda"} role={faltando === g.id ? "alert" : undefined}>
                {choiceHint(g)}
                {g.repeat && ", pode repetir"}
                {g.max > 1 && marcadas > 0 && ` (${marcadas} de ${g.max})`}
              </p>
              {opcoes.map((a) => {
                const marcada = addonIds.includes(a.id);
                if (g.repeat) {
                  const vezes = addonIds.filter((x) => x === a.id).length;
                  return (
                    <div key={a.id} className="escolha-qtd">
                      <span className={noTamanho(a).soldOut ? "suave" : undefined}>{noTamanho(a).soldOut ? `${a.name}, esgotado` : rotuloDe(a)}</span>
                      {!noTamanho(a).soldOut && <Quantidade valor={vezes} aoMudar={(q) => repetir(a.id, q)} nome={a.name} maximo={vezes + g.max - marcadas} />}
                    </div>
                  );
                }
                return (
                  <Marcador
                    key={a.id}
                    // Escolha única obrigatória é bolinha; se dá para pular, precisa poder desmarcar.
                    unico={g.min === 1 && g.max === 1}
                    name={`${id}-${g.id}`}
                    rotulo={noTamanho(a).soldOut ? `${a.name}, esgotado` : rotuloDe(a)}
                    disabled={noTamanho(a).soldOut || (!marcada && g.max > 1 && marcadas >= g.max)}
                    checked={marcada}
                    onChange={() => escolher(g, a.id)}
                  />
                );
              })}
            </fieldset>
          );
        })}
        {soltos.length > 0 && (
          <fieldset className="escolhas">
            <legend>Adicionais</legend>
            {soltos.map((a) => (
              <Marcador
                key={a.id}
                rotulo={noTamanho(a).soldOut ? `${a.name}, esgotado` : rotuloDe(a)}
                disabled={noTamanho(a).soldOut}
                checked={addonIds.includes(a.id)}
                onChange={() => setAddonIds((l) => alternar(l, a.id))}
              />
            ))}
          </fieldset>
        )}
        {produto.removable.length > 0 && (
          <fieldset className="escolhas">
            <legend>Tirar do prato</legend>
            {produto.removable.map((r) => (
              <Marcador
                key={r.ingredientId}
                rotulo={`Sem ${r.name.toLowerCase()}`}
                checked={removidos.includes(r.ingredientId)}
                onChange={() => setRemovidos((l) => alternar(l, r.ingredientId))}
              />
            ))}
          </fieldset>
        )}
        <Campo
          rotulo="Observação para a cozinha (opcional)"
          value={obs}
          onChange={(e) => setObs(e.target.value)}
          maxLength={140}
          placeholder="Ex.: bem passada, molho à parte"
        />
        <div className="escolha-qtd">
          <strong>Quantidade</strong>
          <Quantidade valor={quantidade} aoMudar={(q) => setQuantidade(Math.max(1, Math.min(q, MAX_ITEM_QUANTITY)))} nome={produto.name} minimo={1} />
        </div>
      </div>
    </Dialogo>
  );
}
