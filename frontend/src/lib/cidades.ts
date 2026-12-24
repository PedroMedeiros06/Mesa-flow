import { UFS } from "@mesaflow/shared";

/** Estados para o Seletor. */
export const OPCOES_UF = UFS.map((uf) => ({ valor: uf, nome: uf }));

/** Cidades de cada estado, do IBGE (frontend/scripts/baixar-cidades.mjs). */
export type CidadesPorEstado = Record<string, string[]>;

let cache: Promise<CidadesPorEstado> | null = null;

/** Baixa a lista uma vez só, quando alguém precisa escolher uma cidade. Se falhar, a próxima chamada tenta de novo. */
export function carregarCidades(): Promise<CidadesPorEstado> {
  cache ??= fetch("/geo/cidades.json").then((res) => {
    if (!res.ok) throw new Error("Não foi possível carregar as cidades.");
    return res.json() as Promise<CidadesPorEstado>;
  });
  cache.catch(() => (cache = null));
  return cache;
}
