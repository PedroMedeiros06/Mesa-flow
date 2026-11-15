import { useEffect, useState } from "react";
import { billingStatusSchema, can, formatMoney, type BillingStatus } from "@mesaflow/shared";
import { sessao } from "@/lib/sessao";
import { useSessao } from "@/lib/useSessao";
import { Icone } from "@/ui/Icone";

/** Relê de tempos em tempos: o painel fica aberto o dia inteiro. */
const INTERVALO_MS = 30 * 60_000;

const nomeMes = (ref: string) =>
  new Date(`${ref.slice(0, 10)}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });
const data = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

/**
 * Faixa no topo do painel quando há mensalidade atrasada. Só aparece para quem cuida dos dados do
 * restaurante (company.manage): garçom e cozinha não veem cobrança.
 */
export function AvisoMensalidade() {
  const perfil = useSessao("membro")?.profile;
  const membro = perfil?.member;
  const fimTeste = perfil?.company.trialEndsAt ?? null;
  const pode = !!membro && can(membro.role, membro.permissions, "company.manage");
  const [status, setStatus] = useState<BillingStatus | null>(null);

  useEffect(() => {
    if (!pode) return;
    const ler = () =>
      sessao
        .requisicao("membro", "/billing/status")
        .then(async (r) => setStatus(billingStatusSchema.parse(await r.json())))
        .catch(() => undefined); // sem conexão ou sem permissão: sem aviso, tenta de novo depois
    void ler();
    const id = window.setInterval(() => void ler(), INTERVALO_MS);
    return () => window.clearInterval(id);
  }, [pode]);

  if (pode && fimTeste) return <AvisoTeste fim={fimTeste} />;
  if (!pode || !status || status.overdue.length === 0) return null;
  const total = status.overdue.reduce((s, f) => s + f.amountCents, 0);
  const primeira = status.overdue[0]!;

  return (
    <section className="aviso-mensalidade" role="status" aria-label="Mensalidade em atraso">
      <Icone nome="cobranca" tamanho={20} />
      <p>
        {status.overdue.length === 1 ? (
          <>
            <strong>
              A mensalidade de {nomeMes(primeira.reference)} ({formatMoney(primeira.amountCents)}) venceu em {data(primeira.dueDate)}
            </strong>
            , há {primeira.daysLate} {primeira.daysLate === 1 ? "dia" : "dias"}.
          </>
        ) : (
          <>
            <strong>
              {status.overdue.length} mensalidades em atraso, somando {formatMoney(total)}
            </strong>
            . A mais antiga venceu em {data(primeira.dueDate)}.
          </>
        )}{" "}
        Se já pagou, desconsidere este aviso. Se não, regularize com a equipe MesaFlow para o acesso não ser bloqueado.
      </p>
    </section>
  );
}

/** Faixa do teste grátis: quanto falta e o que acontece no fim. */
function AvisoTeste({ fim }: { fim: string }) {
  const restante = new Date(fim).getTime() - Date.now();
  const dias = Math.ceil(restante / 86_400_000);
  const quando = new Date(fim).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <section className="aviso-mensalidade" role="status" aria-label="Teste grátis">
      <Icone nome="cobranca" tamanho={20} />
      <p>
        <strong>
          Teste grátis até {quando}
          {dias > 1 ? ` (faltam ${dias} dias)` : restante > 0 ? " (acaba hoje)" : ""}
        </strong>
        . Para continuar usando depois disso, fale com a equipe MesaFlow e escolha o seu plano. Nada do que você cadastrou
        se perde.
      </p>
    </section>
  );
}
