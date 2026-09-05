# Banco, segurança e operação

## Estado verificado nesta máquina

O serviço PostgreSQL 18.6 está em execução e aceita conexões em `127.0.0.1:5432`. O checkout não possui `.env`, e a tentativa sem senha para o usuário `postgres` foi corretamente recusada. Nenhum banco foi criado, alterado, apagado ou importado durante a implementação.

O Node.js global encontrado é 22.11.0. Instale o Node.js 24 LTS antes de operar o projeto. A validação de desenvolvimento foi feita com Node.js 24.20.0 via `npx`; o servidor também recusa inicialização em versões anteriores à 24.

## Provisionar os bancos sem expor senhas

Novas senhas e recuperações exigem de 15 a 256 caracteres. Administradores também precisam validar MFA. Senhas existentes não são redefinidas automaticamente.

O arquivo `server/sql/provision-local.psql` cria nomes fixos para dois bancos novos e quatro papéis sem privilégios administrativos. Ele aborta antes da primeira alteração se qualquer nome reservado já existir. Não o adapte para apagar ou substituir objetos existentes.

Primeiro confira os bancos e papéis existentes no pgAdmin ou com comandos somente de leitura:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -d postgres -c "\du"
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -d postgres -c "\l"
```

Se os nomes `bloquinho_dev`, `bloquinho_test`, `bloquinho_migrator`, `bloquinho_app`, `bloquinho_test_migrator` e `bloquinho_test` estiverem livres, execute localmente:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -d postgres -f server\sql\provision-local.psql
```

O `psql` pedirá a senha administrativa para conectar e depois solicitará quatro senhas novas sem mostrá-las na tela. Não envie essas senhas pelo chat, não as inclua na linha de comando e não as reutilize. Se algum objeto já existir, pare e revise no pgAdmin; não faça `DROP`, reset ou mudança de proprietário sem um procedimento específico.

Se a primeira execução for interrompida durante a definição das quatro senhas, use `server/sql/resume-provision-local.psql`. Esse script só prossegue quando encontra os quatro papéis criados e confirma que nenhum dos dois bancos existe; em qualquer outro estado, ele aborta sem alterar nada.

Os papéis têm estas finalidades:

| Papel | Banco | Uso |
| --- | --- | --- |
| `bloquinho_migrator` | `bloquinho_dev` | proprietário do schema e executor de migrations |
| `bloquinho_app` | `bloquinho_dev` | conexão da API, com DML concedido pela migration |
| `bloquinho_test_migrator` | `bloquinho_test` | migrations exclusivas dos testes |
| `bloquinho_test` | `bloquinho_test` | conexão da API durante testes |

A API nunca deve conectar como `postgres` nem com um papel que possa criar bancos, papéis ou extensões arbitrárias.

## Configurar variáveis locais

Copie o exemplo e edite somente na máquina:

```powershell
Copy-Item .env.example .env
```

Preencha as quatro URLs com as senhas definidas localmente. Caracteres reservados de URL nas senhas precisam ser percent-encoded. Gere valores aleatórios e independentes para `SESSION_SECRET`, `TOKEN_PEPPER` e `MFA_ENCRYPTION_KEY`; o primeiro exige pelo menos 64 caracteres, e os outros, pelo menos 32. O `.gitignore` exclui `.env` e `.env.*`, exceto o exemplo sem segredos.

Em desenvolvimento, deixar `SMTP_HOST` vazio grava convites e recuperações em `.local/mailbox/`, diretório ignorado pelo Git. Em produção, a inicialização falha sem `SMTP_HOST`. Nunca use o capturador de arquivo como mecanismo de entrega em produção.

## Executar migrations e iniciar

Com Node.js 24 ativo:

```powershell
npm install
npm run migrate:status
npm run migrate
npm run dev
```

`npm run migrate` aceita apenas avanço. O script não oferece `down`, reset ou exclusão automática. A API usa `DATABASE_URL`; migrations usam `MIGRATIONS_DATABASE_URL`. O frontend acessa somente `/api` e o Vite encaminha essa rota à API durante o desenvolvimento.

Para simular a mesma origem de produção:

```powershell
npm run build
$env:NODE_ENV = 'production'
npm run server
```

Faça isso apenas depois de configurar HTTPS e proxy reverso. Em produção, o cookie de sessão é `Secure`; acesso direto por HTTP não manterá a sessão. Configure `TRUST_PROXY` conforme o número real de proxies, sem aceitar cabeçalhos de origem de proxies não confiáveis.

