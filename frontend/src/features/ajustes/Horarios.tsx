import { useEffect, useState, type FormEvent } from "react";
import { companySettingsSchema, openingAt, openingHoursSchema, type Shift } from "@mesaflow/shared";
import { ApiErro } from "@/lib/http";
import { sessao } from "@/lib/sessao";
import { Aviso, Botao, Campo, Comanda, Marcador } from "@/ui/componentes";
import { Icone } from "@/ui/Icone";
import { copiarDia, deTurnos, paraTurnos, turnoNovo, type TurnoForm } from "./turnos";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
/** Segunda primeiro: é como o dono pensa a semana de trabalho. */
const ORDEM = [1, 2, 3, 4, 5, 6, 0];
const MAX_POR_DIA = 3;

/** Aba Horários dos Ajustes: em que horas o cardápio online recebe pedidos. */
export function Horarios() {
  const [salvos, setSalvos] = useState<Shift[] | null>(null);
  const [limitar, setLimitar] = useState(false);
  const [turnos, setTurnos] = useState<TurnoForm[]>([]);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);
  const [enviando, setEnviando] = useState(false);

  function preencher(hours: Shift[]) {
    setSalvos(hours);
    setLimitar(hours.length > 0);
    setTurnos(deTurnos(hours));
  }

  useEffect(() => {
    sessao
      .requisicao("membro", "/company")
      .then(async (res) => preencher(companySettingsSchema.parse(await res.json()).hours))
      .catch((falha: unknown) => setErro(falha instanceof ApiErro ? falha.message : "Não foi possível carregar os horários."));
  }, []);

  function mudar(f: (l: TurnoForm[]) => TurnoForm[]) {
    setTurnos(f);
    setErros({});
    setSalvo(false);
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setSalvo(false);
    let hours: Shift[] = [];
    if (limitar) {
      const lido = paraTurnos(turnos);
      if (Object.keys(lido.erros).length) return setErros(lido.erros);
      if (!lido.turnos.length) return setErro("Marque pelo menos um dia, ou desligue o horário para receber pedidos a qualquer hora.");
      const valido = openingHoursSchema.safeParse(lido.turnos);
      if (!valido.success) {
        const { path, message } = valido.error.issues[0]!;
        const turno = turnos[Number(path[0])];
        return turno ? setErros({ [turno.chave]: message }) : setErro(message);
      }
      hours = valido.data;
    }
    setErros({});
    setEnviando(true);
    try {
      const res = await sessao.requisicao("membro", "/company/hours", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hours }),
      });
      preencher(companySettingsSchema.parse(await res.json()).hours);
      setSalvo(true);
    } catch (falha) {
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível salvar. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  if (!salvos) return erro ? <Aviso>{erro}</Aviso> : <p className="suave">Carregando...</p>;

  return (
    <form className="ajustes" onSubmit={salvar} noValidate>
      <Comanda como="section" aria-label="Horário do cardápio online">
        <h2>Horário do cardápio online</h2>
        <p className="suave">Agora: {openingAt(salvos, new Date()).label?.toLowerCase() ?? "recebendo pedidos a qualquer hora"}.</p>
        <Marcador
          rotulo="Receber pedidos só no horário de funcionamento"
          ajuda="Fora do horário, o cliente vê o cardápio e quando você abre, mas não consegue pedir. O balcão continua livre."
          checked={limitar}
          onChange={(e) => {
            setLimitar(e.target.checked);
            setSalvo(false);
          }}
        />
        {limitar && (
          <ul className="horarios">
            {ORDEM.map((dia) => {
              const doDia = turnos.filter((t) => t.dia === dia);
              return (
                <li key={dia}>
                  <Marcador
                    rotulo={DIAS[dia]!}
                    checked={doDia.length > 0}
                    onChange={(e) => mudar((l) => (e.target.checked ? [...l, turnoNovo(dia, l)] : l.filter((t) => t.dia !== dia)))}
                  />
                  {doDia.length === 0 && <span className="suave">Fechado</span>}
                  {doDia.map((t, i) => {
                    const campo = (parte: "abre" | "fecha", rotulo: string) => (
                      <Campo
                        rotulo={rotulo}
                        aria-label={`${DIAS[dia]}, ${rotulo.toLowerCase()}${doDia.length > 1 ? `, turno ${i + 1}` : ""}`}
                        type="time"
                        value={t[parte]}
                        onChange={(e) => mudar((l) => l.map((x) => (x.chave === t.chave ? { ...x, [parte]: e.target.value } : x)))}
                      />
                    );
                    return (
                      <div key={t.chave} className="turno">
                        {campo("abre", "Abre")}
                        {campo("fecha", "Fecha")}
                        {doDia.length > 1 && (
                          <button type="button" className="icone-btn" aria-label={`Tirar o turno ${i + 1} de ${DIAS[dia]}`} onClick={() => mudar((l) => l.filter((x) => x.chave !== t.chave))}>
                            <Icone nome="fechar" />
                          </button>
                        )}
                        {t.abre && t.fecha && t.fecha <= t.abre && (
                          <span className="campo-ajuda">{t.fecha === t.abre ? "O dia inteiro" : "Fecha no dia seguinte"}</span>
                        )}
                        {erros[t.chave] && <span className="campo-erro">{erros[t.chave]}</span>}
                      </div>
                    );
                  })}
                  {doDia.length > 0 && (
                    <span className="horarios-acoes">
                      {doDia.length < MAX_POR_DIA && (
                        <button type="button" className="link-btn" onClick={() => mudar((l) => [...l, { ...turnoNovo(dia, []), abre: "", fecha: "" }])}>
                          Mais um turno
                        </button>
                      )}
                      <button type="button" className="link-btn" onClick={() => mudar((l) => copiarDia(l, dia))}>
                        Copiar para todos os dias
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Comanda>
      {erro && <Aviso>{erro}</Aviso>}
      <div className="ajustes-acoes">
        {salvo && (
          <p role="status" className="ajustes-salvo">
            Horário salvo.
          </p>
        )}
        <Botao type="submit" carregando={enviando} textoCarregando="Salvando...">
          Salvar horário
        </Botao>
      </div>
    </form>
  );
}
