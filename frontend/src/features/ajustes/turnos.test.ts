import { describe, expect, it } from "vitest";
import { copiarDia, deTurnos, paraTurnos, turnoNovo } from "./turnos";

describe("turnos na tela", () => {
  it("vai e volta sem mudar, inclusive meia-noite", () => {
    const turnos = [{ day: 1, open: 690, close: 0 }, { day: 6, open: 1080, close: 125 }];
    expect(deTurnos(turnos).map((t) => [t.abre, t.fecha])).toEqual([["11:30", "00:00"], ["18:00", "02:05"]]);
    expect(paraTurnos(deTurnos(turnos))).toEqual({ turnos, erros: {} });
  });
  it("aponta o turno sem hora", () => {
    const vazio = { ...turnoNovo(1, []), fecha: "" };
    expect(Object.keys(paraTurnos([vazio]).erros)).toEqual([vazio.chave]);
  });
  it("copia todos os turnos do dia e troca os dos outros", () => {
    const l = deTurnos([{ day: 1, open: 660, close: 900 }, { day: 1, open: 1080, close: 1380 }, { day: 3, open: 0, close: 60 }]);
    const r = copiarDia(l, 1);
    expect(r).toHaveLength(14);
    expect(r.filter((t) => t.dia === 3).map((t) => t.abre)).toEqual(["11:00", "18:00"]);
    expect(new Set(r.map((t) => t.chave)).size).toBe(14);
  });
});