## Criar o primeiro administrador e ativar MFA

Informe identidade real e explícita; não há senha padrão nem promoção automática:

```powershell
npm run admin:bootstrap -- --nome "Nome do administrador" --email "administrador@dominio.com"
```

O comando cria a conta pendente e envia um link de uso único. Em desenvolvimento, abra o JSON mais recente de `.local/mailbox/` e copie o link de ativação. Defina uma senha longa, faça login e conclua o MFA em `/mfa` com um aplicativo autenticador. Guarde os oito códigos de recuperação em um cofre separado; eles são mostrados uma única vez e armazenados apenas como hashes.

O acesso a `/admin` fica bloqueado até a confirmação do segundo fator. Na área administrativa:

1. crie a empresa;
2. envie o convite ao responsável;
3. peça ao responsável para ativar a conta pelo link recebido;
4. confirme que o administrador sem vínculo não acessa clientes, OS ou financeiro;
5. se o administrador também operar uma empresa, crie um vínculo empresarial explícito por procedimento administrativo aprovado.

Suspender usuário revoga as sessões existentes. Reativá-lo exige novo login. Suspender uma empresa bloqueia somente aquela empresa; outros vínculos ativos continuam disponíveis.

## Executar testes com PostgreSQL real

Confirme que as variáveis `TEST_*` apontam exclusivamente para `bloquinho_test`. A suíte aplica migrations e cria dados sintéticos; nunca a execute contra desenvolvimento ou produção.

```powershell
npm test
npm run test:integration
npm run build
npm audit
```

Sem as três variáveis de teste, o cenário PostgreSQL é marcado como `SKIP` de propósito. Um resultado unitário verde com esse `SKIP` não valida migrations, isolamento SQL, transações ou concorrência no banco real.

## Backup e recuperação

Há dois níveis diferentes de proteção:

1. **Backup operacional JSON:** o responsável baixa em **Perfil e configurações**. A importação exige prévia, destino confirmado, ausência de conflitos e transação. Ela acrescenta registros mapeados; não apaga nem substitui os dados atuais.
2. **Backup PostgreSQL:** protege também usuários, vínculos, sessões revogadas, auditoria e histórico de importações. Use `pg_dump` com o papel de migration ou outro papel dedicado somente a backup.

Não coloque senha no comando. Configure o arquivo de senhas do PostgreSQL com ACL restrita ou permita que a ferramenta solicite a senha interativamente. Exemplo de cópia em formato customizado:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" --format=custom --file "D:\Backups\bloquinho-dev-2026-08-31.dump" --dbname "postgresql://bloquinho_migrator@127.0.0.1:5432/bloquinho_dev"
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" --list "D:\Backups\bloquinho-dev-2026-08-31.dump"
```

Para testar recuperação, crie um banco vazio com nome novo, restaure nele sem `--clean` e valide migrations, contagens, uma OS encerrada, recebimentos e despesas. Nunca teste restauração sobre o banco ativo. Uma troca do banco ativo exige janela de manutenção, backup imediatamente anterior, confirmação explícita e plano de retorno.

Antes de importar o backup operacional real:

- faça e verifique um `pg_dump`;
- guarde o JSON original sem alterá-lo;
- confirme na tela o nome e o identificador da empresa de destino;
- revise quantidades, totais, divergências históricas e conflitos;
- importe primeiro uma cópia sintética ou anonimizada no banco de teste;
- não apague os dados locais originais após a importação.

## Pendências antes de produção

- Instalar e fixar Node.js 24 LTS no ambiente de execução.
- Configurar HTTPS, proxy reverso e cabeçalhos de origem confiáveis.
- Configurar SMTP real e testar entrega, rejeição, SPF, DKIM e DMARC.
- Guardar segredos em um gerenciador próprio, com rotação documentada.
- Automatizar backups cifrados, retenção, monitoramento e teste periódico de restauração.
- Monitorar erros, capacidade do pool, expiração de sessões e tentativas bloqueadas sem registrar tokens ou senhas.
- Executar a suíte PostgreSQL em um banco exclusivo e completar a conferência manual antes de importar dados reais.
- Definir hospedagem, domínio, disponibilidade e procedimento de incidentes.

Cobrança de assinaturas, conciliação bancária, microserviços e perfil completo de técnico permanecem fora deste marco.
