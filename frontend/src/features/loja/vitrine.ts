import type { SellableMenu, SellableProduct, Storefront } from "@mesaflow/shared";

/** Quantos "Mais pedidos" aparecem, no máximo. */
const MAXIMO_DESTAQUES = 6;
/** Com poucos produtos no cardápio, "Mais pedidos" só repetiria a lista logo abaixo. */
const MINIMO_PRODUTOS = 6;

const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

const LIGACOES = new Set(["a", "o", "as", "os", "e", "d", "da", "de", "do", "das", "dos"]);

/** Duas letras para o selo do topo, enquanto o restaurante não tem logo: "Cantina da Nona" vira "CN". */
export function iniciais(nome: string): string {
  const palavras = nome.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const fortes = palavras.filter((p) => !LIGACOES.has(semAcento(p)));
  const [a = "", b] = fortes.length ? fortes : palavras;
  return (b ? a.charAt(0) + b.charAt(0) : a.slice(0, 2)).toUpperCase();
}

/** Procura no nome, na descrição e na categoria, sem ligar para acento. Todas as palavras precisam aparecer. */
export function buscar(menu: SellableMenu, texto: string): SellableProduct[] {
  const termos = semAcento(texto).split(/\s+/).filter(Boolean);
  if (!termos.length) return [];
  return menu.categories.flatMap((c) =>
    c.products.filter((p) => {
      const alvo = semAcento(`${p.name} ${p.description} ${c.name}`);
      return termos.every((t) => alvo.includes(t));
    }),
  );
}

/**
 * Mais pedidos que dá para comprar agora, na ordem das vendas: do cardápio todo ou de uma categoria.
 * Nunca passa da metade dos produtos, para destacar alguns em vez de repetir a lista.
 */
export function destaques({ menu, featured }: Pick<Storefront, "menu" | "featured">, categoria: string | null = null): SellableProduct[] {
  const produtos = menu.categories.filter((c) => categoria === null || c.id === categoria).flatMap((c) => c.products);
  if (categoria === null && produtos.length < MINIMO_PRODUTOS) return [];
  const lista = featured.flatMap((id) => produtos.find((p) => p.id === id && !p.soldOut) ?? []);
  // Um só não é ranking.
  return lista.length < 2 ? [] : lista.slice(0, Math.min(MAXIMO_DESTAQUES, Math.ceil(produtos.length / 2)));
}
