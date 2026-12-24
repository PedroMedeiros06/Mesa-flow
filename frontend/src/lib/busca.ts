import { placeKey } from "@mesaflow/shared";

/** Opções que combinam com o texto, sem ligar para acento: primeiro as que começam com ele, depois as que contêm. */
export function filtrarOpcoes(opcoes: string[], texto: string): string[] {
  const busca = placeKey(texto);
  if (!busca) return opcoes;
  const comecam: string[] = [];
  const contem: string[] = [];
  for (const o of opcoes) {
    const chave = placeKey(o);
    if (chave.startsWith(busca)) comecam.push(o);
    else if (chave.includes(busca)) contem.push(o);
  }
  return [...comecam, ...contem];
}

/** A opção igual ao texto digitado, com a grafia da lista: "sao paulo" vira "São Paulo". */
export function opcaoIgual(opcoes: string[], texto: string): string | undefined {
  const chave = placeKey(texto);
  return chave ? opcoes.find((o) => placeKey(o) === chave) : undefined;
}
