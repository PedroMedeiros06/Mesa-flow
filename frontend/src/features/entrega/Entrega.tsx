import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  deliveryAreasInputSchema,
  parseMoney,
  splitDistricts,
  UFS,
  type DeliveryArea,
  type DeliverySettings,
  type OnExistingArea,
} from "@mesaflow/shared";
import { opcaoIgual } from "@/lib/busca";
import { carregarCidades, type CidadesPorEstado } from "@/lib/cidades";
import { ApiErro } from "@/lib/http";
import { Aviso, Botao, Campo, CampoArea, Comanda, Etiqueta, Marcador, Seletor } from "@/ui/componentes";
import { Icone } from "@/ui/Icone";
import { SeletorBusca } from "@/ui/SeletorBusca";
import { errosPorCampo, type ErrosCampos } from "../acesso/erros";
import { apiEntrega } from "./api";
import { EditorBairro } from "./EditorBairro";
import { contar, jaCadastrados, listarComTaxa, porCidade, situacao, textoTaxa } from "./taxas";
import "./entrega.css";

/** Aba Entrega dos Ajustes: liga a entrega e define a taxa de cada bairro. Sem nenhuma taxa, é só retirada no local. */
export function Entrega() {
  const [dados, setDados] = useState<DeliverySettings | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [recado, setRecado] = useState("");
  const [editando, setEditando] = useState<DeliveryArea | null>(null);
  const [mudando, setMudando] = useState(false);
  const timer = useRef<number>(undefined);

  const carregar = useCallback(async () => {
    try {
      setDados(await apiEntrega.ler());
      setErro(null);
    } catch (falha) {
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível carregar as taxas de entrega.");
    }
  }, []);

  useEffect(() => {
    void carregar();
    return () => window.clearTimeout(timer.current);
  }, [carregar]);

  function salvou(novo: DeliverySettings, mensagem: string) {
    setDados(novo);
    setErro(null);
    setEditando(null);
    setRecado(mensagem);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setRecado(""), 4000);
  }

  async function ligar(enabled: boolean) {
    setMudando(true);
    try {
      salvou(await apiEntrega.ligar(enabled), enabled ? "Entrega ligada." : "Entrega desligada.");
    } catch (falha) {
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível salvar. Tente de novo.");
    } finally {
      setMudando(false);
    }
  }

  const agora = dados && situacao(dados);

  return (
    <>
      <div className="recado entrega-recado" role="status" aria-live="polite">
        {recado && (
          <Etiqueta tom="feito" icone="check">
            {recado}
          </Etiqueta>
        )}
      </div>

      {erro && (
        <div style={{ marginBottom: 20, maxWidth: 640 }}>
          <Aviso>
            {erro}{" "}
            {!dados && (
              <button type="button" className="link-btn" onClick={() => void carregar()}>
                Tentar de novo
              </button>
            )}
          </Aviso>
        </div>
      )}
      {!dados && !erro && <p className="suave">Carregando as taxas...</p>}

      {dados && agora && (
        <div className={`entrega ${dados.areas.length ? "entrega-com-lista" : ""}`}>
          <div className="entrega-lado">
            <Comanda como="section" aria-label="Situação da entrega">
              <div className="entrega-situacao">
                <Icone nome={dados.enabled && dados.areas.length ? "entrega" : "loja"} tamanho={26} />
                <div>
                  <h2>{agora.titulo}</h2>
                  <p className="suave">{agora.texto}</p>
                </div>
              </div>
              <Marcador
                rotulo="Trabalhar com entrega"
                checked={dados.enabled}
                disabled={mudando}
                onChange={(e) => void ligar(e.target.checked)}
              />
            </Comanda>
            <CadastrarBairros dados={dados} aoSalvar={salvou} />
          </div>

          {dados.areas.length > 0 && (
            <div className="entrega-cidades">
              {porCidade(dados.areas).map((g) => (
                <section key={g.chave} aria-labelledby={`cidade-${g.areas[0]!.id}`}>
                  <h2 id={`cidade-${g.areas[0]!.id}`}>
                    {g.city}, {g.state} <span className="suave">{contar(g.areas.length)}</span>
                  </h2>
                  <ul>
                    {g.areas.map((a) => (
                      <li key={a.id}>
                        <button type="button" onClick={() => setEditando(a)} aria-label={`Editar ${a.district}, ${textoTaxa(a.feeCents)}`}>
                          <span className="entrega-nome">{a.district}</span>
                          <strong className="num">{textoTaxa(a.feeCents)}</strong>
                          <Icone nome="lapis" tamanho={18} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {dados && editando && (
        <EditorBairro
          key={editando.id}
          area={editando}
          ultimo={dados.areas.length === 1}
          aoFechar={() => setEditando(null)}
          aoSalvar={salvou}
        />
      )}
    </>
  );
}

type CampoEntrega = "state" | "city" | "districts" | "feeCents";

/** Vários bairros de uma cidade com a mesma taxa: é assim que o dono pensa ("perto é 5, longe é 12"). */
function CadastrarBairros({
  dados,
  aoSalvar,
}: {
  dados: DeliverySettings;
  aoSalvar: (novo: DeliverySettings, mensagem: string) => void;
}) {
  const [uf, setUf] = useState(dados.home.state ?? "");
  const [cidade, setCidade] = useState(dados.home.city ?? "");
  const [texto, setTexto] = useState("");
  const [taxa, setTaxa] = useState("");
  const [erros, setErros] = useState<ErrosCampos<CampoEntrega>>({});
  const [erro, setErro] = useState<string | null>(null);
  /** Já têm uma taxa diferente da digitada: o dono decide o que fazer com eles. */
  const [emDuvida, setEmDuvida] = useState<DeliveryArea[]>([]);
  const [enviando, setEnviando] = useState(false);
  /** Cidades de cada estado. Null = carregando ou falhou: aí a cidade é digitada, sem a lista. */
  const [cidades, setCidades] = useState<CidadesPorEstado | null>(null);

  useEffect(() => {
    carregarCidades().then(setCidades, () => undefined);
  }, []);

  const doEstado = cidades?.[uf] ?? [];
  const bairros = splitDistricts(texto);
  const feeCents = parseMoney(taxa);
  /** Mexeu no formulário: o erro daquele campo e a pergunta sobre os repetidos deixam de valer. */
  const mudar = (campo: CampoEntrega, gravar: (v: string) => void) => (valor: string) => {
    gravar(valor);
    setErros((atuais) => ({ ...atuais, [campo]: undefined }));
    setEmDuvida([]);
  };

  function trocarEstado(novo: string) {
    mudar("state", setUf)(novo);
    // A cidade é do estado: a de outro não serve mais.
    if (cidades && !opcaoIgual(cidades[novo] ?? [], cidade)) mudar("city", setCidade)("");
  }

  async function enviar(escolha: OnExistingArea) {
    setErro(null);
    // Com a grafia da lista, mesmo que a pessoa tenha digitado "sao paulo" sem escolher.
    const daLista = opcaoIgual(doEstado, cidade);
    const valido = deliveryAreasInputSchema.safeParse({ state: uf, city: daLista ?? cidade, districts: bairros, feeCents });
    const novos: ErrosCampos<CampoEntrega> = valido.success
      ? {}
      : errosPorCampo(valido.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
    if (taxa.trim() && feeCents === null) novos.feeCents = "Valor inválido. Use, por exemplo, 8,50";
    if (!novos.city && doEstado.length && !daLista) novos.city = `Escolha uma cidade de ${uf} na lista`;
    setErros(novos);
    if (!valido.success || novos.city) return;

    const repetidos = jaCadastrados(dados.areas, valido.data);
    const comOutraTaxa = repetidos.filter((a) => a.feeCents !== valido.data.feeCents);
    if (escolha === "avisar" && comOutraTaxa.length) {
      setEmDuvida(comOutraTaxa);
      return;
    }
    if (repetidos.length === bairros.length && !comOutraTaxa.length) {
      setErros({ districts: bairros.length === 1 ? "Esse bairro já está cadastrado com essa taxa." : "Esses bairros já estão cadastrados com essa taxa." });
      return;
    }

    setEnviando(true);
    try {
      // Repetido com a mesma taxa não muda nada: entra como "manter", sem perguntar.
      const onExisting = escolha === "avisar" && repetidos.length ? "manter" : escolha;
      const novo = await apiEntrega.cadastrar({ ...valido.data, onExisting });
      const criados = bairros.length - repetidos.length;
      const trocados = escolha === "trocar" ? comOutraTaxa.length : 0;
      const partes = [
        criados > 0 && `${contar(criados)} ${criados === 1 ? "cadastrado" : "cadastrados"}`,
        trocados > 0 && `${contar(trocados)} com taxa nova`,
      ].filter(Boolean);
      setTexto("");
      setTaxa("");
      setEmDuvida([]);
      aoSalvar(novo, `${partes.join(" e ")}.`);
    } catch (falha) {
      if (falha instanceof ApiErro && falha.issues.length) setErros(errosPorCampo<CampoEntrega>(falha.issues));
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível salvar. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  const soRepetidos = emDuvida.length > 0 && jaCadastrados(dados.areas, { state: uf, city: cidade, districts: bairros }).length === bairros.length;

  return (
    <Comanda como="section" aria-label="Cadastrar bairros">
      <form
        className="entrega-form"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void enviar("avisar");
        }}
      >
        <h2>Cadastrar bairros</h2>
        <div className="entrega-cidade">
          <Seletor rotulo="Estado" value={uf} onChange={(e) => trocarEstado(e.target.value)} erro={erros.state}>
            <option value="">UF</option>
            {UFS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </Seletor>
          <SeletorBusca
            rotulo="Cidade"
            valor={cidade}
            aoMudar={mudar("city", setCidade)}
            opcoes={doEstado}
            erro={erros.city}
            disabled={!uf}
            placeholder={uf ? "Escolha ou digite" : "Escolha o estado"}
            vazio={`Nenhuma cidade de ${uf} com esse nome.`}
          />
        </div>
        <CampoArea
          rotulo="Bairros"
          rows={4}
          value={texto}
          onChange={(e) => mudar("districts", setTexto)(e.target.value)}
          erro={erros.districts}
          placeholder={"Pinheiros\nVila Madalena"}
          ajuda="Um por linha, ou separados por vírgula. Todos entram com a mesma taxa."
        />
        <Campo
          rotulo="Taxa de entrega (R$)"
          inputMode="decimal"
          placeholder="8,00"
          value={taxa}
          onChange={(e) => mudar("feeCents", setTaxa)(e.target.value)}
          erro={erros.feeCents}
          ajuda="Use 0 para entrega grátis."
          autoComplete="off"
        />
        {erro && <Aviso>{erro}</Aviso>}
        {emDuvida.length > 0 && feeCents !== null ? (
          <Aviso tom="info">
            {listarComTaxa(emDuvida)} já {emDuvida.length === 1 ? "tem" : "têm"} outra taxa. Quer trocar para {textoTaxa(feeCents)}?
            <div className="entrega-escolha">
              <Botao pequeno carregando={enviando} textoCarregando="Salvando..." onClick={() => void enviar("trocar")}>
                Trocar para {textoTaxa(feeCents)}
              </Botao>
              <Botao pequeno variante="claro" disabled={enviando} onClick={() => (soRepetidos ? setEmDuvida([]) : void enviar("manter"))}>
                {soRepetidos ? "Manter como está" : "Manter e cadastrar só os novos"}
              </Botao>
            </div>
          </Aviso>
        ) : (
          <Botao type="submit" icone="mais" carregando={enviando} textoCarregando="Salvando...">
            {bairros.length > 1 ? `Cadastrar ${contar(bairros.length)}` : "Cadastrar bairro"}
          </Botao>
        )}
      </form>
    </Comanda>
  );
}
