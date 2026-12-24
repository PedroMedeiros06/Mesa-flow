import { deliverySettingsSchema, type DeliveryAreaEdit, type DeliveryAreasInput, type DeliverySettings } from "@mesaflow/shared";
import { sessao } from "@/lib/sessao";

/** Toda chamada devolve a situação inteira já atualizada: a tela só troca o que mostra. */
async function pedir(caminho: string, method = "GET", corpo?: unknown): Promise<DeliverySettings> {
  const res = await sessao.requisicao("membro", `/delivery${caminho}`, {
    method,
    ...(corpo !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }),
  });
  return deliverySettingsSchema.parse(await res.json());
}

export const apiEntrega = {
  ler: () => pedir(""),
  ligar: (enabled: boolean) => pedir("", "PUT", { enabled }),
  cadastrar: (dados: DeliveryAreasInput) => pedir("/areas", "POST", dados),
  editar: (id: string, dados: DeliveryAreaEdit) => pedir(`/areas/${id}`, "PUT", dados),
  apagar: (id: string) => pedir(`/areas/${id}`, "DELETE"),
};
