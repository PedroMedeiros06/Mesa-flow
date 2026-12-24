import { describe, expect, it } from "vitest";
import { filtrarOpcoes, opcaoIgual } from "./busca";

const cidades = ["Águas de São Pedro", "Santos", "São Paulo", "São Pedro", "Santa Bárbara d'Oeste"];

describe("busca em lista", () => {
  it("ignora acento e põe na frente as que começam com o texto", () => {
    expect(filtrarOpcoes(cidades, "sao p")).toEqual(["São Paulo", "São Pedro", "Águas de São Pedro"]);
    expect(filtrarOpcoes(cidades, "  ")).toEqual(cidades);
    expect(filtrarOpcoes(cidades, "xyz")).toEqual([]);
  });

  it("acha a opção igual, com a grafia certa", () => {
    expect(opcaoIgual(cidades, "SAO PAULO")).toBe("São Paulo");
    expect(opcaoIgual(cidades, "santa barbara d oeste")).toBe("Santa Bárbara d'Oeste");
    expect(opcaoIgual(cidades, "São")).toBeUndefined();
    expect(opcaoIgual(cidades, "")).toBeUndefined();
  });
});
