import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

export interface Opcao<V extends string = string> {
  valor: V;
  nome: string;
  /** Texto menor à direita, ex.: a taxa do bairro. */
  detalhe?: string;
}

const ALTURA_MAXIMA = 280;
/** Espaço entre o campo e a lista, e entre a lista e a borda da tela. */
const FOLGA = 6;

/**
 * Lista que abre junto de um campo (Seletor e SeletorBusca). Fica na camada de cima da página (popover), então
 * não é cortada pela janela nem pelo cartão em volta. Sem espaço embaixo, abre para cima.
 */
export function ListaOpcoes<V extends string>({
  id,
  rotulo,
  ancora,
  opcoes,
  ativo,
  valor,
  aoEscolher,
  aoApontar,
  vazio,
}: {
  id: string;
  rotulo: string;
  ancora: RefObject<HTMLElement | null>;
  opcoes: Opcao<V>[];
  /** Posição da opção em destaque (teclado ou mouse). */
  ativo: number;
  valor: string;
  aoEscolher: (opcao: Opcao<V>) => void;
  aoApontar: (posicao: number) => void;
  vazio?: string;
}) {
  const lista = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const ul = lista.current;
    const campo = ancora.current;
    if (!ul || !campo) return;
    const posicionar = () => {
      const r = campo.getBoundingClientRect();
      // No celular o teclado cobre parte da tela: vale o pedaço que está mesmo à vista.
      const vista = window.visualViewport;
      const topo = vista?.offsetTop ?? 0;
      const embaixo = topo + (vista?.height ?? window.innerHeight) - r.bottom - 2 * FOLGA;
      const emCima = r.top - topo - 2 * FOLGA;
      const paraCima = embaixo < 180 && emCima > embaixo;
      ul.style.left = `${r.left}px`;
      ul.style.width = `${r.width}px`;
      ul.style.maxHeight = `${Math.min(ALTURA_MAXIMA, Math.max(100, paraCima ? emCima : embaixo))}px`;
      ul.style.top = paraCima ? "auto" : `${r.bottom + FOLGA}px`;
      ul.style.bottom = paraCima ? `${window.innerHeight - r.top + FOLGA}px` : "auto";
    };
    posicionar();
    // Navegador antigo sem popover: a lista aparece do mesmo jeito, só não fica acima de uma janela.
    ul.showPopover?.();
    window.addEventListener("scroll", posicionar, true);
    window.addEventListener("resize", posicionar);
    window.visualViewport?.addEventListener("resize", posicionar);
    return () => {
      window.removeEventListener("scroll", posicionar, true);
      window.removeEventListener("resize", posicionar);
      window.visualViewport?.removeEventListener("resize", posicionar);
    };
  }, [ancora]);

  // Mantém a opção em destaque à vista rolando só a lista, nunca a página.
  useEffect(() => {
    const ul = lista.current;
    const li = ul?.children[ativo] as HTMLElement | undefined;
    if (!ul || !li) return;
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop - FOLGA;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight) {
      ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight + FOLGA;
    }
  }, [ativo, opcoes]);

  return (
    <ul ref={lista} id={id} role="listbox" aria-label={rotulo} popover="manual" className="lista-opcoes">
      {opcoes.map((o, i) => (
        <li
          key={o.valor}
          id={`${id}-${i}`}
          role="option"
          aria-selected={o.valor === valor}
          className={i === ativo ? "ativa" : undefined}
          // Segura o foco no campo: sem isto ele perderia o foco e fecharia a lista antes do clique.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => aoEscolher(o)}
          onMouseMove={() => i !== ativo && aoApontar(i)}
        >
          {o.nome}
          {o.detalhe && <span className="lista-detalhe num">{o.detalhe}</span>}
        </li>
      ))}
      {opcoes.length === 0 && (
        <li className="lista-vazia" role="presentation" onMouseDown={(e) => e.preventDefault()}>
          {vazio ?? "Nada para escolher."}
        </li>
      )}
    </ul>
  );
}
