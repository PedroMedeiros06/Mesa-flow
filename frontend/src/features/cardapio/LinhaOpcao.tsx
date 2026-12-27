import { recipeUnit, type IngredientOption } from "@mesaflow/shared";
import { Campo, Marcador, Seletor, SeletorBusca } from "@/ui/componentes";
import { Icone } from "@/ui/Icone";
import { mudarNome, type AdicionalForm, type TamanhoForm } from "./formulario";

/**
 * Adicional solto ou opção de escolha, numa linha: nome, quanto gasta e preço. O nome sugere os ingredientes do
 * estoque; escolhendo um, o desconto já fica ligado. Só pergunta o ingrediente à parte quando o nome é outro.
 */
export function LinhaOpcao({
  opcao,
  rotulo,
  exemplo,
  ingredientes,
  tamanhos,
  erroDe,
  aoMudar,
  aoTirar,
}: {
  opcao: AdicionalForm;
  rotulo: string;
  exemplo: string;
  ingredientes: IngredientOption[] | null;
  tamanhos: TamanhoForm[];
  /** Erro de um campo desta opção: "name", "sizeValues.0.priceCents". */
  erroDe: (campo: string) => string | undefined;
  aoMudar: (campo: Partial<AdicionalForm>) => void;
  aoTirar: () => void;
}) {
  const ingrediente = ingredientes?.find((i) => i.id === opcao.ingredienteId);
  const varia = tamanhos.length > 0 && opcao.varia;
  const rotuloQuanto = ingrediente && `Quanto (${recipeUnit(ingrediente.unit)})`;

  const campos = (
    valor: { preco: string; quantidade: string },
    caminho: string,
    mudar: (v: Partial<{ preco: string; quantidade: string }>) => void,
  ) => (
    <>
      {rotuloQuanto && (
        <Campo rotulo={rotuloQuanto} inputMode="decimal" placeholder="0" value={valor.quantidade} onChange={(e) => mudar({ quantidade: e.target.value })} erro={erroDe(`${caminho}quantityMilli`)} />
      )}
      <Campo rotulo="Preço a mais" inputMode="decimal" placeholder="0,00" value={valor.preco} onChange={(e) => mudar({ preco: e.target.value })} erro={erroDe(`${caminho}priceCents`)} />
    </>
  );

  return (
    <div className="adicional">
      <div className={`adicional-linha ${varia ? "adicional-so-nome" : rotuloQuanto ? "" : "adicional-sem-gasto"}`}>
        <SeletorBusca
          rotulo={rotulo}
          valor={opcao.nome}
          aoMudar={(nome) => aoMudar(mudarNome(opcao, nome, ingredientes))}
          opcoes={(ingredientes ?? []).map((i) => i.name)}
          livre
          erro={erroDe("name")}
          placeholder={exemplo}
        />
        {!varia && campos(opcao, "", aoMudar)}
        <button type="button" className="icone-btn" aria-label={`Remover ${opcao.nome || rotulo.toLowerCase()}`} onClick={aoTirar}>
          <Icone nome="fechar" />
        </button>
      </div>

      {varia &&
        tamanhos.map((t, n) => {
          const valor = opcao.porTamanho[t.chave] ?? { preco: "", quantidade: "" };
          return (
            <div key={t.chave} className={`adicional-tamanho ${rotuloQuanto ? "" : "adicional-sem-gasto"}`} role="group" aria-label={t.nome || `Tamanho ${n + 1}`}>
              <strong>{t.nome || `Tamanho ${n + 1}`}</strong>
              {campos(valor, `sizeValues.${n}.`, (v) => aoMudar({ porTamanho: { ...opcao.porTamanho, [t.chave]: { ...valor, ...v } } }))}
            </div>
          );
        })}

      {opcao.manual && !!ingredientes?.length && (
        <Seletor
          rotulo="Desconta do estoque"
          valor={opcao.ingredienteId ?? ""}
          aoMudar={(id) => aoMudar({ ingredienteId: id })}
          opcoes={ingredientes.map((i) => ({ valor: i.id, nome: i.name }))}
        />
      )}

      <div className="adicional-pe">
        {tamanhos.length > 0 && (
          <Marcador
            rotulo="Muda conforme o tamanho"
            checked={opcao.varia}
            onChange={(e) =>
              aoMudar({
                varia: e.target.checked,
                // Começa com o valor já digitado em todos: a pessoa só ajusta o que muda.
                ...(e.target.checked && {
                  porTamanho: Object.fromEntries(
                    tamanhos.map((t) => {
                      const antes = opcao.porTamanho[t.chave];
                      return [t.chave, { preco: antes?.preco || opcao.preco, quantidade: antes?.quantidade || opcao.quantidade }];
                    }),
                  ),
                }),
              })
            }
          />
        )}
        {ingrediente && !opcao.manual && <span className="campo-ajuda">Desconta {ingrediente.name} do estoque.</span>}
        {!!ingredientes?.length &&
          (opcao.manual ? (
            <button type="button" className="link-btn" onClick={() => aoMudar({ manual: false, ...mudarNome({ ...opcao, manual: false }, opcao.nome, ingredientes) })}>
              Não descontar outro item
            </button>
          ) : (
            <button type="button" className="link-btn" onClick={() => aoMudar({ manual: true })}>
              Descontar outro item do estoque
            </button>
          ))}
      </div>
    </div>
  );
}
