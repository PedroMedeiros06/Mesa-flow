import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { placeKey } from "@mesaflow/shared";
import { Icone } from "./Icone";
import { ListaOpcoes, type Opcao } from "./ListaOpcoes";

/** Tempo para juntar letras digitadas em sequência ("s", "a", "n" procura "san"). */
const PAUSA_MS = 700;

/** Escolha única numa lista curta. Teclado igual ao do seletor do navegador: setas, Enter, Esc e digitar o começo do nome. */
export function Seletor<V extends string>({
  rotulo,
  valor,
  aoMudar,
  opcoes,
  placeholder = "Escolha",
  ajuda,
  erro,
  disabled,
}: {
  rotulo: string;
  valor: V | "";
  aoMudar: (valor: V) => void;
  opcoes: Opcao<V>[];
  /** Mostrado enquanto nada foi escolhido. */
  placeholder?: string;
  ajuda?: ReactNode;
  erro?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const campo = useRef<HTMLButtonElement>(null);
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const digitado = useRef({ texto: "", em: 0 });

  const posicao = opcoes.findIndex((o) => o.valor === valor);
  const escolhida = opcoes[posicao];

  function abrir(em = Math.max(0, posicao)) {
    // O Safari não dá foco ao botão clicado, e é o foco que fecha a lista ao sair.
    campo.current?.focus();
    setAtivo(em);
    setAberto(true);
  }

  function escolher(o: Opcao<V> | undefined) {
    setAberto(false);
    if (o && o.valor !== valor) aoMudar(o.valor);
  }

  /** Vai para a próxima opção que começa com as letras digitadas. */
  function procurar(letra: string) {
    const agora = Date.now();
    const texto = agora - digitado.current.em < PAUSA_MS ? digitado.current.texto + letra : letra;
    digitado.current = { texto, em: agora };
    const busca = placeKey(texto);
    if (!busca) return;
    // Mesma letra de novo anda para a seguinte; por isso a procura começa depois da atual.
    const inicio = (aberto ? ativo : Math.max(0, posicao)) + (texto.length === 1 ? 1 : 0);
    for (let i = 0; i < opcoes.length; i++) {
      const p = (inicio + i) % opcoes.length;
      if (placeKey(opcoes[p]!.nome).startsWith(busca)) {
        if (aberto) setAtivo(p);
        else abrir(p);
        return;
      }
    }
  }

  function aoTeclar(e: KeyboardEvent) {
    const setas: Record<string, number> = { ArrowDown: ativo + 1, ArrowUp: ativo - 1, Home: 0, End: opcoes.length - 1 };
    const para = setas[e.key];
    if (para !== undefined) {
      e.preventDefault();
      if (aberto) setAtivo(Math.max(0, Math.min(para, opcoes.length - 1)));
      else abrir();
    } else if ((e.key === "Enter" || e.key === " ") && aberto) {
      // Espaço no meio de uma busca por digitação faz parte do nome ("são p").
      if (e.key === " " && digitado.current.texto && Date.now() - digitado.current.em < PAUSA_MS) {
        e.preventDefault();
        procurar(" ");
        return;
      }
      e.preventDefault();
      escolher(opcoes[ativo]);
    } else if (e.key === "Tab" && aberto) {
      escolher(opcoes[ativo]);
    } else if (e.key === "Escape" && aberto) {
      // Fecha a lista, não a janela em volta.
      e.preventDefault();
      e.stopPropagation();
      setAberto(false);
    } else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      procurar(e.key);
    }
  }

  const descricao = [ajuda && `${id}-ajuda`, erro && `${id}-erro`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <button
        ref={campo}
        id={id}
        type="button"
        role="combobox"
        className="seletor"
        aria-haspopup="listbox"
        aria-expanded={aberto}
        aria-controls={aberto ? `${id}-lista` : undefined}
        aria-activedescendant={aberto && opcoes[ativo] ? `${id}-lista-${ativo}` : undefined}
        aria-invalid={erro ? true : undefined}
        aria-describedby={descricao}
        disabled={disabled}
        onClick={() => (aberto ? setAberto(false) : abrir())}
        onKeyDown={aoTeclar}
        onBlur={() => setAberto(false)}
      >
        <span className={escolhida ? undefined : "seletor-vazio"}>{escolhida?.nome ?? placeholder}</span>
        <Icone nome="abrir" tamanho={18} />
      </button>
      {aberto && (
        <ListaOpcoes
          id={`${id}-lista`}
          rotulo={rotulo}
          ancora={campo}
          opcoes={opcoes}
          ativo={ativo}
          valor={valor}
          aoEscolher={escolher}
          aoApontar={setAtivo}
        />
      )}
      {ajuda && (
        <span className="campo-ajuda" id={`${id}-ajuda`}>
          {ajuda}
        </span>
      )}
      {erro && (
        <span className="campo-erro" id={`${id}-erro`}>
          {erro}
        </span>
      )}
    </div>
  );
}
