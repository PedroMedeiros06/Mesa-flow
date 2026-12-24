import { z } from "zod";
import { UFS } from "./admin.js";

// Entrega: o restaurante define a taxa de cada bairro que atende. Sem nenhuma taxa cadastrada,
// ou com a entrega desligada, ele trabalha só com retirada no local.

/** Maior taxa aceita: R$ 200. Acima disso é quase certo erro de digitação. */
export const MAX_DELIVERY_FEE_CENTS = 20_000;
/** Bairros por restaurante. */
export const MAX_DELIVERY_AREAS = 500;
/** Bairros de uma vez no cadastro. */
export const MAX_AREAS_POR_ENVIO = 100;

/** Compara nomes de cidade e bairro sem ligar para acento, maiúscula, ponto ou espaço sobrando. */
export function placeKey(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Separa o texto colado pelo dono: um bairro por linha, ou por vírgula ou ponto e vírgula. Repetido conta uma vez. */
export function splitDistricts(texto: string): string[] {
  const vistos = new Map<string, string>();
  for (const parte of texto.split(/[\n,;]+/)) {
    const nome = parte.trim().replace(/\s+/g, " ");
    const chave = placeKey(nome);
    if (chave && !vistos.has(chave)) vistos.set(chave, nome);
  }
  return [...vistos.values()];
}

const bairro = z
  .string({ error: "Informe o bairro" })
  .trim()
  .min(2, "Cada bairro precisa de pelo menos 2 letras")
  // Quase sempre é uma lista colada sem separador.
  .max(80, "Nome de bairro longo demais. Ponha um por linha, ou separe por vírgula")
  .refine((v) => placeKey(v) !== "", "Informe o bairro");

const taxa = z
  .number({ error: "Informe a taxa, ou 0 para entrega grátis" })
  .int()
  .min(0, "A taxa não pode ser negativa")
  .max(MAX_DELIVERY_FEE_CENTS, "A taxa vai até R$ 200,00");

/** Bairro que já tem taxa: parar e avisar (nada é gravado), trocar a taxa dele, ou deixar como está. */
export const ON_EXISTING_AREA = ["avisar", "trocar", "manter"] as const;
export type OnExistingArea = (typeof ON_EXISTING_AREA)[number];

export const deliveryAreasInputSchema = z.object({
  state: z.enum(UFS, { error: "Escolha o estado" }),
  city: z
    .string({ error: "Informe a cidade" })
    .trim()
    .min(2, "Informe a cidade")
    .max(80, "Use no máximo 80 caracteres")
    .refine((v) => placeKey(v) !== "", "Informe a cidade"),
  districts: z
    .array(bairro)
    .min(1, "Informe pelo menos um bairro")
    .max(MAX_AREAS_POR_ENVIO, `No máximo ${MAX_AREAS_POR_ENVIO} bairros por vez`),
  feeCents: taxa,
  onExisting: z.enum(ON_EXISTING_AREA).default("avisar"),
});
export type DeliveryAreasInput = z.input<typeof deliveryAreasInputSchema>;

export const deliveryAreaEditSchema = z.object({ district: bairro, feeCents: taxa });
export type DeliveryAreaEdit = z.input<typeof deliveryAreaEditSchema>;

export const deliverySettingsInputSchema = z.object({ enabled: z.boolean() });

export const deliveryAreaSchema = z.object({
  id: z.uuid(),
  state: z.string(),
  city: z.string(),
  district: z.string(),
  feeCents: z.number().int(),
});
export type DeliveryArea = z.infer<typeof deliveryAreaSchema>;

export const deliverySettingsSchema = z.object({
  /** O dono quer trabalhar com entrega. Só vale de fato com pelo menos um bairro. */
  enabled: z.boolean(),
  areas: z.array(deliveryAreaSchema),
  /** Cidade do endereço do restaurante, para já vir preenchida. */
  home: z.object({ state: z.string().nullable(), city: z.string().nullable() }),
});
export type DeliverySettings = z.infer<typeof deliverySettingsSchema>;
