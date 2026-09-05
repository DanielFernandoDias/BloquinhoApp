# Validação da integração — 05/09/2026

## Continuação: hospedagem e Draft PR

As seis correções da validação abaixo foram commitadas em `2b74bb8` e enviadas para `feature/integração` após autorização. Foram conferidas novamente e preservadas. O registro original abaixo descreve o estado anterior a esse commit.

Na continuação, sobre `2b74bb8`, foram adicionados `npm start`, precedência de PORT, bind em 0.0.0.0 para hospedagem, encerramento idempotente por SIGTERM, endpoint de prontidão PostgreSQL separado da vida e configuração explícita de proxies por IP/CIDR. Produção exige origem HTTPS. O CI usa PostgreSQL temporário com papéis separados e migrations do zero, instalação com lockfile, testes sem ignorados, build e verificação do diff. Consulte [Hospedagem e rollback](HOSPEDAGEM.md).

Validação local desta continuação: Node 24.20.0 e PostgreSQL 18.6; `bloquinho_test` separado de `bloquinho_dev`; `npm.cmd test` com **45 aprovados, 0 falhos e 0 ignorados**; `npm.cmd run test:integration` com **12 aprovados, 0 falhos e 0 ignorados**; build e diff aprovados; audit com **zero vulnerabilidades**. O smoke `node scripts/check-production.js` comprovou que o Express serve a SPA compilada e a API, e que a prontidão consulta o PostgreSQL de testes. Cookie Secure foi testado com proxy explicitamente confiável e cabeçalho HTTPS forjado vindo de endereço não confiável foi recusado para emissão do cookie.

O workflow foi preparado; seu resultado remoto deve ser consultado no Draft PR. Proteções/required checks do repositório não foram alterados. Nenhuma publicação ou importação de dados reais foi executada. O parecer permanece **não está pronto para merge** até o CI remoto passar e o usuário informar o resultado do checklist manual. A criação de Draft PR está autorizada.

Checklist manual pendente, somente com dados sintéticos:

- [ ] Administrador, MFA, empresa e convite.
- [ ] Login do responsável.
- [ ] Cliente, peça, criação e edição de OS.
- [ ] Conclusão, garantia e pagamentos (R$ 150 + R$ 250 para OS de R$ 400).
- [ ] Despesa de R$ 40, pró-labore de R$ 100 e extrato com caixa líquido de R$ 260.
- [ ] Documento da OS: conteúdo e download.
- [ ] WhatsApp: abertura com mensagem correta, sem envio automático.
- [ ] Logout, recarga e troca de empresa, sem dados anteriores na tela.

## Registro da validação inicial

**Parecer: não está pronto.** As verificações automatizadas passaram após correções locais, mas o roteiro manual obrigatório no navegador não pôde ser executado. Não há autorização de merge ou de importação operacional real neste relatório.

## Estado efetivamente testado

- Branch: `feature/integração`.
- Commit base: `8b91b544bca1445b5958fd044a6d19f4b953f118`.
- O checkout estava limpo no início. Os resultados finais correspondem a esse commit **mais as correções locais não commitadas** descritas abaixo.
- Node.js utilizado: `v24.20.0`, executável `C:\Program Files\nodejs\node.exe`; atende ao requisito `>=24`.
- PostgreSQL consultado: `18.6`, Windows x86-64.
- Desenvolvimento: `bloquinho_dev`, em `127.0.0.1:5432`.
- Testes e migrations de testes: `bloquinho_test`, no mesmo servidor; papel da aplicação: `bloquinho_test`.
- As três variáveis `TEST_DATABASE_URL`, `TEST_MIGRATIONS_DATABASE_URL` e `TEST_DATABASE_APP_ROLE` já estavam preenchidas no ambiente local e foram verificadas sem imprimir credenciais. Não foi necessário alterar `.env`.
- As escritas de validação usaram somente o banco de testes. Foram preservados os registros sintéticos; não foi executado reset, DROP ou limpeza geral do banco. Convites foram capturados localmente em `.local/mailbox`, sem SMTP externo.
- Nenhum commit, push, merge ou importação de backup real foi realizado.

## Comandos e resultados reais

No PowerShell desta máquina foi utilizado `npm.cmd`, equivalente ao npm solicitado, porque a política de execução bloqueia `npm.ps1`.

| Comando | Resultado final | Aprovados | Ignorados | Falhos |
|---|---|---:|---:|---:|
| `npm.cmd test` | Exit 0 | 41 | 0 | 0 |
| `npm.cmd run test:integration` | Exit 0, PostgreSQL real | 12 | 0 | 0 |
| `npm.cmd run build` | Exit 0; frontend e service worker gerados | — | — | — |
| `npm.cmd audit --json` | Exit 0; zero vulnerabilidades em todas as severidades | — | — | — |
| `git diff --check` | Exit 0 | — | — | — |

