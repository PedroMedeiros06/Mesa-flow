/** 05422-010 enquanto a pessoa digita. */
export const mascaraCep = (v: string) => v.replace(/\D/g, "").slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2");

export interface EnderecoDoCep {
  street: string;
  district: string;
  city: string;
  state: string;
}

/**
 * Busca o CEP no ViaCEP (serviço público e gratuito). "nao-existe" = CEP errado; "falhou" = serviço fora ou sem
 * internet. Cidade pequena, de um CEP só, volta sem rua e sem bairro.
 */
export async function buscarCep(cep: string): Promise<EnderecoDoCep | "nao-existe" | "falhou"> {
  try {
    const res = await fetch(`https://viacep.com.br/ws/${cep.replace(/\D/g, "")}/json/`);
    if (!res.ok) return "falhou";
    const d = (await res.json()) as { logradouro?: string; bairro?: string; localidade?: string; uf?: string; erro?: boolean | string };
    if (d.erro) return "nao-existe";
    return { street: d.logradouro ?? "", district: d.bairro ?? "", city: d.localidade ?? "", state: d.uf ?? "" };
  } catch {
    return "falhou";
  }
}
