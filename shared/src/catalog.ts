import { z } from "zod";
import { MAX_CENTS } from "./money.js";
import { MAX_QUANTITY_MILLI, recipeItemInputSchema, recipeItemSchema } from "./stock.js";

const texto = (max: number, mensagem: string) =>
  z.string().trim().min(1, mensagem).max(max, `Use no máximo ${max} caracteres`);

const precoCents = z
  .number({ error: "Informe o preço" })
  .int("Preço em centavos")
  .min(0, "O preço não pode ser negativo")
  .max(MAX_CENTS, "Preço acima do limite");

/** Adicionais soltos e opções de grupos, somados. */
export const MAX_ADDONS = 40;
export const MAX_CHOICE_GROUPS = 8;
export const MAX_PRODUCT_IMAGES = 4;
/** Tamanho máximo de cada foto enviada (3 MB). */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

// ---------- entrada ----------

export const categoryInputSchema = z.object({
  name: texto(60, "Informe o nome da categoria"),
  active: z.boolean().default(true),
});
export type CategoryInput = z.input<typeof categoryInputSchema>;

const escolhas = (campo: string) =>
  z.number({ error: `Informe o ${campo}` }).int("Use um número inteiro").min(0, "Não pode ser negativo").max(20, "No máximo 20");

/** Grupo de escolha: "Proteína, escolha 1", "Acompanhamentos, escolha 2". min 0 = o cliente pode pular. */
export const choiceGroupInputSchema = z
  .object({
    // Presente = grupo que já existia. Mantém o id, para não perder a sacola de quem está comprando.
    id: z.uuid().optional(),
    name: texto(40, "Informe o nome da escolha"),
    min: escolhas("mínimo"),
    max: escolhas("máximo").min(1, "O máximo precisa ser pelo menos 1"),
    /** O cliente pode pegar a mesma opção mais de uma vez: kit com 2 de frango e 3 de carne. */
    repeat: z.boolean().default(false),
  })
  .refine((g) => g.min <= g.max, { path: ["max"], message: "O máximo não pode ser menor que o mínimo" });

export const addonInputSchema = z
  .object({
    id: z.uuid().optional(),
    name: texto(60, "Informe o nome"),
    priceCents: precoCents,
    active: z.boolean().default(true),
    /** Posição do grupo na lista `groups`. null = adicional solto, que o cliente pede se quiser. */
    group: z.number().int().min(0).nullable().default(null),
    /** Ingrediente que sai do estoque quando esta opção é escolhida, e quanto. */
    ingredientId: z.uuid().nullable().default(null),
    quantityMilli: z.number().int().min(1, "A quantidade precisa ser maior que zero").max(MAX_QUANTITY_MILLI, "Quantidade acima do limite").nullable().default(null),
  })
  .refine((a) => (a.ingredientId === null) === (a.quantityMilli === null), { path: ["quantityMilli"], message: "Informe a quantidade" });

/** Domingo a sábado, na ordem de Date.getDay(). */
export const WEEKDAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

/** Dias em que o produto é vendido, em ordem e sem repetir. Vazio = todos (marcar os sete dá no mesmo). */
const diasDaSemana = z
  .array(z.number().int().min(0).max(6))
  .transform((dias) => [...new Set(dias)].sort((a, b) => a - b))
  .transform((dias) => (dias.length === 7 ? [] : dias));

