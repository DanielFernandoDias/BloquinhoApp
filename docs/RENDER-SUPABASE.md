# Homologação gratuita: Render Web Service Free + Supabase PostgreSQL Free

Esta configuração é para desenvolvimento/homologação com dados sintéticos. Não cria contas, projetos, serviços, bancos ou recursos pagos. O Supabase é usado somente como PostgreSQL; a autenticação, as sessões, o MFA, o isolamento por empresa e a API continuam no Bloquinho.

## Supabase como banco

No painel do Supabase, desative a Data API em **Integrations → Data API**. A aplicação conecta ao PostgreSQL via `pg` e Supavisor; não instale `supabase-js`, não use Supabase Auth e não coloque chaves Supabase no frontend.

Execute a configuração de privilégios com a conta administrativa do projeto, após criar o banco e antes de aplicar migrations. Os nomes são exemplos; escolha nomes locais ao projeto. O SQL Editor do Supabase é o único lugar onde as senhas devem ser definidas: use senhas fortes, distintas e geradas pelo cofre, sem colocá-las em arquivo, Git, terminal, log ou chat.

```sql
-- Execute antes de qualquer migration.
create extension if not exists pgcrypto;

-- Conta limitada usada somente pelo processo web.
create role bloquinho_homolog_app login password '<GERAR-E-INSERIR-SOMENTE-NO-SQL-EDITOR>' nosuperuser nocreatedb nocreaterole noinherit;
-- Conta proprietária usada somente por migrations manuais.
create role bloquinho_homolog_migrator login password '<OUTRA-SENHA-FORTE-SOMENTE-NO-SQL-EDITOR>' nosuperuser nocreatedb nocreaterole noinherit;

revoke all privileges on all tables in schema public from anon, authenticated, service_role;
revoke all privileges on all sequences in schema public from anon, authenticated, service_role;
revoke all privileges on all functions in schema public from anon, authenticated, service_role;
revoke create on schema public from anon, authenticated, service_role;

-- Migrations concede os privilégios mínimos após criar as tabelas.
grant connect on database postgres to bloquinho_homolog_migrator, bloquinho_homolog_app;
revoke create on schema public from public;
revoke create on schema public from bloquinho_homolog_app;
grant usage, create on schema public to bloquinho_homolog_migrator;
```

Se o plano/projeto não permitir `CREATE ROLE`, pare e use os papéis de banco fornecidos pelo Supabase somente depois de revogar os acessos da Data API e confirmar que não têm `SUPERUSER`, `BYPASSRLS`, `CREATEDB` ou `CREATEROLE`. Não contorne a limitação com `service_role` no Render.

Depois de cada migration, confirme com uma conta administrativa, sem imprimir senhas:

```sql
select rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
from pg_roles
where rolname in ('bloquinho_homolog_app', 'bloquinho_homolog_migrator', 'anon', 'authenticated', 'service_role')
order by rolname;

select grantee, table_schema, table_name, privilege_type
from information_schema.role_table_grants
where grantee in ('bloquinho_homolog_app', 'anon', 'authenticated', 'service_role')
  and table_schema = 'public'
order by grantee, table_name, privilege_type;

select grantee, routine_schema, routine_name, privilege_type
from information_schema.role_routine_grants
where grantee in ('bloquinho_homolog_app', 'anon', 'authenticated', 'service_role')
  and routine_schema = 'public';
```

As strings de senha acima são marcadores e não devem ser copiadas literalmente. Se o papel já existir, use `alter role ... password '...'` no SQL Editor, com uma senha nova e diferente para cada papel. Copie do painel do Supabase o host, a porta, o banco e o **username exato** do Supavisor Session Pooler; em muitos projetos o usuário inclui o project ref (por exemplo, `postgres.<project-ref>`), portanto não substitua esse formato por `postgres` sem conferi-lo.

Guarde a URL completa do Session Pooler somente como secret (`DATABASE_URL`) e use outra URL/secret para migrations (`MIGRATIONS_DATABASE_URL`). Não imprima nenhuma delas. Teste cada conexão sem senha na URL para que o `psql` peça a senha de forma interativa:

```powershell
psql "postgresql://<USERNAME-EXATO-DO-PAINEL>@<HOST-SESSION-POOLER>:5432/<DB>?sslmode=verify-full" -c "select current_user, current_database();"
psql "postgresql://<USERNAME-MIGRATOR-EXATO>@<HOST-SESSION-POOLER>:5432/<DB>?sslmode=verify-full" -c "select current_user, current_database();"
```

Com a conta administrativa, confirme que a conta da aplicação está limitada:

```sql
select rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
from pg_roles
where rolname in ('bloquinho_homolog_app', 'bloquinho_homolog_migrator');
```

