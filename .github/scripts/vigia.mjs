// Confere o /api/health e avisa por uma issue atribuída ao dono (o GitHub manda o e-mail).
// Uma issue por queda: abre quando cai, não repete enquanto está aberta e fecha quando volta.
// O repositório pode ser público: aqui não entra nenhum detalhe interno do erro.
const TITULO = "Vigia: MesaFlow com problema no ar";
const TENTATIVAS = 3;
const ESPERA_MS = Number(process.env.ESPERA_MS ?? 30_000);
const { HEALTH_URL, GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER } = process.env;
const API = process.env.GITHUB_API_URL ?? "https://api.github.com";

/** Devolve o problema em uma frase, ou null se está tudo bem. */
async function conferir() {
  let saude;
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(60_000), headers: { "cache-control": "no-cache" } });
    if (!res.ok) return `O site respondeu com erro ${res.status}.`;
    saude = await res.json();
  } catch {
    return "O site não respondeu.";
  }
  if (saude?.database !== "ok") return "O site abre, mas está sem banco de dados. Veja se o projeto do Supabase está pausado.";
  if (saude.backup === "late") return "O site funciona, mas está há mais de 36 horas sem backup.";
  return null;
}

async function github(metodo, caminho, corpo) {
  const res = await fetch(`${API}/repos/${GITHUB_REPOSITORY}${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
    body: corpo && JSON.stringify(corpo),
  });
  if (!res.ok) throw new Error(`GitHub respondeu ${res.status} em ${metodo} ${caminho}`);
  return res.json();
}

let problema;
for (let i = 1; i <= TENTATIVAS; i++) {
  problema = await conferir();
  if (!problema) break;
  console.log(`Tentativa ${i}: ${problema}`);
  if (i < TENTATIVAS) await new Promise((r) => setTimeout(r, ESPERA_MS));
}

const abertas = await github("GET", "/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100");
const aviso = abertas.find((i) => i.title === TITULO);

if (problema && !aviso) {
  await github("POST", "/issues", {
    title: TITULO,
    body: `${problema}\n\nEsta issue fecha sozinha quando o problema passar.`,
    assignees: [GITHUB_REPOSITORY_OWNER],
  });
  console.log("Aviso aberto.");
  // A execução com falha também gera e-mail do GitHub. Só na primeira vez, para não repetir a cada 30 minutos.
  process.exitCode = 1;
} else if (problema && !aviso.body?.startsWith(problema)) {
  await github("PATCH", `/issues/${aviso.number}`, { body: `${problema}\n\nEsta issue fecha sozinha quando o problema passar.` });
  await github("POST", `/issues/${aviso.number}/comments`, { body: `A situação mudou: ${problema}` });
  console.log("Aviso atualizado.");
} else if (problema) {
  console.log("Continua com problema; o aviso já está aberto.");
} else if (aviso) {
  await github("POST", `/issues/${aviso.number}/comments`, { body: "Voltou ao normal." });
  await github("PATCH", `/issues/${aviso.number}`, { state: "closed" });
  console.log("Voltou ao normal. Aviso fechado.");
} else {
  console.log("Tudo certo.");
}
