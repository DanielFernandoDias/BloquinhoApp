# BloquinhoApp

Aplicação online para a operação de prestação de serviços de refrigeração. O frontend React/Vite e a API Node.js/Express ficam no mesmo repositório; o PostgreSQL é acessado somente pelo servidor.

O backend implementa sessões opacas em cookie `HttpOnly`, CSRF, Argon2id, ativação por convite, recuperação de senha, MFA obrigatório para administradores, vínculos usuário–empresa e isolamento de clientes, peças, OS, recebimentos, despesas, garantias, configurações e importações. O navegador não recebe credenciais do banco e não usa `localStorage` como alternativa de gravação.

## Pré-requisitos

- Node.js 24 LTS.
- PostgreSQL em execução.
- Dois bancos separados: desenvolvimento e teste.
- Usuários limitados da aplicação e usuários proprietários exclusivos para migrations. Não use o superusuário `postgres` para iniciar a API.

O PostgreSQL desta máquina responde em `127.0.0.1:5432`, mas o checkout não contém credenciais. Siga [Banco, segurança e operação](docs/BANCO-E-OPERACAO.md) para criar os bancos dedicados, preencher o `.env` local e executar as migrations sem enviar senhas pelo chat ou colocá-las no Git.

## Desenvolvimento

Depois de configurar o banco e o `.env`:

```powershell
npm install
npm run migrate
npm run dev
```

O Vite abre normalmente em `http://localhost:5173` e encaminha `/api` para `http://127.0.0.1:3000`. Em produção, `npm run build` gera `dist/` e o Express serve frontend e API na mesma origem.

Comandos principais:

```powershell
npm run migrate:status
npm run admin:bootstrap -- --nome "Nome explícito" --email "email@exemplo.com"
npm test
npm run test:integration
npm run build
npm audit
```

A suíte de integração exige `TEST_DATABASE_URL`, `TEST_MIGRATIONS_DATABASE_URL` e `TEST_DATABASE_APP_ROLE` configuradas para o banco exclusivo de teste. Variáveis ausentes ou destino incompatível interrompem a suíte antes das migrations, sem ignorar os testes PostgreSQL. Nunca aponte essas variáveis para desenvolvimento ou produção.

## Estrutura

- `server/migrations/`: schema versionado, restrições compostas por empresa e privilégios do papel da aplicação.
- `server/routes/`: autenticação, administração, operação e importação.
- `server/services/`: sessões, limites persistentes, e-mail, auditoria e regras financeiras.
- `server/importacao/`: validação, migração explícita e persistência transacional de backups legados.
- `src/lib/api.js`: cliente HTTP com cookies, CSRF e erros de rede.
- `src/lib/remote-store.js`: cache somente em memória sobre a API, limpo no logout, expiração e troca de empresa.
- `server/tests/`: testes unitários e integração com PostgreSQL real.

Os módulos locais antigos em `src/lib/store.js`, `src/lib/auth.js` e `src/lib/subscription.js` permanecem apenas para preservar os testes e a leitura do formato legado; as telas ativas não os importam.

## Regras preservadas

- Peças continuam independentes das OS; cada item mantém o preço e o custo praticados.
- OS abertas usam o cálculo atual no servidor; OS encerradas preservam valores históricos e apenas sinalizam divergências.
- Conclusão, recebimento inicial e garantia são uma única transação.
- Produção, valores recebidos, saldo a receber e despesas continuam conceitos separados.
- Valores monetários usam centavos inteiros e quantidades usam três casas decimais.
- Importações validam a estrutura antes da escrita, mostram o destino, não sobrescrevem conflitos e não duplicam registros já mapeados.

Consulte também o [Guia operacional do MVP](docs/OPERACAO-MVP.md). Esta implementação local ainda precisa da validação integrada com os bancos dedicados e não equivale a autorização para importar dados reais ou publicar o sistema.

Consulte os [resultados de validação e checklist manual pendente](docs/VALIDACAO-INTEGRACAO.md) e o [plano de hospedagem, CI e rollback](docs/HOSPEDAGEM.md). Para produção, configure `NODE_ENV=production`, compile com `npm run build` e use `npm start`; a plataforma pode fornecer `PORT`. `TRUST_PROXY` aceita somente `0` ou IPs/CIDRs explícitos de proxies confiáveis.

Para preparar homologação gratuita sem deploy, consulte [Render + Supabase](docs/RENDER-SUPABASE.md) e [render.yaml](render.yaml). O Blueprint não contém segredos; migrations Supabase são manuais e ficam fora do processo web.
