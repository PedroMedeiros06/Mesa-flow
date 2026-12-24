import { useState, type FormEvent } from "react";
import { deliveryAreaEditSchema, moneyToInput, parseMoney, type DeliveryArea, type DeliverySettings } from "@mesaflow/shared";
import { ApiErro } from "@/lib/http";
import { Aviso, Botao, Campo, Dialogo } from "@/ui/componentes";
import { errosPorCampo, type ErrosCampos } from "../acesso/erros";
import { apiEntrega } from "./api";

/** Muda o nome ou a taxa de um bairro, ou para de entregar nele. */
export function EditorBairro({
  area,
  ultimo,
  aoFechar,
  aoSalvar,
}: {
  area: DeliveryArea;
  /** É o único bairro cadastrado: sem ele, o restaurante volta a ser só retirada. */
  ultimo: boolean;
  aoFechar: () => void;
  aoSalvar: (novo: DeliverySettings, mensagem: string) => void;
}) {
  const [bairro, setBairro] = useState(area.district);
  const [taxa, setTaxa] = useState(moneyToInput(area.feeCents));
  const [erros, setErros] = useState<ErrosCampos<"district" | "feeCents">>({});
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmarApagar, setConfirmarApagar] = useState(false);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const feeCents = parseMoney(taxa);
    const dados = deliveryAreaEditSchema.safeParse({ district: bairro, feeCents });
    const novos: typeof erros = dados.success
      ? {}
      : errosPorCampo(dados.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
    if (taxa.trim() && feeCents === null) novos.feeCents = "Valor inválido. Use, por exemplo, 8,50";
    setErros(novos);
    if (!dados.success) return;
    setErro(null);
    setEnviando(true);
    try {
      aoSalvar(await apiEntrega.editar(area.id, dados.data), "Bairro salvo.");
    } catch (falha) {
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível salvar. Tente de novo.");
      setEnviando(false);
    }
  }

  async function apagar() {
    setEnviando(true);
    try {
      aoSalvar(await apiEntrega.apagar(area.id), `${area.district} saiu da entrega.`);
    } catch (falha) {
      setConfirmarApagar(false);
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível apagar. Tente de novo.");
      setEnviando(false);
    }
  }

  return (
    <Dialogo aberto aoFechar={aoFechar} titulo="Editar bairro">
      <form onSubmit={salvar} noValidate style={{ display: "grid", gap: 16 }}>
        <p className="suave">
          {area.city}, {area.state}
        </p>
        {erro && <Aviso>{erro}</Aviso>}
        <Campo rotulo="Bairro" value={bairro} onChange={(e) => setBairro(e.target.value)} erro={erros.district} />
        <Campo
          rotulo="Taxa de entrega (R$)"
          inputMode="decimal"
          value={taxa}
          onChange={(e) => setTaxa(e.target.value)}
          erro={erros.feeCents}
          ajuda="Use 0 para entrega grátis."
        />
        {confirmarApagar ? (
          <Aviso>
            Parar de entregar em {area.district}?
            {ultimo && " É o único bairro cadastrado: sem ele, o restaurante volta a trabalhar só com retirada no local."}
            <div className="dialogo-acoes" style={{ marginTop: 10, justifyContent: "flex-start" }}>
              <Botao variante="claro" pequeno onClick={() => setConfirmarApagar(false)}>
                Manter
              </Botao>
              <Botao variante="perigo" pequeno onClick={apagar} carregando={enviando} textoCarregando="Apagando...">
                Apagar bairro
              </Botao>
            </div>
          </Aviso>
        ) : (
          <div className="dialogo-acoes">
            <Botao variante="claro" onClick={() => setConfirmarApagar(true)} style={{ marginRight: "auto" }}>
              Apagar
            </Botao>
            <Botao variante="claro" onClick={aoFechar}>
              Cancelar
            </Botao>
            <Botao type="submit" carregando={enviando} textoCarregando="Salvando...">
              Salvar
            </Botao>
          </div>
        )}
      </form>
    </Dialogo>
  );
}