export const productInputSchema = z.object({
  categoryId: z.uuid("Escolha a categoria"),
  name: texto(80, "Informe o nome do produto"),
  description: z.string().trim().max(300, "Use no máximo 300 caracteres").default(""),
  priceCents: precoCents,
  // Preço promocional: quando preenchido, é o que vale na venda (precisa ser menor que o preço).
  promoPriceCents: precoCents.nullable().default(null),
  active: z.boolean().default(true),
  weekdays: diasDaSemana.default([]),
  // A lista enviada substitui a anterior, na ordem em que veio.
  addons: z.array(addonInputSchema).max(MAX_ADDONS, `No máximo ${MAX_ADDONS} opções e adicionais`).default([]),
  groups: z.array(choiceGroupInputSchema).max(MAX_CHOICE_GROUPS, `No máximo ${MAX_CHOICE_GROUPS} escolhas`).default([]),
  // Ficha técnica. Ausente = mantém a atual; lista (mesmo vazia) = substitui.
  recipe: z
    .array(recipeItemInputSchema)
    .max(50, "No máximo 50 ingredientes")
    .refine((itens) => new Set(itens.map((i) => i.ingredientId)).size === itens.length, "Ingrediente repetido na ficha técnica")
    .optional(),
}).refine((p) => p.promoPriceCents === null || p.promoPriceCents < p.priceCents, {
  path: ["promoPriceCents"],
  message: "O preço promocional precisa ser menor que o preço",
}).superRefine((p, ctx) => {
  p.addons.forEach((a, i) => {
    if (a.group !== null && a.group >= p.groups.length) ctx.addIssue({ code: "custom", path: ["addons", i, "group"], message: "Grupo não encontrado" });
  });
  p.groups.forEach((g, i) => {
    const opcoes = p.addons.filter((a) => a.group === i).length;
    const precisa = g.repeat ? 1 : g.max;
    if (opcoes < precisa) {
      ctx.addIssue({ code: "custom", path: ["groups", i, "options"], message: `Cadastre pelo menos ${precisa} ${precisa === 1 ? "opção" : "opções"} nesta escolha` });
    }
  });
});
export type ProductInput = z.input<typeof productInputSchema>;

export const reorderSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(500),
});
export type ReorderInput = z.infer<typeof reorderSchema>;

// ---------- saída ----------

export const choiceGroupSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  min: z.number().int(),
  max: z.number().int(),
  repeat: z.boolean(),
});
export type ChoiceGroup = z.infer<typeof choiceGroupSchema>;

export const addonSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  priceCents: z.number().int(),
  active: z.boolean(),
  groupId: z.uuid().nullable(),
  ingredientId: z.uuid().nullable(),
  quantityMilli: z.number().int().nullable(),
});
export type Addon = z.infer<typeof addonSchema>;

export const productImageSchema = z.object({
  id: z.uuid(),
  url: z.string(),
});
export type ProductImage = z.infer<typeof productImageSchema>;

export const productSchema = z.object({
  id: z.uuid(),
  categoryId: z.uuid(),
  name: z.string(),
  description: z.string(),
  priceCents: z.number().int(),
  promoPriceCents: z.number().int().nullable(),
  active: z.boolean(),
  weekdays: z.array(z.number().int()),
  addons: z.array(addonSchema),
  groups: z.array(choiceGroupSchema),
  images: z.array(productImageSchema),
  recipe: z.array(recipeItemSchema),
});
export type Product = z.infer<typeof productSchema>;

export const categorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  active: z.boolean(),
  products: z.array(productSchema),
});
export type Category = z.infer<typeof categorySchema>;

export const catalogSchema = z.object({
  categories: z.array(categorySchema),
});
export type Catalog = z.infer<typeof catalogSchema>;

// ---------- regras das escolhas (a tela e a API usam as mesmas) ----------

/** "Escolha 1", "Escolha até 2", "Escolha de 1 a 3". */
export function choiceHint({ min, max }: Pick<ChoiceGroup, "min" | "max">): string {
  if (min === max) return `Escolha ${max}`;
  if (min === 0) return `Escolha até ${max}`;
  return `Escolha de ${min} a ${max}`;
}

/**
 * Primeiro grupo com escolhas de menos ou de mais. undefined = está tudo certo.
 * `chosen` traz o id uma vez para cada unidade escolhida.
 */
export function wrongChoice<G extends ChoiceGroup>(groups: G[], addons: { id: string; groupId: string | null }[], chosen: string[]): G | undefined {
  return groups.find((g) => {
    const opcoes = new Set(addons.filter((a) => a.groupId === g.id).map((a) => a.id));
    const doGrupo = chosen.filter((id) => opcoes.has(id));
    if (!g.repeat && new Set(doGrupo).size !== doGrupo.length) return true;
    return doGrupo.length < g.min || doGrupo.length > g.max;
  });
}

/** Como a escolha aparece na sacola, na cozinha e no papel: "Proteína: carne", "Sabor: 2× frango" ou "+ Bacon". */
export function addonLabel(a: { name: string; group?: string | null; quantity?: number }): string {
  const nome = (a.quantity ?? 1) > 1 ? `${a.quantity}× ${a.name}` : a.name;
  return a.group ? `${a.group}: ${nome}` : `+ ${nome}`;
}
