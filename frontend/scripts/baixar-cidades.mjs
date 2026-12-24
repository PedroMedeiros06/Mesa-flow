// Baixa do IBGE os municípios de cada estado e grava em public/geo/cidades.json, que vai junto do site.
// Assim a escolha de cidade não depende do site do IBGE no ar. Municípios quase nunca mudam; para atualizar:
//   node frontend/scripts/baixar-cidades.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const res = await fetch("https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado");
if (!res.ok) throw new Error(`O IBGE respondeu ${res.status}`);
const estados = {};
for (const m of await res.json()) (estados[m["UF-sigla"]] ??= []).push(m["municipio-nome"]);
const total = Object.values(estados).reduce((n, c) => n + c.length, 0);
// Proteção contra resposta cortada: o Brasil tem 27 unidades e mais de 5.500 municípios.
if (Object.keys(estados).length !== 27 || total < 5500) throw new Error(`Lista incompleta: ${Object.keys(estados).length} estados, ${total} cidades`);

const ordem = new Intl.Collator("pt-BR");
const saida = Object.fromEntries(Object.keys(estados).sort().map((uf) => [uf, estados[uf].sort(ordem.compare)]));
const arquivo = fileURLToPath(new URL("../public/geo/cidades.json", import.meta.url));
writeFileSync(arquivo, JSON.stringify(saida));
console.log(`${total} cidades de 27 estados em ${arquivo}`);
