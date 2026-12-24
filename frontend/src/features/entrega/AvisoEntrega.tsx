import { useEffect, useState } from "react";
import { Link } from "react-router";
import { can } from "@mesaflow/shared";
import { useSessao } from "@/lib/useSessao";
import { Botao, classeBotao } from "@/ui/componentes";
import { Icone } from "@/ui/Icone";
import { apiEntrega } from "./api";
import "./entrega.css";

/**
 * Aviso no Início enquanto o restaurante não tem nenhuma taxa de entrega. Só para quem cuida dos dados do
 * restaurante. Quem não trabalha com entrega dispensa o aviso, e ele não volta.
 */
export function AvisoEntrega() {
  const perfil = useSessao("membro")?.profile;
  const pode =
    !!perfil && perfil.company.modules.storefront && can(perfil.member.role, perfil.member.permissions, "company.manage");
  const [estado, setEstado] = useState<"nada" | "falta" | "salvando" | "dispensado">("nada");

  useEffect(() => {
    if (!pode) return;
    let vivo = true;
    apiEntrega.ler().then(
      (d) => vivo && setEstado(d.enabled && d.areas.length === 0 ? "falta" : "nada"),
      () => undefined, // sem conexão: sem aviso, tenta de novo quando o Início abrir
    );
    return () => {
      vivo = false;
    };
  }, [pode]);

  if (estado === "nada") return null;
  if (estado === "dispensado") {
    return (
      <p className="aviso-entrega" role="status">
        <Icone nome="check" tamanho={20} />
        <span>Certo, só retirada no local. Se mudar de ideia, ligue a entrega em Ajustes.</span>
      </p>
    );
  }
  return (
    <section className="aviso-entrega" aria-label="Entrega sem taxas cadastradas">
      <Icone nome="entrega" tamanho={24} />
      <div>
        <p>
          <strong>Quer trabalhar com entrega? Falta cadastrar as taxas.</strong> Enquanto nenhum bairro tiver taxa, o
          cardápio online avisa o cliente que o restaurante trabalha apenas com retirada no local.
        </p>
        <div className="aviso-entrega-acoes">
          <Link className={classeBotao("primario", { pequeno: true })} to="/app/ajustes?aba=entrega">
            Cadastrar taxas
          </Link>
          <Botao
            pequeno
            variante="claro"
            carregando={estado === "salvando"}
            textoCarregando="Salvando..."
            onClick={() => {
              setEstado("salvando");
              apiEntrega.ligar(false).then(
                () => setEstado("dispensado"),
                () => setEstado("falta"),
              );
            }}
          >
            Não trabalho com entrega
          </Botao>
        </div>
      </div>
    </section>
  );
}
