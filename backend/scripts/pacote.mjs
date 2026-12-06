// Monta o pacote para hospedagem cPanel (Setup Node.js App), sem SSH e sem npm install no servidor:
//   publicar/mesaflow/app.js   API inteira num arquivo só (CommonJS, Node 24)
//   publicar/mesaflow/site/    build do Vite, servido pela própria API
//   publicar/mesaflow.zip      os dois juntos, para enviar pelo Gerenciador de Arquivos e extrair
// Rode na raiz: npm run pacote (faz o build antes).
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const saida = join(raiz, "publicar", "mesaflow");
const zip = join(raiz, "publicar", "mesaflow.zip");

rmSync(join(raiz, "publicar"), { recursive: true, force: true });
mkdirSync(saida, { recursive: true });

// Empacota a saída do tsc (dist/), não o .ts: o esbuild não gera os metadados de
// decorators que a injeção de dependência do Nest usa; o tsc já gerou.
await build({
  entryPoints: [join(raiz, "backend", "dist", "main.js")],
  outfile: join(saida, "app.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  legalComments: "none",
  logLevel: "warning",
  // Pacotes opcionais que o Nest só carrega se estiverem instalados. Não usamos nenhum.
  external: [
    "@nestjs/microservices",
    "@nestjs/microservices/*",
    "@nestjs/websockets",
    "@nestjs/websockets/*",
    "class-validator",
    "class-transformer",
    "class-transformer/*",
    "@fastify/static",
  ],
});

// Sem isto o app.js herdaria um "type": "module" de alguma pasta acima e quebraria.
writeFileSync(join(saida, "package.json"), JSON.stringify({ name: "mesaflow", private: true, type: "commonjs" }, null, 2) + "\n");

const site = join(raiz, "frontend", "dist");
if (!existsSync(join(site, "index.html"))) throw new Error("Falta o build do front (frontend/dist). Rode npm run build.");
cpSync(site, join(saida, "site"), { recursive: true });

// bsdtar (tar.exe do Windows 10+) gera zip com -a. Caminhos relativos: o tar do Git Bash
// confunde "C:" com nome de servidor remoto.
const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "bsdtar";
execFileSync(tar, ["-a", "-c", "-f", "mesaflow.zip", "mesaflow"], { cwd: join(raiz, "publicar") });
console.log(`Pacote pronto: ${zip}`);
