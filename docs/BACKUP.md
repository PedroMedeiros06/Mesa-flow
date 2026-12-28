# Backup diário e aviso de queda

O plano gratuito do Supabase não tem backup e pausa o projeto depois de uma semana sem uso. Estas duas peças cobrem isso até a assinatura do plano Pro.

## Backup diário

O próprio app faz o backup, sem Cron. Ele liga quando existe a variável `BACKUP_DIR`.

- **Quando:** uma vez por dia, a partir das 4h de São Paulo. O app confere ao iniciar, de hora em hora e a cada `/api/health`. Se a hospedagem encerrar o processo parado, a próxima visita (ou o Vigia, abaixo) o acorda.
- **O que entra:** todas as tabelas do schema `app`, os logins (`auth.users` e `auth.identities`) e as fotos do cardápio (subpasta `fotos/`, só as novas).
- **Quantos ficam:** os 14 últimos dias. As fotos copiadas não são apagadas.
- **Garantias:** o arquivo só recebe o nome final depois de relido por inteiro. Com mais de um processo, só um faz o backup.

**O arquivo contém dados pessoais** (CPF, telefone, hash de senha). Nunca o coloque na pasta do site, no Git ou em link público.

### Ligar na Napoleon

1. Publique o pacote novo (`docs/PUBLICAR-NAPOLEON.md`).
2. No Setup Node.js App, crie a variável `BACKUP_DIR` com `/home/<usuário>/backups-mesaflow`. Essa pasta fica fora do site; o app a cria sozinho.
3. Reinicie a aplicação e abra `/api/health` duas vezes, com um minuto de intervalo. O campo `backup` deve passar para `"ok"`.
4. De vez em quando, baixe o arquivo mais novo para outro lugar. O backup na Napoleon protege de um problema no Supabase, não de perder a Napoleon.

### Conferir um arquivo

```
npm run backup:conferir -w @mesaflow/backend -- "C:\caminho\mesaflow-2026-12-23.jsonl.gz"
```

### Restaurar

A restauração só aceita um banco novo e vazio, e roda numa transação: se algo falhar, nada muda.

1. Crie outro projeto no Supabase.
2. Aplique as migrações nele: `npm run db:migrate -w @mesaflow/backend`, com `DATABASE_URL` apontando para o projeto novo.
3. No `.env`, volte `DATABASE_URL` ao valor anterior e coloque o endereço do projeto novo em `RESTORE_DATABASE_URL`.
4. Rode `npm run backup:restaurar -w @mesaflow/backend -- "C:\caminho\arquivo.jsonl.gz"`.
5. Crie o bucket (`npm run storage:setup -w @mesaflow/backend`) e envie as pastas de `fotos/` para o bucket `cardapio`, pelo painel do Supabase.
6. Troque as variáveis da aplicação para o projeto novo. As senhas continuam valendo; quem estava conectado precisa entrar de novo.

A restauração foi testada em banco local. Ainda falta um ensaio num projeto Supabase novo; faça antes do primeiro cliente pagante.

## Vigia: aviso de queda

O workflow `.github/workflows/vigia.yml` roda no GitHub, fora da Napoleon, e confere `/api/health` a cada 30 minutos, com três tentativas.

- **Caiu:** abre uma issue atribuída ao dono do repositório, e o GitHub manda e-mail. Não repete enquanto a issue estiver aberta.
- **Voltou:** comenta e fecha a issue.
- **Motivos:** site sem resposta, site com erro, banco fora do ar ou mais de 36 horas sem backup.

Limites:

- O agendamento do GitHub pode atrasar. É um aviso, não um monitor de segundos.
- Em repositório público, o GitHub desliga o agendamento depois de 60 dias sem atividade no repositório. Para religar: aba Actions > Vigia > Enable workflow.
- Se o endereço do site mudar, troque `HEALTH_URL` no workflow.
- "O site não respondeu" pode ser a rede entre o GitHub e a hospedagem, e não o site: a conexão nem chega a abrir. Confira pelo celular antes de se preocupar.

## Site que falha na primeira visita depois de parado

A hospedagem congela o app sem visitas, e as conexões com o banco morrem nesse tempo. Até 28/12/2026, a primeira visita depois disso recebia erro. Agora `backend/src/db/conexao.ts` confere a conexão quando a última consulta tem mais de 5 segundos, descarta as mortas e tenta de novo antes de atender. Fora deste PC, a conexão com o banco exige criptografia.

O pooler do Supabase grátis aceita 15 conexões somando tudo, e cada processo usa até 4. Não troque para a porta 6543 (modo transação): o driver envia consultas em sequência na mesma conexão, e nesse modo os resultados podem se misturar.
