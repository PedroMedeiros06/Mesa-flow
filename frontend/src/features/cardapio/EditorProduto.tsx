import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  choiceHint,
  MAX_ADDONS,
  MAX_CHOICE_GROUPS,
  MAX_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
  moneyToInput,
  parseMoney,
  parseQuantity,
  quantityToInput,
  productInputSchema,
  WEEKDAY_LABELS,
  type Category,
  type IngredientOption,
  type Product,
} from "@mesaflow/shared";
import { ApiErro } from "@/lib/http";
import { Aviso, Botao, Campo, CampoArea, Dialogo, Marcador, Seletor } from "@/ui/componentes";
import { Icone } from "@/ui/Icone";
import { apiCardapio } from "./api";

/** Adicional solto (grupo null) ou opção de um grupo de escolha. */
interface AdicionalForm {
  chave: string;
  /** Id no banco, quando já existia: salvar mantém a opção na sacola de quem está comprando. */
  id?: string;
  /** Chave do grupo na tela. */
  grupo: string | null;
  nome: string;
  preco: string;
  ativo: boolean;
  ingredienteId: string | null;
  quantidade: string;
}

interface GrupoForm {
  chave: string;
  id?: string;
  nome: string;
  min: string;
  max: string;
  repetir: boolean;
}

const inteiro = (texto: string) => (/^\d{1,2}$/.test(texto.trim()) ? Number(texto) : NaN);

interface ItemFicha {
  chave: string;
  ingredienteId: string;
  quantidade: string;
  removivel: boolean;
}

let chaves = 0;
const novaChave = () => `a${++chaves}`;

/** Nome, preço e o que a opção gasta do estoque. Serve para adicional solto e para opção de grupo. */
function LinhaOpcao({
  opcao,
  rotulo,
  exemplo,
  ingredientes,
  erros,
  aoMudar,
  aoTirar,
}: {
  opcao: AdicionalForm;
  rotulo: string;
  exemplo: string;
  ingredientes: IngredientOption[] | null;
  erros: { nome?: string; preco?: string; quantidade?: string };
  aoMudar: (campo: Partial<AdicionalForm>) => void;
  aoTirar: () => void;
}) {
  const ingrediente = ingredientes?.find((i) => i.id === opcao.ingredienteId);
  return (
    <div className="adicional">
      <Campo rotulo={rotulo} value={opcao.nome} onChange={(e) => aoMudar({ nome: e.target.value })} erro={erros.nome} placeholder={exemplo} />
      <Campo
        rotulo="Preço a mais"
        inputMode="decimal"
        placeholder="0,00"
        value={opcao.preco}
        onChange={(e) => aoMudar({ preco: e.target.value })}
        erro={erros.preco}
      />
      <button type="button" className="icone-btn" aria-label={`Remover ${opcao.nome || rotulo.toLowerCase()}`} onClick={aoTirar}>
        <Icone nome="fechar" />
      </button>
      {!!ingredientes?.length && (
        <Seletor
          rotulo="Tira do estoque"
          valor={opcao.ingredienteId ?? "nada"}
          aoMudar={(v) => aoMudar({ ingredienteId: v === "nada" ? null : v })}
          opcoes={[{ valor: "nada", nome: "Nada" }, ...ingredientes.map((i) => ({ valor: i.id, nome: i.name }))]}
        />
      )}
      {ingrediente && (
        <Campo
          rotulo={`Quanto (${ingrediente.unit})`}
          inputMode="decimal"
          placeholder="0"
          value={opcao.quantidade}
          onChange={(e) => aoMudar({ quantidade: e.target.value })}
          erro={erros.quantidade}
        />
      )}
    </div>
  );
}

