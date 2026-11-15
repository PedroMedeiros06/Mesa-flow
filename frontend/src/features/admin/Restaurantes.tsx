import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  adminCompanyCreatedSchema,
  adminCompanyCreateSchema,
  adminCompanySchema,
  adminPlanSchema,
  passwordLinkSchema,
  TRIAL_DAYS,
  type AdminCompany,
  type AdminPlan,
} from "@mesaflow/shared";
import { mascaraCpf } from "@/lib/formato";
import { ApiErro } from "@/lib/http";
import { sessao } from "@/lib/sessao";
import { Aviso, Botao, Campo, classeBotao, Dialogo, Etiqueta, Marcador, Seletor } from "@/ui/componentes";
import { errosPorCampo, type ErrosCampos } from "../acesso/erros";
import { PedirMotivo } from "../mesas/PedirMotivo";
import { linkDeSenha } from "../equipe/api";
import { CamposEndereco, enderecoEmLinha, enderecoVazio, type Endereco } from "./CamposEndereco";
import "./admin.css";

const pedir = async (caminho: string, init?: RequestInit): Promise<unknown> =>
  (await sessao.requisicao("admin", caminho, init)).json();
const corpo = (method: string, dados: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(dados),
});
const mensagem = (falha: unknown, padrao: string) => (falha instanceof ApiErro ? falha.message : padrao);

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });
const diaHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Plano sugerido para o teste: o Completo, se existir; senão o último da lista (o mais completo). */
const planoDoTeste = (planos: AdminPlan[]) => planos.find((p) => p.name.toLowerCase() === "completo") ?? planos.at(-1) ?? null;

function usePlanos() {
  const [planos, setPlanos] = useState<AdminPlan[] | null>(null);
  useEffect(() => {
    pedir("/admin/plans")
      .then((r) => setPlanos(adminPlanSchema.array().parse(r)))
      .catch(() => setPlanos([]));
  }, []);
  return planos;
}

type Aberto =
  | { tipo: "novo" }
  | { tipo: "link"; empresa: AdminCompany; token: string | null }
  | { tipo: "bloquear"; empresa: AdminCompany }
  | { tipo: "teste"; empresa: AdminCompany }
  | null;

/** Erros "address.cep" (cadastro) ou "cep" (edição) viram { cep: "..." }. */
function errosEndereco(issues: { path: string; message: string }[], prefixo: string): Partial<Record<keyof Endereco, string>> {
  const r: Partial<Record<keyof Endereco, string>> = {};
  for (const i of issues) {
    if (!i.path.startsWith(prefixo)) continue;
    const campo = i.path.slice(prefixo.length) as keyof Endereco;
    r[campo] ??= i.message;
  }
  return r;
}

