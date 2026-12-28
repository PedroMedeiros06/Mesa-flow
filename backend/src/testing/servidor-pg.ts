import { createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";

// Um Postgres de verdade (PGlite) atrás de uma porta, para simular o que a rede e o pooler fazem de errado.

const ok = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]); // AuthenticationOk + ReadyForQuery

function erro(codigo: string, mensagem: string): Buffer {
  const corpo = Buffer.from(`SFATAL\0VFATAL\0C${codigo}\0M${mensagem}\0\0`);
  const cabeca = Buffer.alloc(5);
  cabeca.write("E");
  cabeca.writeInt32BE(corpo.length + 4, 1);
  return Buffer.concat([cabeca, corpo]);
}

export class ServidorPg {
  /** Quantas das próximas conexões recusar: na rede, ou com o "max clients" do pooler. */
  recusar = 0;
  lotado = 0;
  conexoes = 0;
  private readonly vivos = new Set<Socket>();
  private readonly mortos = new WeakMap<Socket, "mudo" | "avisa">();
  private fila: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly pg: PGlite,
    private readonly servidor: Server,
  ) {}

  static async abrir(): Promise<ServidorPg> {
    const servidor = createServer();
    const s = new ServidorPg(await PGlite.create(), servidor);
    servidor.on("connection", (c) => s.receber(c));
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    return s;
  }

  get url(): string {
    return `postgres://u:s@127.0.0.1:${(this.servidor.address() as AddressInfo).port}/postgres`;
  }

  /** As conexões de agora morrem. "mudo": nunca mais respondem. "avisa": caem quando chega a próxima consulta. */
  matar(jeito: "mudo" | "avisa"): number {
    for (const c of this.vivos) this.mortos.set(c, jeito);
    return this.vivos.size;
  }

  async fechar(): Promise<void> {
    for (const c of this.vivos) c.destroy();
    await new Promise((r) => this.servidor.close(r));
    await this.pg.close();
  }

  private receber(c: Socket): void {
    this.conexoes++;
    c.on("error", () => {});
    let soltar: (() => void) | null = null;
    c.on("close", () => {
      this.vivos.delete(c);
      soltar?.();
    });
    if (this.recusar > 0) {
      this.recusar--;
      return void c.resetAndDestroy();
    }
    this.vivos.add(c);
    let iniciou = false;
    c.on("data", (dados: Buffer) => {
      const morto = this.mortos.get(c);
      if (morto === "avisa") c.resetAndDestroy();
      if (morto) return;
      if (!iniciou) {
        iniciou = true;
        if (this.lotado > 0) {
          this.lotado--;
          return void c.end(erro("XX000", "MaxClientsInSessionMode: max clients reached"));
        }
        return void c.write(ok);
      }
      if (dados[0] === 0x58) return void c.end();
      // Uma conexão por vez, do primeiro pedaço até o ReadyForQuery: o PGlite tem uma sessão só.
      const vez = soltar ? Promise.resolve() : this.fila;
      if (!soltar) this.fila = new Promise<void>((r) => (soltar = r));
      void vez.then(async () => {
        const res = Buffer.from(await this.pg.execProtocolRaw(new Uint8Array(dados)));
        if (!c.destroyed) c.write(res);
        if (c.destroyed || res.subarray(-6, -4).equals(Buffer.from([0x5a, 0]))) {
          soltar?.();
          soltar = null;
        }
      });
    });
  }
}