/** Criar (produto = null) ou editar um produto, com adicionais e fotos. */
export function EditorProduto({
  produto: inicial,
  categorias,
  categoriaInicial,
  aoFechar,
  aoSalvar,
}: {
  produto: Product | null;
  categorias: Category[];
  categoriaInicial?: string;
  aoFechar: () => void;
  aoSalvar: (mensagem: string) => void;
}) {
  // Depois de criar, o editor continua aberto no produto novo para receber fotos.
  const [produto, setProduto] = useState(inicial);
  const [categoriaId, setCategoriaId] = useState(inicial?.categoryId ?? categoriaInicial ?? categorias[0]?.id ?? "");
  const [nome, setNome] = useState(inicial?.name ?? "");
  const [descricao, setDescricao] = useState(inicial?.description ?? "");
  const [preco, setPreco] = useState(inicial ? moneyToInput(inicial.priceCents) : "");
  const [promo, setPromo] = useState(inicial?.promoPriceCents != null ? moneyToInput(inicial.promoPriceCents) : "");
  const [ativo, setAtivo] = useState(inicial?.active ?? true);
  const [dias, setDias] = useState<number[]>(inicial?.weekdays ?? []);
  // Grupo que veio do banco usa o próprio id como chave.
  const [grupos, setGrupos] = useState<GrupoForm[]>(
    (inicial?.groups ?? []).map((g) => ({ chave: g.id, id: g.id, nome: g.name, min: String(g.min), max: String(g.max), repetir: g.repeat })),
  );
  const [adicionais, setAdicionais] = useState<AdicionalForm[]>(
    (inicial?.addons ?? []).map((a) => ({
      chave: novaChave(),
      id: a.id,
      grupo: a.groupId,
      nome: a.name,
      preco: a.priceCents ? moneyToInput(a.priceCents) : "",
      ativo: a.active,
      ingredienteId: a.ingredientId,
      quantidade: a.quantityMilli === null ? "" : quantityToInput(a.quantityMilli),
    })),
  );
  const [ficha, setFicha] = useState<ItemFicha[]>(
    (inicial?.recipe ?? []).map((r) => ({
      chave: novaChave(),
      ingredienteId: r.ingredientId,
      quantidade: quantityToInput(r.quantityMilli),
      removivel: r.removable,
    })),
  );
  // null = ainda carregando (ou falhou): aí a ficha não é enviada e o servidor mantém a atual.
  const [opcoes, setOpcoes] = useState<IngredientOption[] | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const [confirmarApagar, setConfirmarApagar] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiCardapio.opcoesIngredientes().then(setOpcoes, () => setOpcoes(null));
  }, []);

  function montar() {
    const errosLocais: Record<string, string> = {};
    const priceCents = parseMoney(preco);
    if (priceCents === null) errosLocais.priceCents = preco.trim() ? "Preço inválido. Use, por exemplo, 12,50" : "Informe o preço";
    const promoPriceCents = promo.trim() ? parseMoney(promo) : null;
    if (promo.trim() && promoPriceCents === null) errosLocais.promoPriceCents = "Preço inválido. Use, por exemplo, 9,90";
    const addons = adicionais.map((a, i) => {
      const p = parseMoney(a.preco || "0");
      if (p === null) errosLocais[`addons.${i}.priceCents`] = "Preço inválido";
      const q = a.ingredienteId ? parseQuantity(a.quantidade) : null;
      if (a.ingredienteId && !q) errosLocais[`addons.${i}.quantityMilli`] = a.quantidade.trim() ? "Quantidade inválida" : "Informe a quantidade";
      const grupo = grupos.findIndex((g) => g.chave === a.grupo);
      return {
        id: a.id,
        name: a.nome,
        priceCents: p ?? 0,
        active: a.ativo,
        group: grupo < 0 ? null : grupo,
        ingredientId: a.ingredienteId,
        quantityMilli: q || null,
      };
    });
    const recipe = opcoes
      ? ficha.map((f, i) => {
          const q = parseQuantity(f.quantidade);
          if (q === null || q === 0) errosLocais[`recipe.${i}.quantityMilli`] = f.quantidade.trim() ? "Quantidade inválida" : "Informe a quantidade";
          return { ingredientId: f.ingredienteId, quantityMilli: q ?? 0, removable: f.removivel };
        })
      : undefined;
    const dados = productInputSchema.safeParse({
      categoryId: categoriaId,
      name: nome,
      description: descricao,
      priceCents: priceCents ?? 0,
      promoPriceCents,
      active: ativo,
      weekdays: dias,
      addons,
      groups: grupos.map((g) => ({ id: g.id, name: g.nome, min: inteiro(g.min), max: inteiro(g.max), repeat: g.repetir })),
      recipe,
    });
    if (!dados.success) {
      for (const i of dados.error.issues) errosLocais[i.path.join(".")] ??= i.message;
    }
    return { dados: dados.success ? dados.data : null, errosLocais };
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const { dados, errosLocais } = montar();
    setErros(errosLocais);
    if (!dados || Object.keys(errosLocais).length) return;
    setErro(null);
    setEnviando(true);
    try {
      if (produto) {
        await apiCardapio.editarProduto(produto.id, dados);
        aoSalvar("Produto salvo.");
      } else {
        setProduto(await apiCardapio.criarProduto(dados));
        setEnviando(false);
        setErro(null);
      }
    } catch (falha) {
      if (falha instanceof ApiErro && falha.issues.length) {
        setErros(Object.fromEntries(falha.issues.map((i) => [i.path, i.message])));
      }
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível salvar. Tente de novo.");
      setEnviando(false);
    }
  }

  async function enviarFoto(arquivoEscolhido: File | undefined) {
    if (!arquivoEscolhido || !produto) return;
    if (arquivoEscolhido.size > MAX_IMAGE_BYTES) {
      setErro(`A foto passa de ${MAX_IMAGE_BYTES / 1024 / 1024} MB. Envie uma menor.`);
      return;
    }
    setErro(null);
    setEnviandoFoto(true);
    try {
      setProduto(await apiCardapio.enviarFoto(produto.id, arquivoEscolhido));
    } catch (falha) {
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível enviar a foto.");
    } finally {
      setEnviandoFoto(false);
      if (arquivo.current) arquivo.current.value = "";
    }
  }

  async function apagarFoto(fotoId: string) {
    if (!produto) return;
    try {
      setProduto(await apiCardapio.apagarFoto(produto.id, fotoId));
    } catch (falha) {
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível apagar a foto.");
    }
  }

  async function apagar() {
    if (!produto) return;
    setEnviando(true);
    try {
      await apiCardapio.apagarProduto(produto.id);
      aoSalvar("Produto apagado.");
    } catch (falha) {
      setErro(falha instanceof ApiErro ? falha.message : "Não foi possível apagar.");
      setConfirmarApagar(false);
      setEnviando(false);
    }
  }

  const mudarFicha = (chave: string, campo: Partial<ItemFicha>) =>
    setFicha((lista) => lista.map((f) => (f.chave === chave ? { ...f, ...campo } : f)));
  const unidadeDe = (id: string) => opcoes?.find((o) => o.id === id)?.unit ?? "";
  const livres = (opcoes ?? []).filter((o) => !ficha.some((f) => f.ingredienteId === o.id));

  const mudarAdicional = (chave: string, campo: Partial<AdicionalForm>) =>
    setAdicionais((lista) => lista.map((a) => (a.chave === chave ? { ...a, ...campo } : a)));

  const mudarGrupo = (chave: string, campo: Partial<GrupoForm>) =>
    setGrupos((lista) => lista.map((g) => (g.chave === chave ? { ...g, ...campo } : g)));
  const novaOpcao = (grupo: string | null): AdicionalForm => ({
    chave: novaChave(), grupo, nome: "", preco: "", ativo: true, ingredienteId: null, quantidade: "",
  });
  const linhaOpcao = (a: AdicionalForm, rotulo: string, exemplo: string) => {
    const i = adicionais.indexOf(a);
    return (
      <LinhaOpcao
        key={a.chave}
        opcao={a}
        rotulo={rotulo}
        exemplo={exemplo}
        ingredientes={opcoes}
        erros={{ nome: erros[`addons.${i}.name`], preco: erros[`addons.${i}.priceCents`], quantidade: erros[`addons.${i}.quantityMilli`] }}
        aoMudar={(campo) => mudarAdicional(a.chave, campo)}
        aoTirar={() => setAdicionais((lista) => lista.filter((x) => x.chave !== a.chave))}
      />
    );
  };
  const cabeMais = adicionais.length < MAX_ADDONS;

  const recemCriado = produto && !inicial;

  return (
    <Dialogo
      aberto
      largo
      aoFechar={() => (recemCriado ? aoSalvar("Produto criado.") : aoFechar())}
      titulo={produto ? (recemCriado ? "Produto criado" : "Editar produto") : "Novo produto"}
    >
      <form onSubmit={salvar} noValidate className="editor-produto">
        {erro && <Aviso>{erro}</Aviso>}
        {recemCriado && <Aviso tom="info">Produto criado. Agora você pode adicionar fotos.</Aviso>}

        <div className="editor-grade">
          <Seletor
            rotulo="Categoria"
            valor={categoriaId}
            aoMudar={setCategoriaId}
            erro={erros.categoryId}
            opcoes={categorias.map((c) => ({ valor: c.id, nome: c.name }))}
          />
          <Campo
            rotulo="Preço"
            inputMode="decimal"
            placeholder="0,00"
            value={preco}
            onChange={(e) => setPreco(e.target.value)}
            onBlur={() => {
              const p = parseMoney(preco);
              if (p !== null) setPreco(moneyToInput(p));
            }}
            erro={erros.priceCents}
            ajuda="Em reais, ex.: 42,90"
          />
        </div>
        <Campo
          rotulo="Preço promocional (opcional)"
          inputMode="decimal"
          placeholder="Sem promoção"
          value={promo}
          onChange={(e) => setPromo(e.target.value)}
          onBlur={() => {
            const p = parseMoney(promo);
            if (p !== null) setPromo(moneyToInput(p));
          }}
          erro={erros.promoPriceCents}
          ajuda="Quando preenchido, é o preço que vale no balcão e na vitrine. Deixe vazio para tirar a promoção."
        />
        <Campo rotulo="Nome" value={nome} onChange={(e) => setNome(e.target.value)} erro={erros.name} placeholder="Ex.: Lasanha bolonhesa" />
        <CampoArea
          rotulo="Descrição"
          value={descricao}
          onChange={(e) => setDescricao(e.target.value)}
          erro={erros.description}
          placeholder="O que vem no prato, tamanho, para quantas pessoas"
          maxLength={300}
        />
        <Marcador
          rotulo="Disponível para venda"
          ajuda="Desmarque quando acabar: o produto some da vitrine e do balcão, mas continua salvo."
          checked={ativo}
          onChange={(e) => setAtivo(e.target.checked)}
        />

        <fieldset className="editor-dias">
          <legend>Dias em que é vendido</legend>
          <div className="filtros">
            {WEEKDAY_LABELS.map((nome, d) => (
              <button
                key={nome}
                type="button"
                aria-pressed={dias.includes(d)}
                onClick={() => setDias((l) => (l.includes(d) ? l.filter((x) => x !== d) : [...l, d]))}
              >
                {nome}
              </button>
            ))}
          </div>
          <p className="campo-ajuda">
            {dias.length === 0 || dias.length === 7
              ? "Todos os dias. Para um prato do dia, marque só os dias dele: o cardápio troca sozinho à meia-noite."
              : "Nos outros dias ele não aparece no cardápio online nem no balcão."}
          </p>
        </fieldset>

        <fieldset className="editor-bloco">
          <legend>Escolhas do cliente</legend>
          <p className="campo-ajuda">
            O que o cliente precisa escolher para montar o produto: proteína, sabor, tamanho. Mínimo 0 deixa a escolha opcional.
          </p>
          {grupos.map((g, n) => {
            const min = inteiro(g.min);
            const max = inteiro(g.max);
            const doGrupo = adicionais.filter((a) => a.grupo === g.chave);
            return (
              <div className="grupo-escolha" key={g.chave} role="group" aria-label={g.nome || `Escolha ${n + 1}`}>
                <div className="grupo-topo">
                  <Campo
                    rotulo={`Escolha ${n + 1}`}
                    value={g.nome}
                    onChange={(e) => mudarGrupo(g.chave, { nome: e.target.value })}
                    erro={erros[`groups.${n}.name`]}
                    placeholder="Ex.: Proteína"
                  />
                  <Campo rotulo="Mínimo" inputMode="numeric" value={g.min} onChange={(e) => mudarGrupo(g.chave, { min: e.target.value })} erro={erros[`groups.${n}.min`]} />
                  <Campo rotulo="Máximo" inputMode="numeric" value={g.max} onChange={(e) => mudarGrupo(g.chave, { max: e.target.value })} erro={erros[`groups.${n}.max`]} />
                  <button
                    type="button"
                    className="icone-btn"
                    aria-label={`Remover a escolha ${g.nome || n + 1} e as opções dela`}
                    onClick={() => {
                      setGrupos((l) => l.filter((x) => x.chave !== g.chave));
                      setAdicionais((l) => l.filter((a) => a.grupo !== g.chave));
                    }}
                  >
                    <Icone nome="fechar" />
                  </button>
                </div>
                {min <= max && max > 0 && <p className="campo-ajuda">O cliente vê: “{choiceHint({ min, max })}”.</p>}
                <Marcador
                  rotulo="Pode repetir a mesma opção"
                  ajuda="Para kits: 2 de frango e 3 de carne, por exemplo."
                  checked={g.repetir}
                  onChange={(e) => mudarGrupo(g.chave, { repetir: e.target.checked })}
                />
                {doGrupo.map((a, k) => linhaOpcao(a, `Opção ${k + 1}`, "Ex.: Frango grelhado"))}
                {erros[`groups.${n}.options`] && <span className="campo-erro">{erros[`groups.${n}.options`]}</span>}
                {cabeMais && (
                  <Botao variante="claro" pequeno icone="mais" onClick={() => setAdicionais((l) => [...l, novaOpcao(g.chave)])}>
                    Adicionar opção
                  </Botao>
                )}
              </div>
            );
          })}
          {grupos.length < MAX_CHOICE_GROUPS && cabeMais && (
            <Botao
              variante="claro"
              pequeno
              icone="mais"
              onClick={() => {
                const chave = novaChave();
                setGrupos((l) => [...l, { chave, nome: "", min: "1", max: "1", repetir: false }]);
                setAdicionais((l) => [...l, novaOpcao(chave)]);
              }}
            >
              Adicionar escolha
            </Botao>
          )}
        </fieldset>

        <fieldset className="editor-bloco">
          <legend>Adicionais</legend>
          <p className="campo-ajuda">Itens que o cliente pode pedir a mais, como queijo extra ou bacon.</p>
          {adicionais.filter((a) => a.grupo === null).map((a, n) => linhaOpcao(a, `Adicional ${n + 1}`, "Ex.: Queijo extra"))}
          {erros.addons && <span className="campo-erro">{erros.addons}</span>}
          {cabeMais && (
            <Botao variante="claro" pequeno icone="mais" onClick={() => setAdicionais((l) => [...l, novaOpcao(null)])}>
              Adicionar adicional
            </Botao>
          )}
        </fieldset>

        <fieldset className="editor-bloco">
          <legend>Ficha técnica</legend>
          <p className="campo-ajuda">
            Quanto de cada ingrediente sai do estoque a cada unidade vendida. Marque “cliente pode tirar” para permitir
            pedidos como “sem cebola”.
          </p>
          {erros.recipe && <span className="campo-erro">{erros.recipe}</span>}
          {opcoes === null && <p className="suave">Carregando ingredientes...</p>}
          {opcoes?.length === 0 && (
            <p className="suave">Nenhum ingrediente cadastrado. Cadastre em Estoque para montar a ficha técnica.</p>
          )}
          {opcoes &&
            ficha.map((f, i) => {
              const nome = opcoes.find((o) => o.id === f.ingredienteId)?.name ?? "";
              return (
                <div className="ficha-item" key={f.chave}>
                  <Seletor
                    rotulo={`Ingrediente ${i + 1}`}
                    valor={f.ingredienteId}
                    aoMudar={(ingredienteId) => mudarFicha(f.chave, { ingredienteId })}
                    opcoes={opcoes
                      .filter((o) => o.id === f.ingredienteId || !ficha.some((x) => x.ingredienteId === o.id))
                      .map((o) => ({ valor: o.id, nome: o.name }))}
                  />
                  <Campo
                    rotulo={`Quantidade (${unidadeDe(f.ingredienteId)})`}
                    inputMode="decimal"
                    placeholder="0"
                    value={f.quantidade}
                    onChange={(e) => mudarFicha(f.chave, { quantidade: e.target.value })}
                    erro={erros[`recipe.${i}.quantityMilli`]}
                  />
                  <button
                    type="button"
                    className="icone-btn"
                    aria-label={`Tirar ${nome || "ingrediente"} da ficha`}
                    onClick={() => setFicha((lista) => lista.filter((x) => x.chave !== f.chave))}
                  >
                    <Icone nome="fechar" />
                  </button>
                  <Marcador
                    rotulo="Cliente pode tirar"
                    checked={f.removivel}
                    onChange={(e) => mudarFicha(f.chave, { removivel: e.target.checked })}
                  />
                </div>
              );
            })}
          {opcoes && livres.length > 0 && (
            <Botao
              variante="claro"
              pequeno
              icone="mais"
              onClick={() =>
                setFicha((l) => [...l, { chave: novaChave(), ingredienteId: livres[0]!.id, quantidade: "", removivel: false }])
              }
            >
              Adicionar ingrediente
            </Botao>
          )}
        </fieldset>

        <fieldset className="editor-bloco">
          <legend>Fotos</legend>
          {!produto ? (
            <p className="campo-ajuda">Crie o produto primeiro; depois você adiciona até {MAX_PRODUCT_IMAGES} fotos.</p>
          ) : (
            <>
              <div className="fotos">
                {produto.images.map((f, i) => (
                  <figure key={f.id}>
                    <img src={f.url} alt={`Foto ${i + 1} de ${produto.name}`} />
                    <button type="button" className="icone-btn" aria-label={`Apagar foto ${i + 1}`} onClick={() => apagarFoto(f.id)}>
                      <Icone nome="fechar" />
                    </button>
                  </figure>
                ))}
                {produto.images.length < MAX_PRODUCT_IMAGES && (
                  <label className="foto-nova" aria-busy={enviandoFoto || undefined}>
                    <input
                      ref={arquivo}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="so-leitor"
                      onChange={(e) => enviarFoto(e.target.files?.[0])}
                      disabled={enviandoFoto}
                    />
                    {enviandoFoto ? <span className="giro" aria-hidden="true" /> : <Icone nome="mais" />}
                    {enviandoFoto ? "Enviando..." : "Adicionar foto"}
                  </label>
                )}
              </div>
              <p className="campo-ajuda">JPG, PNG ou WEBP, até 3 MB. A primeira foto aparece na vitrine.</p>
            </>
          )}
        </fieldset>

        {confirmarApagar ? (
          <Aviso>
            Apagar “{produto?.name}” e as fotos dele? Não dá para desfazer.
            <div className="dialogo-acoes" style={{ marginTop: 10, justifyContent: "flex-start" }}>
              <Botao variante="claro" pequeno onClick={() => setConfirmarApagar(false)}>
                Manter
              </Botao>
              <Botao variante="perigo" pequeno onClick={apagar} carregando={enviando} textoCarregando="Apagando...">
                Apagar produto
              </Botao>
            </div>
          </Aviso>
        ) : (
          <div className="dialogo-acoes">
            {produto && (
              <Botao variante="claro" onClick={() => setConfirmarApagar(true)} style={{ marginRight: "auto" }}>
                Apagar
              </Botao>
            )}
            <Botao variante="claro" onClick={() => (recemCriado ? aoSalvar("Produto criado.") : aoFechar())}>
              {recemCriado ? "Fechar" : "Cancelar"}
            </Botao>
            <Botao type="submit" carregando={enviando} textoCarregando="Salvando...">
              {produto ? "Salvar" : "Criar produto"}
            </Botao>
          </div>
        )}
      </form>
    </Dialogo>
  );
}
