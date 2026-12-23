# Publicar na Napoleon (cPanel, Setup Node.js App)

A versão de demonstração roda como uma única aplicação Node, que entrega o site (build do Vite) e a API em `/api`. O banco, o login e as fotos continuam no Supabase por enquanto. A Napoleon só oferece MySQL (MariaDB), e o MesaFlow usa PostgreSQL; por isso o banco fica no Supabase.

A Napoleon não tem SSH. Todo envio de arquivo passa pelo Gerenciador de Arquivos do cPanel.

## 1. Gerar o pacote (neste PC)

```
npm run pacote
```

O comando roda o build completo e cria `publicar/mesaflow.zip`, com:

- `mesaflow/app.js`: a API inteira num arquivo só. Não precisa de `npm install` no servidor.
- `mesaflow/package.json`: marca o `app.js` como CommonJS.
- `mesaflow/site/`: o site, entregue pelo próprio `app.js`.

A pasta `publicar/` está no `.gitignore`.

## 2. Criar o subdomínio

No cPanel, em **Domínios**, crie um subdomínio, por exemplo `mesaflow.prismelstudio.com.br`. Ative o SSL dele (AutoSSL). A demonstração precisa de HTTPS para o navegador aceitar o login.

## 3. Enviar os arquivos

1. No Gerenciador de Arquivos, abra `/home/<usuário>/`.
2. Envie o `mesaflow.zip` e use **Extrair**. Isso cria `/home/<usuário>/mesaflow/`.
3. Para atualizar depois, extraia de novo por cima: o `app.js` e o `site/` são substituídos. Antes, apague a pasta `site/assets/` antiga, para não acumular arquivos velhos.

## 4. Criar a aplicação Node

Em **Setup Node.js App**, clique em **Create Application** e preencha:

- **Node.js version**: 24 (no mínimo 22).
- **Application mode**: Production.
- **Application root**: `mesaflow`.
- **Application URL**: o subdomínio do passo 2.
- **Application startup file**: `app.js`.

Em **Environment variables**, cadastre os valores do `.env` local. Digite você mesmo; nunca faça commit desses valores nem os compartilhe.

| Variável | Valor |
|---|---|
| `DATABASE_URL` | igual ao `.env` (pooler do Supabase) |
| `SUPABASE_URL` | igual ao `.env` |
| `SUPABASE_PUBLISHABLE_KEY` | igual ao `.env` |
| `SUPABASE_SECRET_KEY` | igual ao `.env` |
| `FRONTEND_URL` | `https://<subdomínio>` |
| `TRUST_PROXY` | `1` |
| `BACKUP_DIR` | `/home/<usuário>/backups-mesaflow` (liga o backup diário, veja `docs/BACKUP.md`) |

Não cadastre `PORT`: o Passenger define sozinho. Salve e clique em **Restart**.

## 5. Conferir

Faça as conferências nesta ordem:

1. Abra `https://<subdomínio>/api/health`.
   - `"database":"ok"` quer dizer que a API alcança o Supabase.
   - `"down"` quer dizer uma de duas coisas. Ou o projeto do Supabase está pausado (restaure no painel do Supabase), ou a Napoleon bloqueia conexões de saída na porta 5432. No segundo caso, peça ao suporte para liberar TCP de saída para `aws-1-sa-east-1.pooler.supabase.com` na porta 5432.
2. Abra `https://<subdomínio>/`. A página inicial deve carregar com os planos.
3. Abra `https://<subdomínio>/admin` e entre como admin.

## Observações

- **Banco pausado:** o plano gratuito do Supabase pausa o projeto depois de cerca de uma semana sem uso. Com o projeto pausado, toda página que depende do banco falha.
- **Erros:** se a aplicação não subir, veja o arquivo `stderr.log` na pasta da aplicação (o Passenger grava ali). Depois use **Restart** no Setup Node.js App.
