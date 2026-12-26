import type { Shift } from "@mesaflow/shared";

/** Um turno na tela: horas como o campo de hora do navegador usa ("11:30"). */
export interface TurnoForm {
  chave: string;
  dia: number;
  abre: string;
  fecha: string;
}

let chaves = 0;
const novaChave = () => `t${++chaves}`;

const paraHora = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const paraMinutos = (hora: string) => {
  const [, h, m] = /^(\d{2}):(\d{2})/.exec(hora) ?? [];
  return h && m ? Number(h) * 60 + Number(m) : null;
};

export const deTurnos = (turnos: Shift[]): TurnoForm[] =>
  turnos.map((t) => ({ chave: novaChave(), dia: t.day, abre: paraHora(t.open), fecha: paraHora(t.close) }));

/** Turnos para a API, na mesma ordem da tela, e o que falta preencher por chave. */
export function paraTurnos(lista: TurnoForm[]): { turnos: Shift[]; erros: Record<string, string> } {
  const erros: Record<string, string> = {};
  const turnos = lista.map((t) => {
    const open = paraMinutos(t.abre);
    const close = paraMinutos(t.fecha);
    if (open === null || close === null) erros[t.chave] = "Informe a hora de abrir e de fechar";
    return { day: t.dia, open: open ?? 0, close: close ?? 0 };
  });
  return { turnos, erros };
}

/** Dia recém-marcado começa com o horário de um dia já preenchido, que costuma ser o mesmo. */
export function turnoNovo(dia: number, lista: TurnoForm[]): TurnoForm {
  const modelo = lista.find((t) => t.abre && t.fecha);
  return { chave: novaChave(), dia, abre: modelo?.abre ?? "11:00", fecha: modelo?.fecha ?? "22:00" };
}

export function copiarDia(lista: TurnoForm[], dia: number): TurnoForm[] {
  const modelo = lista.filter((t) => t.dia === dia);
  return [0, 1, 2, 3, 4, 5, 6].flatMap((d) => (d === dia ? modelo : modelo.map((t) => ({ ...t, chave: novaChave(), dia: d }))));
}
