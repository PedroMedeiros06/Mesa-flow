import { connect, Socket } from "node:net";
import { sql, type SQL } from "drizzle-orm";
import postgres from "postgres";

// A hospedagem congela o app parado. Quando ele acorda, as conexões antigas com o banco já morreram do outro
// lado, às vezes em silêncio: a primeira visita recebia um erro ou ficava pendurada. Aqui o app confere a
// conexão antes de atender quem chega depois de uma pausa, e joga fora as que não respondem.

const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface OpcoesConexao {
  /** Conexões por processo. O pooler do Supabase grátis aceita 15 somando todos (site, localhost, scripts). */
  max?: number;
  /** Segundos até devolver uma conexão parada. */
  ociosa?: number;
  /** Quanto esperar o banco responder antes de dar a conexão por morta. */
  limiteMs?: number;
  /** Sem consultas há mais tempo que isto, confere antes de atender. */
  folgaMs?: number;
}

export interface Conexao {
  cliente: postgres.Sql;
  /** Volta quando o banco está respondendo; lança o último erro se não conseguir em algumas tentativas. */
  pronta(consultar: (q: SQL) => PromiseLike<unknown>): Promise<void>;
}

const local = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

export function abrirConexao(url: string, { max = 4, ociosa = 20, limiteMs = 4000, folgaMs = 5000 }: OpcoesConexao = {}): Conexao {
  const abertos = new Set<Socket>();

  /** Uma tentativa de TCP, com limite próprio. */
  function tentar(host: string, port: number): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const s = connect({ host, port });
      const relogio = setTimeout(() => s.destroy(new Error(`O banco não aceitou a conexão em ${limiteMs} ms.`)), limiteMs);
      s.once("connect", () => {
        clearTimeout(relogio);
        s.removeAllListeners("error");
        resolve(s);
      });
      s.once("error", (erro) => {
        clearTimeout(relogio);
        reject(erro);
      });
    });
  }

  /** O driver chama para cada conexão nova. Uma recusa passageira não chega a quem está usando o site. */
  async function socket({ host, port }: { host: string[]; port: number[] }): Promise<Socket> {
    let erro: unknown;
    for (const pausa of [0, 200, 600]) {
      if (pausa) await espera(pausa);
      try {
        const s = await tentar(host[0]!, port[0]!);
        for (const velho of abertos) if (velho.destroyed) abertos.delete(velho);
        abertos.add(s);
        // O driver lê isto para conferir o nome no TLS.
        return Object.assign(s, { host: host[0]! });
      } catch (e) {
        erro = e;
      }
    }
    // Se esta função lançasse, o driver perderia a vaga para sempre. Um socket que falha logo a devolve.
    const falho = new Socket();
    setImmediate(() => falho.destroy(erro as Error));
    return falho;
  }

  const opcoes = {
    max,
    idle_timeout: ociosa,
    connect_timeout: 15,
    prepare: false,
    // Sem isto a espera entre tentativas cresce até 20 s, e o site demora a voltar depois que o banco volta.
    backoff: () => 0.2,
    onnotice: () => {},
    // Fora deste computador, só com criptografia.
    ssl: local(new URL(url).hostname) ? false : ("require" as const),
    socket,
  };
  const cliente = postgres(url, opcoes as postgres.Options<Record<string, never>>);

  let ultimaVez = 0;
  let conferindo: Promise<void> | null = null;

  async function conferir(consultar: (q: SQL) => PromiseLike<unknown>): Promise<void> {
    let erro: unknown;
    for (const pausa of [0, 250, 750, 1500]) {
      if (pausa) await espera(pausa);
      let relogio: NodeJS.Timeout | undefined;
      try {
        const limite = new Promise<never>((_, reject) => {
          relogio = setTimeout(() => reject(new Error(`O banco não respondeu em ${limiteMs} ms.`)), limiteMs);
        });
        await Promise.race([Promise.resolve(consultar(sql`select 1`)), limite]);
        ultimaVez = Date.now();
        return;
      } catch (e) {
        erro = e;
        // Se uma morreu, as outras da mesma época também: começa de novo com todas.
        for (const s of abertos) s.destroy();
        abertos.clear();
      } finally {
        clearTimeout(relogio);
      }
    }
    throw erro;
  }

  return {
    cliente,
    async pronta(consultar) {
      if (Date.now() - ultimaVez < folgaMs) return;
      // Várias visitas juntas esperam a mesma conferência.
      conferindo ??= conferir(consultar).finally(() => {
        conferindo = null;
      });
      await conferindo;
    },
  };
}
