import "reflect-metadata";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module.js";
import { configureApp } from "./configure-app.js";
import { BANCO_PRONTO, type BancoPronto } from "./db/database.module.js";

async function iniciar(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Atrás de um proxy (Render, Railway, Nginx, Passenger), o IP do cliente vem no X-Forwarded-For.
  // Sem isto o limite de pedidos da vitrine veria todo mundo com o IP do proxy.
  if (process.env.TRUST_PROXY) {
    app.set("trust proxy", Number(process.env.TRUST_PROXY) || true);
  }
  conferirBanco(app);
  configureApp(app);
  servirSite(app);

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`MesaFlow API em http://localhost:${port}/api`);
}

/** Antes de cada chamada da API: depois de uma pausa, troca as conexões que morreram enquanto o app estava parado. */
function conferirBanco(app: NestExpressApplication): void {
  const pronto = app.get<BancoPronto>(BANCO_PRONTO);
  if (!pronto) return;
  app.use("/api", (req: Request, res: Response, next: NextFunction) => {
    pronto().then(
      () => next(),
      () => {
        // O /health responde mesmo sem banco: é ele que avisa.
        if (req.path === "/health") return next();
        res.status(503).json({ statusCode: 503, message: "O sistema está sem acesso ao banco de dados. Tente de novo em instantes." });
      },
    );
  });
}

/**
 * Hospedagem com um processo só (ex.: Napoleon, Setup Node.js App): a mesma aplicação entrega
 * o site (build do Vite) e a API. Só liga quando existe a pasta do site, definida em SITE_DIR
 * ou "site" na pasta onde a aplicação roda. Em desenvolvimento o Vite continua servindo o front.
 */
function servirSite(app: NestExpressApplication): void {
  const pasta = process.env.SITE_DIR ?? join(process.cwd(), "site");
  const indice = join(pasta, "index.html");
  if (!existsSync(indice)) return;
  app.useStaticAssets(pasta, { index: false, maxAge: "1h" });
  // Rotas do React (/painel, /admin, /m/...): qualquer GET fora de /api recebe o index.html.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next();
    res.sendFile(indice);
  });
  console.log(`Site servido de ${pasta}`);
}

void iniciar();