As contagens são as do Node test runner e incluem o teste pai da integração. Os 12 testes da integração também estão incluídos nos 41 da suíte completa; não devem ser somados. As migrations informaram que não havia migrations pendentes no banco de testes.

Antes das correções, `npm test` reportou 29 aprovados, 0 ignorados e 2 falhos: o cenário de recebimentos concorrentes e seu teste pai. A auditoria inicial encontrou uma dependência de severidade alta, `fast-uri`, com quatro avisos associados. A primeira consulta de audit foi bloqueada pelo acesso de rede do sandbox; a consulta autorizada ao registro npm e a repetição final foram concluídas.

O build ainda emite aviso de chunk acima de 500 kB: bundle principal de aproximadamente 908 kB, 271 kB com gzip. É uma pendência de desempenho, não uma falha de compilação.

## Segurança comprovada por testes e revisão

| Cenário | Evidência |
|---|---|
| Sem autenticação | GET de clientes, OS, financeiro e administração retorna 401 |
| Isolamento empresarial | Leitura e alteração de cliente alheio recusadas; cliente/peça de outra empresa não podem ser vinculados a OS; seleção de empresa sem vínculo retorna 403 |
| Adulteração de permissões | Campos extras de identidade e papel são recusados nas operações testadas; colaborador não altera empresa nem acessa administração |
| Administrador sem vínculo | Clientes, OS e financeiro retornam 403 mesmo após MFA |
| MFA | Administração retorna 403 antes do segundo fator; preparação e confirmação de MFA pela API habilitam acesso administrativo |
| Suspensão e reativação | Endpoints administrativos suspendem acesso imediatamente; reativação não recupera a sessão antiga |
| Revogação | Marcação de sessão revogada invalida o próximo acesso |
| Convites e recuperação | Uso único e expiração; senha curta não consome convite; recuperação invalida sessões anteriores |
| Cookies e CSRF | HttpOnly, SameSite=Lax e Secure em configuração de produção sob HTTPS simulado; POST sem CSRF recusado sem gravação |
| Cache privado | Respostas privadas com no-store; service worker configurado como NetworkOnly para API; respostas atrasadas descartadas após logout, expiração e troca de empresa |
| Logs | Revisados pontos de logging da API, pool e sessões; erros internos deixam de registrar mensagens arbitrárias. Teste confirma que conteúdo sensível sintético não aparece no log nem na resposta de erro interno |
| Senhas | Novas senhas e recuperações exigem 15–256 caracteres, com Argon2id; contas existentes não tiveram senhas alteradas |

A verificação de HTTPS/cookie usa a aplicação Express em teste com proxy confiável e cabeçalho de protocolo. Não comprova a configuração de um servidor de produção. A revisão de logs não substitui a inspeção dos logs de infraestrutura de um futuro ambiente publicado.

## MVP: cobertura automatizada e roteiro manual

Nenhum cenário manual no navegador foi concluído. A ferramenta retornou inventário sem navegadores; a tentativa de abrir o navegador interno retornou `Browser is not available: iab`, e a seleção automática retornou `No browser is available`.

| Etapa solicitada | Resultado disponível |
|---|---|
| 1. Criar/ativar administrador | Administrador sintético criado como fixture no banco de testes; bootstrap e ativação administrativa pela interface pendentes |
| 2. Configurar e validar MFA | Preparação, confirmação e acesso após segundo fator aprovados pela API; interface pendente |
| 3–4. Empresa, convite e ativação do responsável | Aprovados pela API, com convite capturado em arquivo local |
| 5–8. Login, cliente, peça, OS e edição em atendimento | Aprovados pela API |
| 9–10. Conclusão com garantia e recebimentos parcial/restante | Aprovados pela API; garantia de 90 dias e saldo validado |
| 11–12. Despesa, pró-labore, extrato e datas | Aprovados pela API, incluindo fronteira entre 23:59:59 e 00:00:00 no fuso de São Paulo |
| 13. Documento da OS | Geração e inspeção visual pendentes; build não comprova conteúdo ou download |
| 14. WhatsApp | Abertura, telefone e mensagem pendentes; nenhuma mensagem enviada |
| 15. Logout/login e persistência | Aprovados pela API; teste adicional abre nova instância da aplicação/pool e recupera os dados |
| 16. Limpeza após logout/troca | Isolamento testado pela API e descarte de resposta atrasada testado no cache; comportamento visual pendente |

