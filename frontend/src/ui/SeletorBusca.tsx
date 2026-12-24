import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { filtrarOpcoes, opcaoIgual } from "@/lib/busca";
import { Icone } from "./Icone";

/**
 * Campo para escolher numa lista longa: abre com todas as opções e filtra enquanto a pessoa digita, sem ligar
 * para acento. Quem usa decide o que fazer com um texto fora da lista (a tela valida ao salvar).
 */
export function SeletorBusca({
  rotulo,
  valor,
  aoMudar,
  opcoes,
  ajuda,
  erro,
  placeholder,
  disabled,
  vazio = "Nada encontrado com esse nome.",
}: {
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  opcoes: string[];
  ajuda?: ReactNode;
  erro?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Mostrado na lista quando nenhuma opção combina com o texto. */
  vazio?: string;
}) {
  const id = useId();
  const [querAberto, setAberto] = useState(false);
  const aberto = querAberto && !disabled && opcoes.length > 0;
  /** Só filtra depois que a pessoa digita: ao abrir com uma opção já escolhida, mostra a lista inteira. */
  const [digitou, setDigitou] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const lista = useRef<HTMLUListElement>(null);

  const visiveis = useMemo(() => (digitou ? filtrarOpcoes(opcoes, valor) : opcoes), [opcoes, valor, digitou]);

  // Mantém a opção ativa à vista rolando só a lista, nunca a página.
  useEffect(() => {
    const ul = lista.current;
    const li = ul?.children[ativo] as HTMLElement | undefined;
    if (!aberto || !ul || !li) return;
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight;
  }, [aberto, ativo, visiveis]);

  function abrir() {
    if (aberto) return;
    setDigitou(false);
    setAtivo(Math.max(0, opcoes.indexOf(opcaoIgual(opcoes, valor) ?? "")));
    setAberto(true);
  }

  function escolher(opcao: string) {
    aoMudar(opcao);
    setAberto(false);
  }

  function aoTeclar(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!aberto) abrir();
      else setAtivo((a) => Math.max(0, Math.min(a + (e.key === "ArrowDown" ? 1 : -1), visiveis.length - 1)));
    } else if (e.key === "Enter" && aberto && visiveis[ativo]) {
      // Escolhe em vez de enviar o formulário.
      e.preventDefault();
      escolher(visiveis[ativo]);
    } else if (e.key === "Escape" && aberto) {
      // Fecha a lista, não a janela em volta.
      e.preventDefault();
      e.stopPropagation();
      setAberto(false);
    }
  }

  const descricao = [ajuda && `${id}-ajuda`, erro && `${id}-erro`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <div className="busca-lista">
        <input
          id={id}
          role="combobox"
          aria-expanded={aberto}
          aria-controls={`${id}-lista`}
          aria-autocomplete="list"
          aria-activedescendant={aberto && visiveis[ativo] ? `${id}-${ativo}` : undefined}
          aria-invalid={erro ? true : undefined}
          aria-describedby={descricao}
          autoComplete="off"
          spellCheck={false}
          value={valor}
          placeholder={placeholder}
          disabled={disabled}
          // Texto selecionado ao entrar: a pessoa digita por cima da opção atual, sem precisar apagar.
          onFocus={(e) => {
            e.currentTarget.select();
            abrir();
          }}
          onClick={(e) => {
            if (!digitou || !aberto) e.currentTarget.select();
            abrir();
          }}
          onKeyDown={aoTeclar}
          onChange={(e) => {
            aoMudar(e.target.value);
            setDigitou(true);
            setAtivo(0);
            setAberto(true);
          }}
          onBlur={() => {
            setAberto(false);
            // Digitou certo sem escolher: fica com a grafia da lista.
            const igual = opcaoIgual(opcoes, valor);
            if (igual && igual !== valor) aoMudar(igual);
          }}
        />
        {opcoes.length > 0 && <Icone nome="abrir" tamanho={18} />}
        <ul ref={lista} id={`${id}-lista`} role="listbox" aria-label={rotulo} hidden={!aberto}>
          {aberto &&
            visiveis.map((o, i) => (
              <li
                key={o}
                id={`${id}-${i}`}
                role="option"
                aria-selected={o === valor}
                className={i === ativo ? "ativa" : undefined}
                // mousedown, não click: o clique tiraria o foco do campo e fecharia a lista antes de escolher.
                onMouseDown={(e) => {
                  e.preventDefault();
                  escolher(o);
                }}
                onMouseMove={() => setAtivo(i)}
              >
                {o}
              </li>
            ))}
          {aberto && visiveis.length === 0 && (
            <li className="busca-vazia" role="presentation">
              {vazio}
            </li>
          )}
        </ul>
      </div>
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
