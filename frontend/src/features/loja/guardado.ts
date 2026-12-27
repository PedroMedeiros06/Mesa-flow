import { addonForSize, itemName, wrongChoice, type SellableMenu, type SellableProduct } from "@mesaflow/shared";
import type { LinhaCarrinho } from "../pedidos/carrinho";

// O carrinho e o último pedido ficam no próprio aparelho do cliente, por restaurante.
// Se o navegador não deixar guardar (aba anônima, bloqueio), a vitrine funciona igual, só não lembra.

type LinhaGuardada = { produtoId: string; quantidade: number; tamanhoId?: string | null; addonIds: string[]; removidos: string[]; obs: string };

const chaveCarrinho = (codigo: string) => `mesaflow:carrinho:${codigo}`;
const chavePedido = (codigo: string) => `mesaflow:ultimo-pedido:${codigo}`;

function ler(chave: string): unknown {
  try {
    const t = localStorage.getItem(chave);
    return t ? JSON.parse(t) : null;
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: unknown) {
  try {
    if (valor === null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // sem armazenamento: segue sem lembrar
  }
}

const paraGuardar = (l: LinhaCarrinho): LinhaGuardada => ({
  produtoId: l.produto.id,
  quantidade: l.quantidade,
  tamanhoId: l.tamanhoId,
  addonIds: l.addonIds,
  removidos: l.removidos,
  obs: l.obs,
});

export function guardarCarrinho(codigo: string, linhas: LinhaCarrinho[]) {
  const dados = linhas.map(paraGuardar);
  gravar(chaveCarrinho(codigo), dados.length ? dados : null);
}

/** Carrinho guardado neste aparelho, já com o cardápio de agora. */
export function lerCarrinho(codigo: string, menu: SellableMenu): LinhaCarrinho[] {
  const dados = ler(chaveCarrinho(codigo));
  return Array.isArray(dados) ? remontar(dados as LinhaGuardada[], menu) : [];
}

/** "Carne", "Carne e Farofa", "Carne, Farofa e Ovo" */
const juntar = (nomes: string[]) => (nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : (nomes[0] ?? ""));
const acabou = (nomes: string[]) => `${juntar(nomes)} ${nomes.length === 1 ? "acabou" : "acabaram"}`;

/**
 * O carrinho da tela com o cardápio de agora: preços novos, e some o que saiu de venda ou esgotou.
 * Os avisos dizem o que saiu. Nada some calado: o cliente pediria de novo sem perceber que falta algo.
 */
export function atualizarCarrinho(linhas: LinhaCarrinho[], menu: SellableMenu): { novas: LinhaCarrinho[]; avisos: string[] } {
  const novas = remontar(linhas.map(paraGuardar), menu);
  const produtos = menu.categories.flatMap((c) => c.products);
  const esgotados = new Set<string>();
  const avisos = new Set<string>();
  for (const [i, { produto, addonIds, tamanhoId }] of linhas.entries()) {
    const nome = itemName(produto.name, produto.sizes.find((t) => t.id === tamanhoId)?.name);
    // remontar dá a cada linha a chave da posição de origem.
    const nova = novas.find((l) => l.chave === `g${i}`);
    const agora = produtos.find((p) => p.id === produto.id);
    const perdidas = produto.addons.filter((a) => addonIds.includes(a.id) && !agora?.addons.some((x) => x.id === a.id && !addonForSize(x, tamanhoId).soldOut)).map((a) => a.name);
    if (!agora || agora.soldOut) esgotados.add(nome);
    else if (!nova && !tamanhoCerto(agora, tamanhoId)) avisos.add(`${nome} acabou e saiu da sacola. Escolha outro tamanho.`);
    else if (nova && perdidas.length) avisos.add(`${acabou(perdidas)} e ${perdidas.length === 1 ? "saiu" : "saíram"} de ${nome}.`);
    else if (!nova) avisos.add(perdidas.length ? `${acabou(perdidas)}, e ${nome} saiu da sacola. Adicione de novo com outra opção.` : `${nome} mudou e saiu da sacola. Adicione de novo.`);
  }
  if (esgotados.size) avisos.add(`${acabou([...esgotados])} e ${esgotados.size === 1 ? "saiu" : "saíram"} da sacola.`);
  return { novas, avisos: [...avisos] };
}

/** O tamanho guardado ainda existe e dá para vender (ou o produto continua sem tamanhos). */
const tamanhoCerto = (p: SellableProduct, id: string | null) => (p.sizes.length ? p.sizes.some((t) => t.id === id && !t.soldOut) : id === null);

function remontar(dados: LinhaGuardada[], menu: SellableMenu): LinhaCarrinho[] {
  const produtos = menu.categories.flatMap((c) => c.products);
  const linhas: LinhaCarrinho[] = [];
  for (const [i, d] of dados.entries()) {
    const produto = produtos.find((p) => p.id === d?.produtoId);
    if (!produto || produto.soldOut || !Number.isInteger(d.quantidade) || d.quantidade < 1) continue;
    const tamanhoId = d.tamanhoId ?? null;
    if (!tamanhoCerto(produto, tamanhoId)) continue;
    const addonIds = (d.addonIds ?? []).filter((id) => produto.addons.some((a) => a.id === id && !addonForSize(a, tamanhoId).soldOut));
    // Acabou a opção de uma escolha obrigatória: a linha sai, e quem está comprando escolhe de novo.
    if (wrongChoice(produto.groups, produto.addons, addonIds)) continue;
    linhas.push({
      chave: `g${i}`,
      produto,
      quantidade: d.quantidade,
      tamanhoId,
      addonIds,
      removidos: (d.removidos ?? []).filter((id) => produto.removable.some((r) => r.ingredientId === id)),
      obs: typeof d.obs === "string" ? d.obs : "",
    });
  }
  return linhas;
}

export function guardarUltimoPedido(codigo: string, id: string | null) {
  gravar(chavePedido(codigo), id);
}

export function lerUltimoPedido(codigo: string): string | null {
  const id = ler(chavePedido(codigo));
  return typeof id === "string" ? id : null;
}
