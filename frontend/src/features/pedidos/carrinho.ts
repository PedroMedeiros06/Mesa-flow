import { addonForSize, addonLabel, itemName, MAX_ITEM_QUANTITY, unitPrice, type OrderItemInput, type SellableProduct } from "@mesaflow/shared";

/** Uma linha do pedido que está sendo montado no balcão. */
export interface LinhaCarrinho {
  chave: string;
  produto: SellableProduct;
  quantidade: number;
  /** null = produto de tamanho único. */
  tamanhoId: string | null;
  addonIds: string[];
  removidos: string[];
  obs: string;
}

export type NovaLinha = Omit<LinhaCarrinho, "chave">;

/** Duas linhas com o mesmo produto e as mesmas escolhas viram uma só, somando a quantidade. */
function assinatura(l: NovaLinha) {
  return JSON.stringify([l.produto.id, l.tamanhoId, [...l.addonIds].sort(), [...l.removidos].sort(), l.obs.trim()]);
}

export function adicionar(lista: LinhaCarrinho[], nova: NovaLinha, chave: string): LinhaCarrinho[] {
  const igual = lista.find((l) => assinatura(l) === assinatura(nova));
  if (!igual) return [...lista, { ...nova, obs: nova.obs.trim(), chave }];
  return lista.map((l) =>
    l === igual ? { ...l, quantidade: Math.min(l.quantidade + nova.quantidade, MAX_ITEM_QUANTITY) } : l,
  );
}

/** Muda a quantidade; zero tira a linha. */
export function mudarQuantidade(lista: LinhaCarrinho[], chave: string, quantidade: number): LinhaCarrinho[] {
  if (quantidade <= 0) return lista.filter((l) => l.chave !== chave);
  return lista.map((l) => (l.chave === chave ? { ...l, quantidade: Math.min(quantidade, MAX_ITEM_QUANTITY) } : l));
}

/** Uma entrada por unidade: opção repetida aparece (e é cobrada) mais de uma vez. */
function adicionaisDa(l: Pick<LinhaCarrinho, "produto" | "addonIds">) {
  return l.addonIds.flatMap((id) => l.produto.addons.find((a) => a.id === id) ?? []);
}

/** "Proteína: carne", "+ Bacon": as escolhas de uma linha, na ordem do cardápio. */
export function escolhasDa({ produto, addonIds }: Pick<LinhaCarrinho, "produto" | "addonIds">) {
  const grupo = (id: string | null) => produto.groups.find((g) => g.id === id)?.name;
  return produto.addons
    .filter((a) => addonIds.includes(a.id))
    .map((a) => addonLabel({ name: a.name, group: grupo(a.groupId), quantity: addonIds.filter((id) => id === a.id).length }));
}

const tamanhoDa = (l: Pick<LinhaCarrinho, "produto" | "tamanhoId">) => l.produto.sizes.find((t) => t.id === l.tamanhoId);

export const nomeDaLinha = (l: Pick<LinhaCarrinho, "produto" | "tamanhoId">) => itemName(l.produto.name, tamanhoDa(l)?.name);

export function precoUnitario(l: Pick<LinhaCarrinho, "produto" | "addonIds" | "tamanhoId">) {
  return unitPrice(tamanhoDa(l) ?? l.produto, adicionaisDa(l).map((a) => addonForSize(a, l.tamanhoId)));
}

export function totalLinha(l: LinhaCarrinho) {
  return precoUnitario(l) * l.quantidade;
}

export function paraPedido(lista: LinhaCarrinho[]): OrderItemInput[] {
  return lista.map((l) => ({
    productId: l.produto.id,
    quantity: l.quantidade,
    sizeId: l.tamanhoId,
    addonIds: l.addonIds,
    removedIngredientIds: l.removidos,
    notes: l.obs,
  }));
}

/** Produto sem escolhas vai direto para o pedido; com adicionais ou ingredientes opcionais abre o diálogo. */
export function temEscolhas(p: SellableProduct) {
  return p.sizes.length > 0 || p.addons.length > 0 || p.removable.length > 0;
}
