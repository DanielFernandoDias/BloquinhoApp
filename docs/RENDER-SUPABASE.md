# Homologação gratuita: Render Web Service Free + Supabase PostgreSQL Free

Esta configuração é para desenvolvimento/homologação com dados sintéticos. Não cria contas, projetos, serviços, bancos ou recursos pagos. O Supabase é usado somente como PostgreSQL; a autenticação, as sessões, o MFA, o isolamento por empresa e a API continuam no Bloquinho.

## Supabase como banco

No painel do Supabase, desative a Data API em **Integrations → Data API**. A aplicação conecta ao PostgreSQL via `pg` e Supavisor; não instale `supabase-js`, não use Supabase Auth e não coloque chaves Supabase no frontend.

Execute a configuração de privilégios com a conta administrativa do projeto, após criar o banco e antes de aplicar migrations. Os nomes são exemplos; escolha nomes locais ao projeto e guarde as senhas no cofre do provedor.

```sql
-- Conta limitada usada somente pelo processo web.
create role bloquinho_homolog_app login nosuperuser nocreatedb nocreaterole noinherit;
-- Conta proprietária usada somente por migrations manuais.
create role bloquinho_homolog_migrator login nosuperuser nocreatedb nocreaterole noinherit;

revoke all privileges on all tables in schema public from anon, authenticated, service_role;
revoke all privileges on all sequences in schema public from anon, authenticated, service_role;
revoke all privileges on all functions in schema public from anon, authenticated, service_role;
revoke create on schema public from anon, authenticated, service_role;

-- Migrations concede os privilégios mínimos após criar as tabelas.
grant connect on database postgres to bloquinho_homolog_migrator, bloquinho_homolog_app;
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

O Render termina TLS no proxy. Configure `TRUST_PROXY` somente com os IPs/CIDRs publicados e confirmados para a sua infraestrutura; não use `true`, contagem de saltos, `0.0.0.0/0`, `::/0` ou uma faixa de exemplo. O proxy deve substituir os cabeçalhos `X-Forwarded-*`. Assim, o Express reconhece HTTPS e calcula o IP usado pelo rate limit sem confiar cegamente em cabeçalhos diretos.

O `/api/health` mede somente a vida do processo. O `/api/ready` consulta `SELECT 1`, não cria sessão e não expõe host, usuário ou erro. SIGTERM retira a prontidão, drena o listener e encerra o pool.

O service worker mantém somente o shell; requisições `/api/` usam NetworkOnly e respostas privadas recebem `Cache-Control: no-store, private`. Não há chaves ou segredos no bundle frontend.

## E-mail no plano gratuito

SMTP não é usado no Render Free. Defina `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` no backend e `SMTP_FROM` com um remetente verificado. O serviço chama a API HTTPS do Resend, envia a chave somente no backend e aceita `Idempotency-Key` quando fornecida. Falhas do Resend geram erro e não afirmam que o convite foi enviado. A chave e tokens de ativação/recuperação nunca são registrados.

Em desenvolvimento, `EMAIL_PROVIDER=local` captura mensagens em `.local/mailbox`. `EMAIL_PROVIDER=smtp` continua disponível para ambientes que realmente suportem SMTP. Não crie uma conta Resend nesta etapa e não inclua uma chave real.

## Migrations manuais

O Render Free não possui pre-deploy command. O workflow `Migrations homologação Render` é manual (`workflow_dispatch`) e exige a escolha `render-homologacao` e a frase `MIGRAR-HOMOLOGACAO`. Armazene `MIGRATIONS_DATABASE_URL` e `MIGRATIONS_DATABASE_APP_ROLE` no Environment Secret `homologacao` do GitHub. O workflow usa somente migrations `up`, recusa hosts locais e bancos com nomes de desenvolvimento/teste e exibe apenas host, porta, banco e quantidade aplicada. Não roda em pushes, não usa o PostgreSQL local e não coloca a conta migrator no Render.

Se o workflow não puder ser usado, execute localmente `node scripts/migrate-homologacao.js` com essas mesmas variáveis em uma sessão protegida. Faça backup e confira o destino antes. Nunca cole a URL com senha no terminal ou no chat.

## Backup e restauração

O Supabase Free não oferece backup automático suficiente para este procedimento. Antes de migration ou importação, gere um dump customizado e verificável:

```powershell
 .\scripts\backup-homologacao.ps1 -DatabaseUrlSemSenha "postgresql://bloquinho_homolog_app@db.exemplo.supabase.co:5432/postgres"
```

O `pg_dump` solicita a senha interativamente, grava `backups\bloquinho-homologacao-AAAAMMDD-HHMMSS.dump` e executa `pg_restore --list`. Não passe senha na linha de comando. Teste restauração em outro banco/projeto descartável com `pg_restore --clean` somente nesse destino descartável, nunca sobre o banco de homologação ativo. Guarde o dump com acesso restrito e remova-o conforme a política do ambiente.

Nenhum backup ou restauração é executado pelo CI. A importação operacional real continua fora deste preparo e exige autorização separada.

## Testes e limites

O CI de PRs e pushes protegidos continua usando somente PostgreSQL temporário local do runner, com papéis sintéticos. Testes locais cobrem PORT, bind, proxy HTTPS, rate limit sem cabeçalho forjado, CA SSL, provider Resend, chave ausente, falha HTTP sem sucesso falso, ausência de segredos no bundle e PostgreSQL local. A homologação Render/Supabase ainda depende da configuração manual das variáveis e da verificação de privilégios no painel.

O plano Free pode dormir, limitar conexões, reiniciar o processo e bloquear SMTP. Isso não é adequado para produção com clientes reais; é apenas uma etapa de homologação controlada.