Resultado financeiro comprovado: OS de R$ 400; recebimentos de R$ 150 e R$ 250; despesas de R$ 40 e pró-labore de R$ 100; recebido R$ 400, despesas R$ 140, caixa líquido R$ 260 e saldo a receber R$ 0.

## Importação sintética

O teste usa backup gerado em código, sem dados operacionais reais. Foram aprovadas a geração da prévia, conferência do ID de destino, quantidades e totais, rejeição de destino incorreto, confirmação, reimportação sem duplicação e importação incremental. Arquivo inválido é recusado antes da escrita; verificações unitárias cobrem a ausência de gravação, e a integração confirma ausência de clientes importados.

O histórico divergente manteve total de R$ 346,65 e subtotal original de R$ 23,32, com sinalização de divergência, sem recálculo destrutivo. Dados sintéticos de usuário, senha, permissões e sessão no backup não criaram identidade nem alteraram senha ou privilégio do responsável. A exportação não incluiu a senha sintética.

## Falhas, riscos e correções locais

1. **Recebimentos concorrentes:** a transação SERIALIZABLE abortava por conflito sem repetição, devolvendo 409 para uma repetição idempotente válida. Adicionadas até duas repetições somente para conflitos PostgreSQL 40001/40P01 no registro de recebimentos. O isolamento, a comparação do conteúdo da chave e a validação do saldo foram mantidos. Cobertura: integração concorrente, rollback, limite de tentativas e não repetição de erro de integridade.
2. **Cache após mudança de contexto:** as mutações podiam receber resposta atrasada e repopular dados da empresa anterior. A camada remota agora verifica a geração do cache em todas as respostas. Cobertura: resposta de criação atrasada após logout, expiração e troca de empresa. A gravação já recebida pelo servidor pode ter sido concluída na empresa original; a correção impede que essa resposta seja aplicada ao novo contexto visual.
3. **Mensagens de erro em logs:** o tratamento de erro 500 e o pool registravam `erro.message`, que poderia carregar conteúdo sensível. Substituídos por mensagens fixas. Cobertura: erro sintético com marcador sensível ausente do log e da resposta. Isso reduz detalhes disponíveis para diagnóstico; monitoramento estruturado seguro pode ser evoluído posteriormente.
4. **Política de senha:** mínimo elevado de 12 para 15 em backend, ativação e recuperação, com documentação e testes de limites. Não há redefinição automática de senhas já cadastradas.
5. **Dependência vulnerável:** `fast-uri` transitiva de desenvolvimento, via PWA/Workbox/Ajv, atualizada de 3.1.5 para 3.1.7 no lockfile. A auditoria final não encontrou vulnerabilidades; toda a suíte e o build foram repetidos.
6. **Proteção da suíte PostgreSQL:** antes podia ignorar testes por falta de variáveis e não verificava o destino antes das migrations. Agora falha explicitamente se faltar configuração, se o banco coincidir com desenvolvimento, se não tiver identificação de teste, se migrations apontarem para outro destino ou se o papel divergir. Testes de regressão cobrem essas recusas. Ainda é responsabilidade operacional nunca rotular um banco real como banco de testes.

## Pendências para o parecer positivo

- Disponibilizar um navegador conectado e executar integralmente o roteiro manual, em instância apontada exclusivamente para `bloquinho_test`, com SMTP externo desativado.
- Validar documento da OS, abertura do WhatsApp e limpeza visual dos dados, incluindo navegação e recarga após troca de empresa.
- Revisar as correções locais. O commit remoto original continua sendo o estado que apresentou falha; nenhum resultado deste relatório autoriza merge desse commit sem as correções.
- Após completar a validação, obter autorização explícita para eventual commit/push ou merge. O backup operacional real permanece fora do escopo autorizado.

### Checklist adicional desta preparação Render/Supabase

- [ ] No SQL Editor, executar `CREATE EXTENSION IF NOT EXISTS pgcrypto`, revogar `CREATE` de `PUBLIC` e conceder `USAGE, CREATE` somente ao migrador.
- [ ] Executar as migrations `001_initial` e `002_app_permissions` com o papel migrator e confirmar que o papel da aplicação não cria tabelas nem lê `pgmigrations`.
- [ ] Confirmar, em URL pública de homologação, proxy explicitamente confiável antes de autenticar; cabeçalhos `X-Forwarded-*` forjados devem continuar sem efeito.
- [ ] Executar bootstrap do administrador com e-mail sintético; simular falha de rede e reenviar a ativação pendente sem expor token, senha ou segredo.
- [ ] Repetir o roteiro manual do MVP, incluindo documento da OS, WhatsApp sem envio automático, logout, recarga e troca de empresa.
