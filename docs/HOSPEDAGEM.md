# Preparação para hospedagem

Este procedimento é um plano para execução futura, após autorização. Nenhum recurso foi provisionado, a aplicação não foi publicada e nenhum dado real foi importado.

## Runtime e origem

Use Node.js 24 ou superior e PostgreSQL 18. Instale com `npm ci`, compile com `npm run build` e inicie com `NODE_ENV=production` e `npm start`. Defina NODE_ENV no ambiente da plataforma; a sintaxe de atribuição depende do shell.

`PORT` prevalece sobre `API_PORT` (padrão local 3000). Em produção, ou quando PORT é fornecida, o servidor escuta em `0.0.0.0`; no desenvolvimento sem PORT, em `127.0.0.1`.

O Express serve `dist/`, o fallback da SPA e `/api` no mesmo processo. `APP_ORIGIN` deve conter somente a origem HTTPS pública, sem caminho, query ou credenciais. O cliente usa URLs relativas `/api`, cookies de mesma origem e CSRF. Não é necessário separar frontend e autenticação em domínios distintos.

## Proxy HTTPS

`TRUST_PROXY=0` desativa confiança em cabeçalhos encaminhados. Para terminação HTTPS no proxy, informe somente seus IPs/CIDRs reais, separados por vírgula. Valores booleanos, contagem de saltos e redes /0 são recusados. Exemplo exclusivamente ilustrativo: `TRUST_PROXY=192.0.2.10/32`.

A rede deve permitir acesso ao listener apenas pelos proxies autorizados. Eles devem substituir os cabeçalhos `X-Forwarded-For`, `X-Forwarded-Host` e `X-Forwarded-Proto`; confiar no IP de um proxy que preserva cabeçalhos falsificados não é suficiente. Não copie uma faixa de exemplo para produção. Cookies têm HttpOnly, SameSite=Lax e Secure em produção; sem HTTPS reconhecido, o cookie Secure não é emitido.

Referência: [Express atrás de proxies](https://expressjs.com/en/guide/behind-proxies/).

## Saúde e encerramento

- `/api/health`: vida do processo, sem depender do banco.
- `/api/ready`: executa `SELECT 1` no PostgreSQL; retorna 200 quando pronto ou 503 quando indisponível/encerrando, sem detalhes do banco. Não cria sessão e usa no-store.
- SIGTERM/SIGINT: retira prontidão, fecha o listener, aguarda requisições em andamento e encerra o pool. Sinais repetidos não duplicam o fechamento. Após 10 segundos, conexões HTTP são interrompidas e o processo termina com falha; conexões PostgreSQL remanescentes são encerradas pelo término do processo. Configure na plataforma um prazo de terminação superior a 10 segundos.

O service worker mantém apenas o shell estático; `/api/` usa NetworkOnly e está fora do fallback de navegação. Respostas privadas usam no-store. A interface não deve funcionar como armazenamento offline dos dados empresariais.

## Implantação futura

1. Obter aprovação após CI verde e checklist manual concluído. Escolher infraestrutura sem criar recursos pagos automaticamente.
2. Configurar banco dedicado, papel proprietário para migrations e papel limitado para a API. Armazenar segredos na plataforma; não incluir `.env`, mailbox ou dados no artefato.
3. Fazer backup consistente e verificar sua restauração em ambiente isolado antes de mexer em um banco operacional existente.
4. Preparar artefato reproduzível com lockfile, dependências e `dist/`. Manter a versão anterior disponível.
5. Executar migrations com credencial exclusiva, fora do processo web. A API não precisa receber a credencial do proprietário em runtime.
6. Configurar origem HTTPS, proxies, TLS PostgreSQL e SMTP reais. Subir a aplicação, conferir prontidão, login/MFA e isolamento antes de encaminhar tráfego.
7. A eventual importação operacional exige autorização específica, prévia e conferência do destino. Não faz parte do CI nem desta preparação.

## Rollback

Suspender novos acessos/escritas e preservar logs seguros e backup. Se o schema permanecer compatível, retornar ao artefato anterior e conferir prontidão. Não executar `down`, DROP ou restauração sobre banco ativo automaticamente. Uma restauração exige aprovação, banco separado e análise dos dados gravados após o backup. A versão antiga baseada em armazenamento local não é um rollback transparente da integração PostgreSQL.

## CI

O workflow executa em PRs para master e pushes em master/feature/integração. Usa `npm ci`, Node 24.20.0, serviço PostgreSQL 18.6 temporário, papéis sintéticos e migrations em banco vazio. A suíte completa e a integração devem apresentar zero falhas, skips, TODO e cancelamentos. O build, smoke de produção e diff são verificados. Apenas os próprios testes usam fixtures e backups sintéticos; não há etapa de importação operacional ou publicação.

O workflow tem somente `contents: read` e não recebe segredos de produção. Referência: [serviços PostgreSQL no GitHub Actions](https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers). A configuração de proteção de branch/required checks no GitHub é independente do arquivo de workflow e não foi alterada.
