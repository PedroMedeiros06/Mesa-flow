import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { filtrarOpcoes, opcaoIgual } from "@/lib/busca";
import { Icone } from "./Icone";
import { ListaOpcoes } from "./ListaOpcoes";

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
  detalhe,
  vazio = "Nada encontrado com esse nome.",
  livre,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  opcoes: string[];
  ajuda?: ReactNode;
  erro?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Texto menor à direita de cada opção. */
  detalhe?: (opcao: string) => string | undefined;
  /** Mostrado na lista quando nenhuma opção combina com o texto. */
  vazio?: string;
  /** Aceita qualquer texto; a lista é só sugestão. */
  livre?: boolean;
}) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [querAberto, setAberto] = useState(false);
  /** Só filtra depois que a pessoa digita: ao abrir com uma opção já escolhida, mostra a lista inteira. */
  const [digitou, setDigitou] = useState(false);
  const [ativo, setAtivo] = useState(0);

  const visiveis = useMemo(
    () => (digitou ? filtrarOpcoes(opcoes, valor) : opcoes).map((nome) => ({ valor: nome, nome, detalhe: detalhe?.(nome) })),
    [opcoes, valor, digitou, detalhe],
  );
  const aberto = querAberto && !disabled && opcoes.length > 0 && !(livre && visiveis.length === 0);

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
      escolher(visiveis[ativo].valor);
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
          ref={campo}
          id={id}
          role="combobox"
          aria-expanded={aberto}
          aria-controls={aberto ? `${id}-lista` : undefined}
          aria-autocomplete="list"
          aria-activedescendant={aberto && visiveis[ativo] ? `${id}-lista-${ativo}` : undefined}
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
      </div>
      {aberto && (
        <ListaOpcoes
          id={`${id}-lista`}
          rotulo={rotulo}
          ancora={campo}
          opcoes={visiveis}
          ativo={ativo}
          valor={valor}
          aoEscolher={(o) => escolher(o.valor)}
          aoApontar={setAtivo}
          vazio={vazio}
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
