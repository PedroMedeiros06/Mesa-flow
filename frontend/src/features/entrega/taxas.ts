import { formatMoney, placeKey, type DeliveryArea, type DeliverySettings } from "@mesaflow/shared";

/** "Grátis" ou "R$ 8,00". */
export const textoTaxa = (cents: number) => (cents === 0 ? "Grátis" : formatMoney(cents));

/** "1 bairro", "12 bairros". */
export const contar = (n: number) => `${n} ${n === 1 ? "bairro" : "bairros"}`;

export interface GrupoCidade {
  chave: string;
  city: string;
  state: string;
  areas: DeliveryArea[];
}

/** Junta por cidade, na ordem em que o servidor mandou (cidade e depois bairro). */
export function porCidade(areas: DeliveryArea[]): GrupoCidade[] {
  const grupos = new Map<string, GrupoCidade>();
  for (const a of areas) {
    const chave = `${a.state} ${placeKey(a.city)}`;
    const grupo = grupos.get(chave);
    if (grupo) grupo.areas.push(a);
    else grupos.set(chave, { chave, city: a.city, state: a.state, areas: [a] });
  }
  return [...grupos.values()];
}

/** Dos bairros digitados, os que já têm taxa nessa cidade. */
export function jaCadastrados(areas: DeliveryArea[], novos: { state: string; city: string; districts: string[] }): DeliveryArea[] {
  const cidade = placeKey(novos.city);
  const bairros = new Set(novos.districts.map(placeKey));
  return areas.filter((a) => a.state === novos.state && placeKey(a.city) === cidade && bairros.has(placeKey(a.district)));
}

/** "Moema (R$ 8,00), Lapa (Grátis) e mais 3" */
export function listarComTaxa(areas: DeliveryArea[], maximo = 5): string {
  const nomes = areas.slice(0, maximo).map((a) => `${a.district} (${textoTaxa(a.feeCents)})`);
  const resto = areas.length - nomes.length;
  if (resto > 0) return `${nomes.join(", ")} e mais ${resto}`;
  return nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : (nomes[0] ?? "");
}

/** Como o restaurante está trabalhando agora, em palavras. Sem taxa cadastrada, é só retirada. */
export function situacao({ enabled, areas }: Pick<DeliverySettings, "enabled" | "areas">): { titulo: string; texto: string } {
  if (!enabled) {
    return {
      titulo: "Só retirada no local",
      texto: `O cardápio online avisa o cliente que é só retirada.${areas.length ? " As taxas cadastradas ficam guardadas." : ""}`,
    };
  }
  if (!areas.length) {
    return {
      titulo: "Por enquanto, só retirada no local",
      texto: "Para trabalhar com entrega, cadastre a taxa de pelo menos um bairro. Até lá, o cardápio online avisa o cliente que é só retirada.",
    };
  }
  const taxas = areas.map((a) => a.feeCents);
  const [menor, maior] = [Math.min(...taxas), Math.max(...taxas)];
  const cidades = porCidade(areas).length;
  let faixa = `Taxas de ${menor === 0 ? "grátis" : textoTaxa(menor)} a ${textoTaxa(maior)}`;
  if (maior === 0) faixa = "Entrega grátis";
  else if (menor === maior) faixa = `Taxa de ${textoTaxa(menor)}`;
  return { titulo: `Entrega em ${contar(areas.length)}`, texto: `${faixa}${cidades > 1 ? `, em ${cidades} cidades` : ""}.` };
}

/** Nome do bairro na lista do cliente. Com mais de uma cidade, a cidade vai junto: "Centro, Santos/SP". */
export function nomeDaArea(area: DeliveryArea, areas: DeliveryArea[]): string {
  return porCidade(areas).length > 1 ? `${area.district}, ${area.city}/${area.state}` : area.district;
}

/** Para o cliente, antes de montar o pedido: "Entregamos em 6 bairros, a partir de R$ 5,00". */
export function resumoParaCliente(areas: DeliveryArea[]): string {
  const onde = areas.length === 1 ? areas[0]!.district : contar(areas.length);
  const taxas = areas.map((a) => a.feeCents);
  const [menor, maior] = [Math.min(...taxas), Math.max(...taxas)];
  if (maior === 0) return `Entrega grátis em ${onde}`;
  if (menor === maior) return `Entregamos em ${onde} por ${formatMoney(menor)}`;
  return `Entregamos em ${onde}, ${menor === 0 ? "alguns com entrega grátis" : `a partir de ${formatMoney(menor)}`}`;
}

/** Curto, para o botão "Entrega" da sacola: "R$ 8,00", "De R$ 5,00 a R$ 15,00" ou "Grátis". */
export function resumoTaxas(areas: DeliveryArea[]): string {
  const taxas = areas.map((a) => a.feeCents);
  const [menor, maior] = [Math.min(...taxas), Math.max(...taxas)];
  if (menor === maior) return textoTaxa(menor);
  return menor === 0 ? `Até ${formatMoney(maior)}` : `De ${formatMoney(menor)} a ${formatMoney(maior)}`;
}