O resultado esperado para ambos é `rolcanlogin = true` e `false` nas quatro colunas de privilégio. Se qualquer conexão ou verificação falhar, interrompa a homologação; não use `service_role` como substituto.

As migrations `001_initial` e `002_app_permissions` devem ser executadas com `MIGRATIONS_DATABASE_URL` apontando somente para o migrador. A primeira cria o schema (e a extensão, de forma idempotente); a segunda concede acesso de dados ao papel da aplicação e revoga seu acesso a `pgmigrations`. Depois, teste a aplicação com `DATABASE_URL` usando apenas o papel da aplicação: ela deve consultar e alterar dados do domínio, não deve criar tabelas, executar migrations ou ler `pgmigrations`. O procedimento de homologação registra esses dois testes sem revelar URLs ou senhas.

O papel da aplicação não recebe `BYPASSRLS`, `CREATEDB`, `CREATEROLE`, `SUPERUSER` nem privilégios administrativos. As migrations permanecem responsáveis pelo schema e pelos privilégios das tabelas; não remova as colunas `empresa_id`, chaves compostas ou verificações existentes.

## Conexões e SSL

`DATABASE_URL` deve usar o **Supavisor Session Pooler**, porta 5432, com o papel limitado. `MIGRATIONS_DATABASE_URL` usa a conta migrator e fica somente no GitHub Secret do workflow manual ou em uma sessão local protegida; nunca é variável do Render. Não use o pooler Transaction para a sessão persistente do Express nem para migrations sem uma prova específica de compatibilidade.

Defina no Render `DATABASE_SSL=true` e, se o ambiente exigir uma CA específica, `DATABASE_CA_CERT` como secret contendo o certificado. O cliente `pg` usa `rejectUnauthorized: true`; nunca use `rejectUnauthorized=false`. O tamanho do pool padrão é cinco (`DATABASE_POOL_MAX=5`), adequado ao plano gratuito e ajustável dentro do limite documentado.

## Render Web Service Free

O [render.yaml](../render.yaml) declara somente a estrutura e os nomes das variáveis; valores secretos têm `sync: false`. `autoDeploy` fica desativado para evitar publicação acidental. No painel do Render, conecte o repositório e configure:

```text
Build command: npm ci && npm run build
Start command: npm start
Health check: /api/ready
Node: 24.20.0 (package engines também exige >=24)
NODE_ENV: production
```

O Render fornece `PORT`; o servidor usa essa porta, escuta em `0.0.0.0` e serve a SPA compilada, a API e a autenticação na mesma origem. `APP_ORIGIN` deve ser a URL HTTPS pública sem caminho, query ou credenciais.

