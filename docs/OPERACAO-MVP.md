# Guia operacional do MVP

## Primeiro acesso

O acesso nasce por convite. Abra o link recebido, defina uma senha longa e entre com o e-mail verificado. Se a conta estiver vinculada a mais de uma empresa, selecione a empresa antes de abrir a operação. O servidor usa essa escolha junto com o vínculo autenticado; identificadores enviados pelo navegador não concedem acesso.

Abra **Perfil e configurações** pelo ícone da empresa. Preencha os dados do prestador, revise a mensagem de feedback e o termo de garantia e salve. O botão **Meu Plano** é apenas informativo neste piloto; não existe checkout, cobrança ou limite simulado no navegador.

## Ordem de serviço

Em **Campo**, use **Registrar atendimento**. É possível selecionar ou cadastrar o cliente, registrar endereço, serviço, agendamento, mão de obra, peças e detalhes técnicos.

Uma peça cadastrada dentro da OS passa a fazer parte do catálogo. Cancelar ou excluir a OS não exclui a peça. Cada item da OS preserva nome, código, unidade, quantidade, custo, preço e subtotal praticados; alterações futuras no catálogo não modificam o histórico.

Estados disponíveis:

- **Novo ou agendado:** pode ser editado e iniciado.
- **Em andamento ou aguardando peça:** pode ser editado, alternado entre esses estados e concluído.
- **Concluído:** itens e valores ficam bloqueados; recebimentos posteriores continuam disponíveis.
- **Cancelado:** o histórico permanece. Recebimentos e despesas existentes não sofrem estorno automático.

Uma OS sem conclusão, garantia, recebimento nem despesa vinculada pode ser excluída definitivamente. Quando já existe histórico, cancele-a.

## Conclusão e pagamento

Confira mão de obra, itens e total, e marque a confirmação explícita. Se o total for zero, confirme também que o serviço é gratuito.

Conclusão, recebimento inicial opcional e garantia são gravados na mesma transação. Se qualquer parte falhar, nenhuma delas permanece. Cliques repetidos usam idempotência, e o servidor bloqueia conclusão duplicada, pagamento acima do saldo e concorrência entre recebimentos.

O pagamento pode ficar pendente, ser parcial ou integral. Concluir o serviço registra produção, não dinheiro recebido. Cada entrada exige valor, data/hora e forma de pagamento. O saldo considera recebimentos datados e, quando existir, um valor legado ainda pendente de conferência.

Depois da conclusão, o aplicativo tenta abrir o WhatsApp com a mensagem configurada. O usuário ainda confirma o envio no WhatsApp. Falha de pop-up, telefone ou PDF não desfaz a conclusão e não cria outro recebimento.

## Gestão

Os filtros usam `America/Sao_Paulo` e incluem o último dia informado.

- **Serviços concluídos** usa a data/hora de conclusão e representa produção.
- **Entradas e saídas** usa a data/hora do recebimento ou pagamento e representa caixa.
- **Saldo de movimentação** é recebido menos despesas pagas no período; não representa saldo bancário ou lucro líquido.
- **Total a receber atual** é a posição das OS concluídas, independentemente do filtro.
- **Margem bruta estimada das peças** usa os custos e preços preservados nos itens.

O cadastro de despesa significa que o valor já saiu do caixa. Usar uma peça na OS não cria uma despesa automaticamente. Registre pró-labore como categoria de despesa paga.

Se houver recebimento legado sem data, use **Conferir recebimento** somente após confirmar a data e a forma reais. A regularização converte o valor em entrada datada sem somá-lo novamente. Sem data conhecida, mantenha a pendência.

## Backup operacional e importação

Em **Perfil e configurações**, use **Baixar backup agora** e guarde o JSON fora do aparelho e do servidor. O arquivo contém a operação da empresa ativa, mas não contém senhas, sessões, MFA ou papéis administrativos.

Ao selecionar um backup para importar, confira:

1. empresa de destino;
2. quantidade de clientes, peças, OS, itens, recebimentos, despesas e garantias;
3. totais financeiros;
4. divergências históricas sinalizadas;
5. conflitos ou registros já importados.

A importação acrescenta dados em uma transação e mantém o mapeamento dos identificadores antigos. Reimportar o mesmo conteúdo não duplica registros. Um backup novo que contém registros já mapeados reaproveita esses vínculos e importa apenas os novos. Conteúdo incompleto, financeiro ausente, relacionamentos inválidos ou conflito com conteúdo diferente é rejeitado antes da escrita.

Não execute a importação dos dados reais até concluir o backup PostgreSQL, a confirmação da empresa de destino e o teste de recuperação descritos em [Banco, segurança e operação](BANCO-E-OPERACAO.md).

## Conferência manual antes do piloto

- [ ] Ativar o administrador, configurar MFA e guardar os códigos de recuperação.
- [ ] Criar uma empresa e convidar o responsável.
- [ ] Entrar como responsável em dois navegadores e confirmar os mesmos dados.
- [ ] Criar duas empresas de teste e confirmar que uma não localiza cliente, peça ou OS da outra.
- [ ] Criar uma OS de R$ 400, receber R$ 150 e depois R$ 250; conferir saldo zero.
- [ ] Registrar R$ 140 em despesas no mesmo período; conferir movimento líquido de R$ 260.
- [ ] Tentar concluir ou receber duas vezes e confirmar que não há duplicação.
- [ ] Encerrar uma OS com diferença histórica de um centavo via backup sintético; exportar novamente e confirmar o valor original.
- [ ] Suspender usuário e empresa em sessões abertas e confirmar bloqueio imediato.
- [ ] Baixar um backup JSON, gerar a prévia e cancelar sem gravar.
- [ ] Executar e verificar `pg_dump` e uma restauração em banco novo.
- [ ] Repetir testes, integração PostgreSQL, build e auditoria com Node.js 24.

Até que o cenário PostgreSQL real e esta conferência sejam concluídos, a implementação deve ser tratada como pronta para validação local, não como publicação ou migração autorizada.
## Gestão, navegação móvel e instalação PWA

A Gestão é dividida em **Visão geral** e **Extrato**. A visão geral mostra indicadores e serviços concluídos; o extrato mostra recebimentos e despesas em ordem cronológica. “Serviços concluídos” é o valor contratado das OS concluídas no período. “Recebido” é o valor efetivamente registrado no caixa. OS abertas e total a receber representam a situação atual, enquanto os demais indicadores informam o período aplicado.

O botão **Filtros** mantém o período aplicado visível quando fechado. A API de resumo suporta somente `inicio` e `fim`; datas inválidas são recusadas antes da consulta. Em telas estreitas o extrato usa cartões legíveis, sem depender de rolagem horizontal.

A instalação usa os ícones PNG 192×192, 512×512 e 512×512 maskable, manifesto gerado pelo Vite PWA e service worker registrado na mesma origem. A captura de `beforeinstallprompt` ocorre desde a montagem inicial da aplicação, antes do login. O service worker não armazena API, sessão ou dados privados, e os dados dependem de conexão.

O prompt **Instalar** só aparece quando o navegador fornece `beforeinstallprompt`. No Android/Chrome, use o menu ⋮ e “Instalar aplicativo” ou “Adicionar à tela inicial” quando o prompt não estiver disponível. No iPhone/iPad, use Safari → Compartilhar → “Adicionar à Tela de Início”. A publicação no Render e a verificação em dispositivos físicos devem ser confirmadas manualmente; esta validação local não teve acesso a um navegador Android ou iPhone conectado e não inclui capturas antes/depois.

Esta melhoria não altera API, banco de dados ou dados reais.
