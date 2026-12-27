import {
  moneyToInput,
  parseMoney,
  parseRecipeQuantity,
  placeKey,
  recipeQuantityToInput,
  type IngredientOption,
  type Product,
  type ProductInput,
} from "@mesaflow/shared";

// O formulário do produto guarda texto, como a pessoa digitou. Aqui ele nasce do produto e volta a ser dado.
// Valores por tamanho ficam pela chave do tamanho na tela, para sobreviver a tirar ou incluir um no meio.

let chaves = 0;
export const novaChave = () => `a${++chaves}`;

export interface TamanhoForm {
  chave: string;
  id?: string;
  nome: string;
  preco: string;
  promo: string;
}

/** Adicional solto (grupo null) ou opção de um grupo de escolha. */
export interface AdicionalForm {
  chave: string;
  /** Id no banco, quando já existia: salvar mantém a opção na sacola de quem está comprando. */
  id?: string;
  /** Chave do grupo na tela. */
  grupo: string | null;
  nome: string;
  preco: string;
  ativo: boolean;
  ingredienteId: string | null;
  /** A pessoa escolheu o ingrediente à parte ("Borda recheada" gasta Catupiry): mudar o nome não troca. */
  manual: boolean;
  quantidade: string;
  /** Preço e quantidade mudam conforme o tamanho. */
  varia: boolean;
  porTamanho: Record<string, { preco: string; quantidade: string }>;
}

export interface GrupoForm {
  chave: string;
  id?: string;
  nome: string;
  min: string;
  max: string;
  repetir: boolean;
}

export interface ItemFicha {
  chave: string;
  ingredienteId: string;
  quantidade: string;
  removivel: boolean;
  porTamanho: Record<string, string>;
}

type Ingredientes = IngredientOption[];
const dinheiro = (cents: number | null | undefined) => (cents ? moneyToInput(cents) : "");

/** Ingrediente do estoque com o mesmo nome, sem ligar para acento nem maiúscula. */
export const ingredienteDoNome = (nome: string, lista: Ingredientes | null) =>
  nome.trim() ? lista?.find((i) => placeKey(i.name) === placeKey(nome)) : undefined;

/** Digitou "Bacon" e existe Bacon no estoque: já fica ligado, sem perguntar o produto de novo. */
export function mudarNome(a: AdicionalForm, nome: string, lista: Ingredientes | null): Partial<AdicionalForm> {
  return a.manual ? { nome } : { nome, ingredienteId: ingredienteDoNome(nome, lista)?.id ?? null };
}

export const novoAdicional = (grupo: string | null): AdicionalForm => ({
  chave: novaChave(), grupo, nome: "", preco: "", ativo: true, ingredienteId: null, manual: false, quantidade: "", varia: false, porTamanho: {},
});

export const tamanhosDe = (p: Product | null): TamanhoForm[] =>
  (p?.sizes ?? []).map((t) => ({ chave: t.id, id: t.id, nome: t.name, preco: moneyToInput(t.priceCents), promo: dinheiro(t.promoPriceCents) }));

export const gruposDe = (p: Product | null): GrupoForm[] =>
  (p?.groups ?? []).map((g) => ({ chave: g.id, id: g.id, nome: g.name, min: String(g.min), max: String(g.max), repetir: g.repeat }));

/** Precisa da lista de ingredientes para mostrar a quantidade na unidade da receita (g, ml). */
export function adicionaisDe(p: Product | null, lista: Ingredientes): AdicionalForm[] {
  return (p?.addons ?? []).map((a) => {
    const ing = lista.find((i) => i.id === a.ingredientId);
    const texto = (q: number | null) => (q && ing ? recipeQuantityToInput(q, ing.unit) : "");
    return {
      chave: novaChave(),
      id: a.id,
      grupo: a.groupId,
      nome: a.name,
      preco: dinheiro(a.priceCents),
      ativo: a.active,
      ingredienteId: a.ingredientId,
      manual: a.ingredientId !== null && ingredienteDoNome(a.name, lista)?.id !== a.ingredientId,
      quantidade: texto(a.quantityMilli),
      varia: a.sizeValues !== null,
      porTamanho: Object.fromEntries(
        (p?.sizes ?? []).map((t, i) => [t.id, { preco: dinheiro(a.sizeValues?.[i]?.priceCents), quantidade: texto(a.sizeValues?.[i]?.quantityMilli ?? null) }]),
      ),
    };
  });
}

export function fichaDe(p: Product | null): ItemFicha[] {
  return (p?.recipe ?? []).map((r) => ({
    chave: novaChave(),
    ingredienteId: r.ingredientId,
    quantidade: recipeQuantityToInput(r.quantityMilli, r.unit),
    removivel: r.removable,
    porTamanho: Object.fromEntries((p?.sizes ?? []).map((t, i) => [t.id, recipeQuantityToInput(r.sizeQuantities?.[i] ?? r.quantityMilli, r.unit)])),
  }));
}

