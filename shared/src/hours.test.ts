import { describe, expect, it } from "vitest";
import { formatHour, openingAt, openingHoursSchema, type Shift } from "./hours.js";

const t = (day: number, open: number, close: number): Shift => ({ day, open: open * 60, close: close * 60 });
// 2026-12-28 é segunda-feira. São Paulo = UTC-3.
const em = (dia: number, hora: string) => new Date(`2026-12-${28 + dia - 1}T${hora}:00-03:00`);
const diz = (turnos: Shift[], quando: Date) => openingAt(turnos, quando).label;

describe("horário de funcionamento", () => {
  it("sem horário cadastrado, sempre aberto", () => {
    expect(openingAt([], new Date())).toEqual({ open: true, label: null, minutesLeft: null });
  });

  it("abre e fecha no minuto certo, e diz quando abre", () => {
    const almoco = [1, 2, 3].map((d) => t(d, 11, 15));
    expect(diz(almoco, em(1, "10:59"))).toBe("Fechado, abre às 11h");
    expect(openingAt(almoco, em(1, "11:00"))).toEqual({ open: true, label: "Aberto até 15h", minutesLeft: 240 });
    expect(openingAt(almoco, em(1, "14:59")).minutesLeft).toBe(1);
    expect(diz(almoco, em(1, "15:00"))).toBe("Fechado, abre amanhã às 11h");
    expect(diz(almoco, em(3, "20:00"))).toBe("Fechado, abre segunda às 11h");
  });

  it("dois turnos no mesmo dia", () => {
    expect(diz([t(1, 11, 15), t(1, 18, 23)], em(1, "16:00"))).toBe("Fechado, abre às 18h");
  });

  it("turno que passa da meia-noite, inclusive de sábado para domingo", () => {
    const noite = [t(6, 18, 2)];
    expect(diz(noite, new Date("2026-12-27T01:30:00-03:00"))).toBe("Aberto até 2h");
    expect(openingAt(noite, new Date("2026-12-27T02:00:00-03:00")).open).toBe(false);
    expect(diz([t(1, 18, 0)], em(1, "23:59"))).toBe("Aberto até 0h");
  });

  it("dia inteiro, dias emendados e 24 horas", () => {
    expect(diz([t(1, 0, 0), t(2, 0, 0)], em(1, "12:00"))).toBe("Aberto até 0h");
    expect(openingAt([t(1, 0, 0), t(2, 0, 0)], em(1, "12:00")).minutesLeft).toBe(36 * 60);
    expect(diz([0, 1, 2, 3, 4, 5, 6].map((d) => t(d, 0, 0)), em(4, "03:00"))).toBe("Aberto 24 horas");
  });

  it("recusa turnos que se sobrepõem, ordena o resto", () => {
    const erro = (turnos: Shift[]) => openingHoursSchema.safeParse(turnos).error?.issues[0]?.path;
    expect(erro([t(1, 11, 15), t(1, 14, 20)])).toEqual([1]);
    expect(erro([t(1, 11, 15), t(1, 11, 15)])).toEqual([1]);
    expect(erro([t(0, 0, 3), t(6, 18, 2)])).toEqual([0]);
    expect(erro([t(1, 11, 15), t(1, 15, 20)])).toBeUndefined();
    expect(openingHoursSchema.parse([t(2, 11, 15), t(1, 11, 15)]).map((x) => x.day)).toEqual([1, 2]);
  });

  it("escreve a hora como se fala", () => {
    expect([formatHour(660), formatHour(690), formatHour(0), formatHour(545)]).toEqual(["11h", "11h30", "0h", "9h05"]);
  });
});
