import { z } from "zod";

// Horário de funcionamento do cardápio online. Balcão e mesas não dependem dele: ali quem lança é a equipe.
// Tudo no fuso de São Paulo, como o resto do sistema.

const DIA = 1440;
const SEMANA = 7 * DIA;
const FUSO = "America/Sao_Paulo";
const NOMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] as const;

/** Um turno. Fechar antes (ou na mesma hora) que abre = passa da meia-noite; 00:00 às 00:00 = o dia inteiro. */
export const shiftSchema = z.object({
  /** 0 = domingo. */
  day: z.number().int().min(0).max(6),
  /** Minutos desde a meia-noite. */
  open: z.number().int().min(0).max(DIA - 1),
  close: z.number().int().min(0).max(DIA - 1),
});
export type Shift = z.infer<typeof shiftSchema>;

const duracao = (t: Shift) => (t.close - t.open + DIA) % DIA || DIA;
const inicio = (t: Shift) => t.day * DIA + t.open;

/** Turno que começa antes de o anterior terminar. Devolve a posição dele na lista. */
function sobreposto(turnos: Shift[]): number {
  return turnos.findIndex((t, i) =>
    turnos.some((outro, j) => {
      if (i === j) return false;
      const depois = (inicio(t) - inicio(outro) + SEMANA) % SEMANA;
      // Começam juntos: aponta só o segundo.
      return depois < duracao(outro) && (depois > 0 || i > j);
    }),
  );
}

/** Vazio = sem horário: recebe pedidos a qualquer hora. */
export const openingHoursSchema = z
  .array(shiftSchema)
  .max(21, "No máximo 3 turnos por dia")
  .superRefine((turnos, ctx) => {
    const i = sobreposto(turnos);
    if (i >= 0) ctx.addIssue({ code: "custom", path: [i], message: "Este turno começa antes de o outro terminar" });
  })
  .transform((turnos) => [...turnos].sort((a, b) => inicio(a) - inicio(b)));

export const openingHoursInputSchema = z.object({ hours: openingHoursSchema });
export type OpeningHoursInput = z.input<typeof openingHoursInputSchema>;

/** 690 vira "11h30"; 660 vira "11h". */
export function formatHour(minutos: number): string {
  const m = minutos % 60;
  return `${Math.floor(minutos / 60)}h${m ? String(m).padStart(2, "0") : ""}`;
}

/** Dia da semana e minuto do dia em São Paulo. */
function relogio(agora: Date): { dia: number; minuto: number } {
  const partes = new Intl.DateTimeFormat("en-US", { timeZone: FUSO, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(agora);
  const de = (tipo: string) => partes.find((p) => p.type === tipo)!.value;
  return { dia: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(de("weekday")), minuto: Number(de("hour")) * 60 + Number(de("minute")) };
}

export interface Opening {
  open: boolean;
  /** "Fechado, abre amanhã às 11h", "Aberto até 22h". null = não há horário cadastrado. */
  label: string | null;
  /** Minutos até fechar (aberto) ou abrir (fechado). null = sem horário. */
  minutesLeft: number | null;
}

/** Está recebendo pedidos agora? A tela e a API usam a mesma conta. */
export function openingAt(turnos: Shift[], agora: Date): Opening {
  if (!turnos.length) return { open: true, label: null, minutesLeft: null };
  const { dia, minuto } = relogio(agora);
  const aqui = dia * DIA + minuto;
  const atual = turnos.find((t) => (aqui - inicio(t) + SEMANA) % SEMANA < duracao(t));
  if (atual) {
    // Emenda turnos colados (segunda o dia todo, terça o dia todo): "até" é quando fecha de verdade.
    let fim = inicio(atual) + duracao(atual);
    for (let n = 0; n < turnos.length; n++) {
      const proximo = turnos.find((t) => inicio(t) === fim % SEMANA);
      if (!proximo) break;
      fim += duracao(proximo);
    }
    const falta = (((fim - aqui) % SEMANA) + SEMANA) % SEMANA || SEMANA;
    const semParar = fim - inicio(atual) >= SEMANA;
    return semParar ? { open: true, label: "Aberto 24 horas", minutesLeft: null } : { open: true, label: `Aberto até ${formatHour(fim % DIA)}`, minutesLeft: falta };
  }
  const espera = (t: Shift) => (inicio(t) - aqui + SEMANA) % SEMANA;
  const proximo = turnos.reduce((a, b) => (espera(b) < espera(a) ? b : a));
  const dias = Math.floor((minuto + espera(proximo)) / DIA);
  const quando = dias === 0 ? "" : dias === 1 ? "amanhã " : `${NOMES[proximo.day]} `;
  return { open: false, label: `Fechado, abre ${quando}às ${formatHour(proximo.open)}`, minutesLeft: espera(proximo) };
}