O [Render termina TLS no load balancer e encaminha HTTP ao serviço](https://render.com/docs/web-services). Para um único Web Service público, diretamente exposto pela URL do Render, `TRUST_PROXY=render-single-proxy` configura internamente confiança em exatamente um salto: o proxy imediatamente conectado ao processo. Esse modo só é válido em produção e somente enquanto não houver CDN, Cloudflare, proxy próprio ou rota alternativa à frente do Render; qualquer mudança exige reavaliação. O teste local usa IPs explícitos, e cabeçalhos diretos de origem não confiável não tornam a requisição segura. Nunca use `true`, número de saltos genérico, `0.0.0.0/0`, `::/0` ou faixa de exemplo. Se a topologia mudar, remova o modo especial e configure uma lista explícita de proxies verificáveis conforme o [guia do Express](https://expressjs.com/en/guide/behind-proxies.html).

O `/api/health` mede somente a vida do processo. O `/api/ready` consulta `SELECT 1`, não cria sessão e não expõe host, usuário ou erro. SIGTERM retira a prontidão, drena o listener e encerra o pool.

O service worker mantém somente o shell; requisições `/api/` usam NetworkOnly e respostas privadas recebem `Cache-Control: no-store, private`. Não há chaves ou segredos no bundle frontend.

## E-mail no plano gratuito

SMTP não é usado no Render Free. Defina `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` no backend e `SMTP_FROM` com um remetente verificado. O serviço chama a API HTTPS do Resend, envia a chave somente no backend e aceita `Idempotency-Key` quando fornecida. Falhas do Resend geram erro e não afirmam que o convite foi enviado. A chave e tokens de ativação/recuperação nunca são registrados.

Em desenvolvimento, `EMAIL_PROVIDER=local` captura mensagens em `.local/mailbox`. `EMAIL_PROVIDER=smtp` continua disponível para ambientes que realmente suportem SMTP. Não crie uma conta Resend nesta etapa e não inclua uma chave real.

O bootstrap inicial grava somente o hash do token. Se a entrega falhar, a conta permanece pendente e o procedimento controlado pode ser repetido com `npm run admin:bootstrap -- --nome "..." --email "..." --reenviar`. Essa opção é um **reenvio deliberado**, não uma operação idempotente: invalida os tokens anteriores, registra `ADMIN_ATIVACAO_REENVIADA` e envia novo conteúdo com nova chave de idempotência. Nunca copie o link ou token para logs, terminal ou chat.

O workflow manual `Bootstrap administrador homologação` usa somente o Environment `homologacao`, exige a confirmação exata `CRIAR-ADMIN-HOMOLOGACAO` e não executa migrations. Configure nesse Environment, sem colocar valores no repositório, os secrets `APP_ORIGIN`, `DATABASE_URL`, `DATABASE_APP_ROLE`, `DATABASE_CA_CERT` (se exigido pelo projeto), `SESSION_SECRET`, `TOKEN_PEPPER`, `MFA_ENCRYPTION_KEY`, `RESEND_API_KEY` e `SMTP_FROM`. O nome e o e-mail são inputs da execução e não são impressos pelo workflow; a saída do comando não contém URI, token, senha ou segredo. Use apenas dados sintéticos de homologação.

O workflow manual `Ativar responsável pendente em homologação` é temporário e exclusivo de homologação. Ele exige `ATIVAR-RESPONSAVEL-HOMOLOGACAO`, não recebe nome, e-mail ou senha como input e lê `TEST_RESPONSAVEL_EMAIL` e `TEST_RESPONSAVEL_PASSWORD` somente dos secrets do Environment `homologacao`. O comando usa Argon2id, uma transação e o usuário de aplicação; exige usuário pendente, não administrador e com vínculo ativo a empresa, define senha/e-mail verificado/ATIVO, invalida ativações pendentes e registra auditoria. Usuário inexistente, suspenso, ativo, administrador ou sem vínculo é recusado. Remova este workflow e seus secrets antes de produção; ele não cria usuários, empresas, permissões, migrations ou dados financeiros.

## Migrations manuais

O Render Free não possui pre-deploy command. O workflow `Migrations homologação Render` é manual (`workflow_dispatch`) e exige a escolha `render-homologacao` e a frase `MIGRAR-HOMOLOGACAO`. Armazene `MIGRATIONS_DATABASE_URL` e `MIGRATIONS_DATABASE_APP_ROLE` no Environment Secret `homologacao` do GitHub. O workflow usa somente migrations `up`, recusa hosts locais e bancos com nomes de desenvolvimento/teste e exibe apenas host, porta, banco e quantidade aplicada. Não roda em pushes, não usa o PostgreSQL local e não coloca a conta migrator no Render.

Se o workflow não puder ser usado, execute localmente `node scripts/migrate-homologacao.js` com essas mesmas variáveis em uma sessão protegida. Faça backup e confira o destino antes. Nunca cole a URL com senha no terminal ou no chat.

## Backup e restauração

O Supabase Free não oferece backup automático suficiente para este procedimento. Antes de migration ou importação, gere um dump customizado e verificável:

```powershell
 .\scripts\backup-homologacao.ps1 -DatabaseUrlSemSenha "postgresql://bloquinho_homolog_app@db.exemplo.supabase.co:5432/postgres"
```

Esse é um **backup de dados**: o dump atual não restaura usuários, senhas, ownership ou privilégios PostgreSQL. Um **backup completo de operação** também precisa registrar, em procedimento separado e protegido, a recriação controlada dos papéis e grants. Antes de restaurar, crie os papéis no destino descartável com senhas novas e aplique somente os grants revisados; nunca copie credenciais do backup.

O `pg_dump` solicita a senha interativamente, grava `backups\bloquinho-homologacao-AAAAMMDD-HHMMSS.dump` e executa `pg_restore --list`. Faça o teste em um banco/projeto descartável previamente vazio, sem `DROP`, `--clean` ou `--create`: use `pg_restore --no-owner --no-privileges --dbname=<DESTINO-DESCARTÁVEL> <ARQUIVO>` e valide contagens e totais. Esse destino deve ser isolado e descartado pela administração do provedor depois do teste; o banco ativo nunca é alterado.

Nenhum backup ou restauração é executado pelo CI. A importação operacional real continua fora deste preparo e exige autorização separada.

## Testes e limites

O CI de PRs e pushes protegidos continua usando somente PostgreSQL temporário local do runner, com papéis sintéticos. Testes locais cobrem PORT, bind, proxy HTTPS, rate limit sem cabeçalho forjado, CA SSL, provider Resend, chave ausente, falha HTTP sem sucesso falso, ausência de segredos no bundle e PostgreSQL local. A homologação Render/Supabase ainda depende da configuração manual das variáveis e da verificação de privilégios no painel.

O plano Free pode dormir, limitar conexões, reiniciar o processo e bloquear SMTP. Isso não é adequado para produção com clientes reais; é apenas uma etapa de homologação controlada.