export interface Formulario {
  preco: string;
  promo: string;
  tamanhos: TamanhoForm[];
  adicionais: AdicionalForm[];
  grupos: GrupoForm[];
  ficha: ItemFicha[];
  /** null = não carregou: a ficha não é enviada, e o servidor mantém a atual. */
  ingredientes: Ingredientes | null;
}

const inteiro = (texto: string) => (/^\d{1,2}$/.test(texto.trim()) ? Number(texto) : NaN);

type Partes = Pick<ProductInput, "priceCents" | "promoPriceCents" | "sizes" | "addons" | "groups" | "recipe">;

/** Preços, tamanhos, escolhas e ficha prontos para a API, com os erros de digitação pelo caminho do campo. */
export function montarPartes(f: Formulario): { partes: Partes; erros: Record<string, string> } {
  const erros: Record<string, string> = {};
  const preco = (texto: string, caminho: string, obrigatorio: boolean) => {
    if (!texto.trim() && !obrigatorio) return null;
    const v = parseMoney(texto);
    if (v === null) erros[caminho] = texto.trim() ? "Preço inválido. Use, por exemplo, 12,50" : "Informe o preço";
    return v;
  };
  const quanto = (texto: string, ingredienteId: string | null, caminho: string) => {
    const ing = f.ingredientes?.find((i) => i.id === ingredienteId);
    if (!ing) return null;
    const v = parseRecipeQuantity(texto, ing.unit);
    if (v === null) erros[caminho] = texto.trim() ? "Quantidade inválida" : "Informe quanto, ou 0";
    return v;
  };

  const sizes = f.tamanhos.map((t, i) => ({
    id: t.id,
    name: t.nome,
    priceCents: preco(t.preco, `sizes.${i}.priceCents`, true) ?? 0,
    promoPriceCents: preco(t.promo, `sizes.${i}.promoPriceCents`, false),
  }));
  const comTamanhos = sizes.length > 0;

  const addons = f.adicionais.map((a, i) => {
    const grupo = f.grupos.findIndex((g) => g.chave === a.grupo);
    const valores = (p: string, q: string, caminho: string) => ({
      priceCents: preco(p, `${caminho}.priceCents`, false) ?? 0,
      // 0 = não desconta nada.
      quantityMilli: quanto(q, a.ingredienteId, `${caminho}.quantityMilli`) || null,
    });
    const sizeValues =
      comTamanhos && a.varia
        ? f.tamanhos.map((t, n) => valores(a.porTamanho[t.chave]?.preco ?? "", a.porTamanho[t.chave]?.quantidade ?? "", `addons.${i}.sizeValues.${n}`))
        : null;
    // O valor de cima é o que vale sem tamanho; variando, fica com o do primeiro que gasta.
    const base = sizeValues
      ? { priceCents: sizeValues[0]!.priceCents, quantityMilli: sizeValues.find((v) => v.quantityMilli)?.quantityMilli ?? null }
      : valores(a.preco, a.quantidade, `addons.${i}`);
    return {
      id: a.id,
      name: a.nome,
      active: a.ativo,
      group: grupo < 0 ? null : grupo,
      ...base,
      ingredientId: base.quantityMilli ? a.ingredienteId : null,
      sizeValues,
    };
  });

  const recipe = f.ingredientes
    ? f.ficha.map((r, i) => {
        if (!comTamanhos) {
          const q = quanto(r.quantidade, r.ingredienteId, `recipe.${i}.quantityMilli`) ?? 0;
          if (!q) erros[`recipe.${i}.quantityMilli`] ??= "Informe a quantidade";
          return { ingredientId: r.ingredienteId, quantityMilli: q, removable: r.removivel, sizeQuantities: null };
        }
        const sizeQuantities = f.tamanhos.map((t, n) => quanto(r.porTamanho[t.chave] ?? "", r.ingredienteId, `recipe.${i}.sizeQuantities.${n}`) ?? 0);
        return { ingredientId: r.ingredienteId, quantityMilli: sizeQuantities.find((q) => q > 0) ?? 1, removable: r.removivel, sizeQuantities };
      })
    : undefined;

  const barato = comTamanhos ? { priceCents: sizes[0]!.priceCents, promoPriceCents: null } : { priceCents: preco(f.preco, "priceCents", true) ?? 0, promoPriceCents: preco(f.promo, "promoPriceCents", false) };
  return {
    partes: {
      ...barato,
      sizes,
      addons,
      groups: f.grupos.map((g) => ({ id: g.id, name: g.nome, min: inteiro(g.min), max: inteiro(g.max), repeat: g.repetir })),
      recipe,
    },
    erros,
  };
}
