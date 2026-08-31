# Guia operacional do MVP

## Antes do primeiro atendimento

1. Abra o **Perfil** pelo ícone da empresa e preencha os dados do prestador.
2. Revise a mensagem de feedback e o termo de garantia. O texto jurídico existente não foi alterado automaticamente.
3. Defina conscientemente a regra de plano. O modo Profissional atual é apenas um estado local sem cobrança; ele remove os limites simulados neste navegador.
4. Baixe um backup vazio ou inicial e guarde em outro local.
5. Cadastre os clientes e as peças usadas com frequência.

## Ordem de serviço

Em **Campo**, use **Registrar atendimento**. É possível selecionar ou cadastrar o cliente, registrar endereço, serviço, agendamento, mão de obra, peças e detalhes técnicos.

Uma peça cadastrada dentro da OS é salva imediatamente no catálogo. Cancelar ou excluir a OS não exclui a peça. Cada item inserido guarda uma cópia do nome, código, unidade, quantidade, custo e preço praticado; futuras mudanças no catálogo não alteram a OS.

Estados disponíveis:

- Novo ou agendado: pode ser editado e iniciado.
- Em andamento: pode ser editado, colocado em espera por peça ou concluído.
- Aguardando peça: pode ser editado e retomado.
- Concluído: itens e valores ficam bloqueados; recebimentos posteriores continuam disponíveis.
- Cancelado: histórico preservado. Recebimentos existentes continuam no caixa e não há estorno automático.

Uma OS sem conclusão, garantia, recebimento ou despesa vinculada pode ser excluída definitivamente. Uma OS com histórico deve ser cancelada para preservar todos os lançamentos.

## Conclusão e pagamento

Confira o valor da mão de obra e o total. Marque a confirmação explícita antes de concluir. Se o total for zero, marque também que o serviço é gratuito.

O pagamento pode ficar pendente, ser parcial ou integral. Um recebimento parcial mostra o saldo e permite registrar a quitação mais tarde. O sistema rejeita valores acima do saldo e usa uma chave de idempotência para impedir duplicidade por clique repetido.

Depois de salvar, o app tenta abrir o WhatsApp com a mensagem configurada. O envio só ocorre após confirmação do usuário no WhatsApp. Falhas no telefone, pop-up ou PDF não desfazem a conclusão e não criam novo recebimento. O documento pode ser baixado separadamente; `wa.me` não anexa arquivos automaticamente.

## Gestão

Os filtros incluem as duas datas e usam `America/Sao_Paulo`.

- **Serviços concluídos** usa a data/hora de conclusão e representa produção.
- **Entradas e saídas** usa a data/hora do recebimento ou pagamento e representa caixa.
- **Saldo de movimentação** é recebido menos despesas pagas. Não representa lucro líquido nem saldo bancário.
- **Total a receber atual** não depende do filtro do período.

O cadastro de despesa representa um valor já pago. Comprar ou usar uma peça não cria despesa automaticamente; registre a saída somente quando o pagamento realmente ocorrer.

Se a Gestão indicar um recebimento antigo sem data, use **Conferir recebimento** somente depois de confirmar a data e a forma reais. A regularização converte o valor legado em uma entrada datada sem somar o valor novamente. Se a data não for conhecida, mantenha a pendência aberta.

## Rotina de backup

- Baixe um backup ao final de cada dia de operação e antes de qualquer correção ampla.
- Mantenha pelo menos duas cópias fora do aparelho usado no atendimento.
- Para restaurar, selecione o arquivo, confira as quantidades e confirme a substituição.
- Backups atuais incompletos, com vínculos inválidos ou movimentações sem data são rejeitados antes de substituir os dados. Backups antigos passam por migração explícita das coleções que ainda não existiam.
- Depois da restauração, confira uma OS, um recebimento e uma despesa. Se houver erro, use **Desfazer última restauração**.

## Checklist para 01/09/2026

- [ ] Decidir entre infraestrutura centralizada ou piloto local em um único dispositivo.
- [ ] Se o piloto local for aprovado, escolher um único navegador/aparelho e proibir limpeza dos dados.
- [ ] Resolver ou desativar conscientemente os limites simulados do plano.
- [ ] Preencher dados do prestador e revisar mensagem e garantia.
- [ ] Cadastrar clientes e peças iniciais.
- [ ] Executar uma OS de teste com pagamento parcial e quitação.
- [ ] Registrar uma despesa de teste e conferir o período na Gestão.
- [ ] Exportar, restaurar e conferir um backup no ambiente de teste.
- [ ] Guardar o primeiro backup operacional fora do aparelho.

## Bloqueios para uso real compartilhado

Ainda não há backend, autenticação real, sincronização entre dispositivos nem backup de servidor. Até uma decisão de infraestrutura, esta versão não deve ser apresentada como segura para operação compartilhada. Um piloto local também depende de aprovação explícita.