/** /admin/restaurantes: cadastro assistido, bloqueio e link de senha do dono. */
export function Restaurantes() {
  const [lista, setLista] = useState<AdminCompany[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<Aberto>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      setLista(adminCompanySchema.array().parse(await pedir("/admin/companies")));
      setErro(null);
    } catch (falha) {
      setErro(mensagem(falha, "Não foi possível carregar os restaurantes."));
    }
  }, []);

  useEffect(() => void carregar(), [carregar]);

  async function gerarLink(empresa: AdminCompany) {
    setOcupado(empresa.id);
    setErro(null);
    try {
      const { token } = passwordLinkSchema.parse(await pedir(`/admin/companies/${empresa.id}/owner-link`, { method: "POST" }));
      setAberto({ tipo: "link", empresa, token });
    } catch (falha) {
      setErro(mensagem(falha, "Não foi possível gerar o link."));
    } finally {
      setOcupado(null);
    }
  }

  async function desbloquear(empresa: AdminCompany) {
    setOcupado(empresa.id);
    setErro(null);
    try {
      await pedir(`/admin/companies/${empresa.id}/status`, corpo("PUT", { status: "active" }));
      await carregar();
    } catch (falha) {
      setErro(mensagem(falha, "Não foi possível desbloquear."));
    } finally {
      setOcupado(null);
    }
  }

  const ativos = lista?.filter((c) => c.status === "active").length ?? 0;

  return (
    <>
      <div className="cab">
        <div>
          <h1>Restaurantes</h1>
          {lista && (
            <p className="suave" style={{ marginTop: 6 }}>
              {ativos} {ativos === 1 ? "ativo" : "ativos"}
              {lista.length > ativos && `, ${lista.length - ativos} bloqueado${lista.length - ativos === 1 ? "" : "s"}`}
            </p>
          )}
        </div>
        <div className="direita">
          <Botao icone="mais" onClick={() => setAberto({ tipo: "novo" })}>
            Cadastrar restaurante
          </Botao>
        </div>
      </div>

      {erro && <Aviso>{erro}</Aviso>}
      {!lista && !erro && <p className="suave">Carregando...</p>}
      {lista?.length === 0 && <p className="suave">Nenhum restaurante ainda. Cadastre o primeiro.</p>}

      {lista && lista.length > 0 && (
        <ul className="admin-lista">
          {lista.map((c) => (
            <li key={c.id} data-bloqueado={c.status === "blocked" ? "" : undefined}>
              <div className="admin-nome">
                <strong>{c.name}</strong>
                <span className="suave">
                  Código {c.code} · desde {data(c.createdAt)}
                </span>
                <span className="suave">{c.owner ? `${c.owner.name} · ${c.owner.email}` : "Sem dono cadastrado"}</span>
                <span className="suave">{c.address ? enderecoEmLinha(c.address) : "Sem endereço cadastrado"}</span>
                {c.status === "blocked" && c.blockedReason && <span className="admin-motivo">Motivo: {c.blockedReason}</span>}
                {c.trial && (
                  <span className={c.trial.expired ? "admin-motivo" : "suave"}>
                    {c.trial.expired
                      ? `Teste grátis acabou em ${diaHora(c.trial.endsAt)}: fora do ar até você definir o plano na Cobrança ou estender o teste.`
                      : `Teste grátis${c.trial.plan ? ` (${c.trial.plan})` : ""} até ${diaHora(c.trial.endsAt)}`}
                  </span>
                )}
              </div>
              <div className="admin-uso">
                <span>
                  <strong className="num">{c.ordersLast30Days}</strong> {c.ordersLast30Days === 1 ? "pedido" : "pedidos"} em 30 dias
                </span>
                <span className="suave">
                  {c.membersCount} na equipe · {c.lastOrderAt ? `último pedido ${data(c.lastOrderAt)}` : "nenhum pedido ainda"}
                </span>
              </div>
              <div className="admin-acoes">
                {c.status === "blocked" ? (
                  <>
                    <Etiqueta tom="brasa" icone="alerta">
                      Bloqueado
                    </Etiqueta>
                    <Botao
                      variante="contorno"
                      pequeno
                      carregando={ocupado === c.id}
                      textoCarregando="Liberando..."
                      onClick={() => void desbloquear(c)}
                    >
                      Desbloquear
                    </Botao>
                  </>
                ) : (
                  <>
                    {c.trial && (
                      <Etiqueta tom={c.trial.expired ? "brasa" : "ambar"} icone={c.trial.expired ? "alerta" : undefined}>
                        {c.trial.expired ? "Teste acabou" : "Em teste"}
                      </Etiqueta>
                    )}
                    {c.trial && (
                      <Botao variante="contorno" pequeno onClick={() => setAberto({ tipo: "teste", empresa: c })}>
                        Estender teste
                      </Botao>
                    )}
                    {c.owner && (
                      <Botao
                        variante="claro"
                        pequeno
                        carregando={ocupado === c.id}
                        textoCarregando="Gerando..."
                        onClick={() => void gerarLink(c)}
                      >
                        Link de senha do dono
                      </Botao>
                    )}
                    <Botao variante="perigo" pequeno onClick={() => setAberto({ tipo: "bloquear", empresa: c })}>
                      Bloquear
                    </Botao>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {aberto?.tipo === "novo" && (
        <NovoRestaurante
          aoFechar={() => setAberto(null)}
          aoCriar={(empresa, token) => {
            void carregar();
            setAberto({ tipo: "link", empresa, token });
          }}
        />
      )}
      {aberto?.tipo === "link" && (
        <LinkDono empresa={aberto.empresa} token={aberto.token} aoGerarDeNovo={() => void gerarLink(aberto.empresa)} aoFechar={() => setAberto(null)} />
      )}
      {aberto?.tipo === "teste" && (
        <EstenderTeste
          empresa={aberto.empresa}
          aoFechar={() => setAberto(null)}
          aoSalvar={() => {
            setAberto(null);
            void carregar();
          }}
        />
      )}
      {aberto?.tipo === "bloquear" && (
        <PedirMotivo
          titulo={`Bloquear ${aberto.empresa.name}`}
          texto="Na hora, a equipe sai do painel e o cardápio online e o QR das mesas param. Nada é apagado: desbloquear volta tudo como estava. O motivo aparece para quem tentar entrar."
          rotuloBotao="Bloquear"
          textoCarregando="Bloqueando..."
          exemplo="Mensalidade em atraso"
          aoFechar={() => setAberto(null)}
          aoConfirmar={async (reason) => {
            await pedir(`/admin/companies/${aberto.empresa.id}/status`, corpo("PUT", { status: "blocked", reason }));
            setAberto(null);
            await carregar();
          }}
        />
      )}
    </>
  );
}

type CampoNovo = "name" | "ownerName" | "ownerCpf" | "ownerEmail";

function NovoRestaurante({ aoFechar, aoCriar }: { aoFechar: () => void; aoCriar: (c: AdminCompany, token: string | null) => void }) {
  const [nome, setNome] = useState("");
  const [dono, setDono] = useState("");
  const [cpf, setCpf] = useState("");
  const [email, setEmail] = useState("");
  const [endereco, setEndereco] = useState<Endereco>(enderecoVazio);
  const planos = usePlanos();
  const [comTeste, setComTeste] = useState(true);
  const [planoTeste, setPlanoTeste] = useState<string | null>(null);
  const planoTesteId = planoTeste ?? (planos ? planoDoTeste(planos)?.id ?? null : null);
  const [errosEnd, setErrosEnd] = useState<Partial<Record<keyof Endereco, string>>>({});
  const [erros, setErros] = useState<ErrosCampos<CampoNovo>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function criar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    if (comTeste && !planoTesteId) {
      setErro("Escolha o plano do teste grátis, ou desmarque o teste.");
      return;
    }
    const dados = {
      name: nome,
      ownerName: dono,
      ownerCpf: cpf,
      ownerEmail: email,
      address: endereco,
      trialPlanId: comTeste ? planoTesteId : null,
    };
    const valido = adminCompanyCreateSchema.safeParse(dados);
    if (!valido.success) {
      const issues = valido.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      setErros(errosPorCampo<CampoNovo>(issues));
      setErrosEnd(errosEndereco(issues, "address."));
      return;
    }
    setErros({});
    setErrosEnd({});
    setEnviando(true);
    try {
      const r = adminCompanyCreatedSchema.parse(await pedir("/admin/companies", corpo("POST", dados)));
      aoCriar(r.company, r.token);
    } catch (falha) {
      if (falha instanceof ApiErro && falha.issues.length) {
        setErros(errosPorCampo<CampoNovo>(falha.issues));
        setErrosEnd(errosEndereco(falha.issues, "address."));
      }
      setErro(mensagem(falha, "Não foi possível cadastrar. Tente de novo."));
      setEnviando(false);
    }
  }

  return (
    <Dialogo aberto largo aoFechar={aoFechar} titulo="Cadastrar restaurante">
      <form onSubmit={criar} noValidate className="admin-form">
        {erro && <Aviso>{erro}</Aviso>}
        <Campo rotulo="Nome do restaurante" value={nome} onChange={(e) => setNome(e.target.value)} erro={erros.name} maxLength={80} autoFocus />
        <Campo rotulo="Nome do dono" value={dono} onChange={(e) => setDono(e.target.value)} erro={erros.ownerName} maxLength={80} />
        <Campo
          rotulo="CPF do dono"
          inputMode="numeric"
          placeholder="000.000.000-00"
          value={cpf}
          onChange={(e) => setCpf(mascaraCpf(e.target.value))}
          erro={erros.ownerCpf}
        />
        <Campo rotulo="E-mail do dono" type="email" value={email} onChange={(e) => setEmail(e.target.value)} erro={erros.ownerEmail} />
        <CamposEndereco valor={endereco} aoMudar={setEndereco} erros={errosEnd} />
        <Marcador
          rotulo={`Começar com teste grátis de ${TRIAL_DAYS} dias`}
          ajuda="No fim do prazo, se você não tiver definido o plano na Cobrança, o restaurante fica fora do ar (nada é apagado)."
          checked={comTeste}
          onChange={(e) => setComTeste(e.target.checked)}
        />
        {comTeste && planos && planos.length > 0 && (
          <Seletor rotulo="Plano usado no teste" value={planoTesteId ?? ""} onChange={(e) => setPlanoTeste(e.target.value)}>
            {planos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Seletor>
        )}
        <p className="suave">O código de acesso é sorteado. Depois de cadastrar, você manda o link para o dono criar a senha.</p>
        <div className="dialogo-acoes">
          <Botao variante="claro" onClick={aoFechar}>
            Voltar
          </Botao>
          <Botao type="submit" carregando={enviando} textoCarregando="Cadastrando...">
            Cadastrar e gerar link
          </Botao>
        </div>
      </form>
    </Dialogo>
  );
}

function EstenderTeste({ empresa, aoFechar, aoSalvar }: { empresa: AdminCompany; aoFechar: () => void; aoSalvar: () => void }) {
  const planos = usePlanos();
  const [planoId, setPlanoId] = useState<string | null>(null);
  const [dias, setDias] = useState(String(TRIAL_DAYS));
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const atual = planos?.find((p) => p.name === empresa.trial?.plan) ?? (planos ? planoDoTeste(planos) : null);
  const escolhido = planoId ?? atual?.id ?? "";

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const days = /^\d{1,2}$/.test(dias) ? Number(dias) : NaN;
    if (!(days >= 1 && days <= 30)) return setErro("Use de 1 a 30 dias.");
    if (!escolhido) return setErro("Escolha o plano do teste.");
    setErro(null);
    setEnviando(true);
    try {
      await pedir(`/admin/companies/${empresa.id}/trial`, corpo("PUT", { planId: escolhido, days }));
      aoSalvar();
    } catch (falha) {
      setErro(mensagem(falha, "Não foi possível estender o teste."));
      setEnviando(false);
    }
  }

  return (
    <Dialogo aberto aoFechar={aoFechar} titulo={`Teste grátis: ${empresa.name}`}>
      <form onSubmit={salvar} noValidate className="admin-form">
        {erro && <Aviso>{erro}</Aviso>}
        <p>
          {empresa.trial?.expired ? "O teste acabou" : "O teste vai"} até {empresa.trial ? diaHora(empresa.trial.endsAt) : "-"}. O novo prazo
          conta a partir de agora.
        </p>
        <Campo rotulo="Dias de teste a partir de agora" inputMode="numeric" value={dias} onChange={(e) => setDias(e.target.value)} />
        {planos && planos.length > 0 && (
          <Seletor rotulo="Plano usado no teste" value={escolhido} onChange={(e) => setPlanoId(e.target.value)}>
            {planos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Seletor>
        )}
        <div className="dialogo-acoes">
          <Botao variante="claro" onClick={aoFechar}>
            Voltar
          </Botao>
          <Botao type="submit" carregando={enviando} textoCarregando="Salvando...">
            Estender teste
          </Botao>
        </div>
      </form>
    </Dialogo>
  );
}

function LinkDono({
  empresa,
  token,
  aoGerarDeNovo,
  aoFechar,
}: {
  empresa: AdminCompany;
  token: string | null;
  aoGerarDeNovo: () => void;
  aoFechar: () => void;
}) {
  const [copiado, setCopiado] = useState(false);
  const link = token ? linkDeSenha(token) : null;
  const primeiro = empresa.owner?.name.split(" ")[0] ?? "";
  const texto = link
    ? `Olá, ${primeiro}! O ${empresa.name} já está no MesaFlow. Crie a sua senha por este link: ${link}\nDepois entre com o código ${empresa.code} e o seu CPF.`
    : "";

  return (
    <Dialogo aberto aoFechar={aoFechar} titulo={`Acesso do dono: ${empresa.name}`}>
      <div className="admin-form">
        <p className="admin-codigo">
          Código do restaurante <strong className="numeral">{empresa.code}</strong>
        </p>
        {!link ? (
          <>
            <Aviso>O restaurante foi cadastrado, mas o link não saiu. Gere de novo.</Aviso>
            <div className="dialogo-acoes">
              <Botao variante="claro" onClick={aoFechar}>
                Fechar
              </Botao>
              <Botao onClick={aoGerarDeNovo}>Gerar link</Botao>
            </div>
          </>
        ) : (
          <>
            <p>Mande para {primeiro || "o dono"}: pelo link ele cria a senha, depois entra com o código acima e o CPF.</p>
            <input className="admin-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Link de senha" />
            <p className="suave">O link vale uma vez só e por pouco tempo. Se vencer, gere outro na lista.</p>
            <div className="dialogo-acoes">
              <Botao variante="claro" onClick={aoFechar}>
                Fechar
              </Botao>
              <a className={classeBotao("contorno")} href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer">
                Enviar pelo WhatsApp
              </a>
              <Botao
                icone={copiado ? "check" : undefined}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(texto)
                    .then(() => setCopiado(true))
                    .catch(() => setCopiado(false))
                }
              >
                {copiado ? "Copiado" : "Copiar mensagem"}
              </Botao>
            </div>
          </>
        )}
      </div>
    </Dialogo>
  );
}
