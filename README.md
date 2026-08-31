# BloquinhoApp

PWA em React + Vite para ordens de serviço de refrigeração, catálogo de peças, recebimentos, despesas, garantia e contato pelo WhatsApp.

## Executar

```bash
npm install
npm run dev
```

O Vite informa o endereço local, normalmente `http://localhost:5173`.

- `/app`: operação de campo, clientes, peças e ordens de serviço.
- `/dashboard`: produção, recebimentos, despesas e indicadores por período.
- `/configuracoes`: dados do prestador, mensagem, termo de garantia e backup.

Verificações:

```bash
npm test
npm run build
```

## Persistência e segurança

O checkout atual usa `localStorage`, separado pelo identificador da conta simulada. O modelo operacional é versionado; antes da primeira migração para a versão atual, o navegador mantém uma cópia dos dados anteriores.

Limitações que impedem classificar esta versão como pronta para uso real compartilhado:

- celular e computador não sincronizam;
- autenticação e isolamento entre prestadores são simulados no frontend;
- contas locais ainda armazenam a senha no navegador;
- não existe recuperação em servidor;
- limpar os dados do navegador pode apagar a operação;
- plano, teste e limites são estados simulados e podem bloquear cadastros.

O menor caminho para uso compartilhado é uma API autenticada, um banco PostgreSQL central, isolamento obrigatório por prestador em todas as consultas, migrações versionadas, backups automáticos e auditoria mínima das movimentações. Contratação, criação de infraestrutura e migração para esse modo dependem de aprovação.

## Backup

Em **Configurações → Backup e recuperação**:

1. Clique em **Baixar backup agora** e guarde o `.json` fora do aparelho.
2. Para recuperar, selecione o arquivo. O app valida e mostra as quantidades antes de permitir a substituição.
3. Confirme somente depois de conferir o resumo.
4. A restauração mantém uma cópia automática do estado substituído, acessível por **Desfazer última restauração**.

O arquivo inclui os dados operacionais e as configurações do prestador. Não inclui contas, senhas ou sessões.

## Regras financeiras

- Concluir uma OS registra produção na data de conclusão, mas não cria recebimento automático.
- Cada recebimento tem identificador, data/hora, forma e vínculo com a OS.
- Despesas representam valores já pagos e só nascem pelo cadastro explícito.
- O saldo de movimentação é `recebimentos − despesas pagas` no período.
- O total a receber é a posição atual das OS concluídas.
- Cancelar preserva recebimentos e despesas; nenhum estorno é automático.

Consulte [Guia operacional](docs/OPERACAO-MVP.md) e [Proposta futura de importação CSV](docs/PROPOSTA-CSV.md).
