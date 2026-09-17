# Backup v10

O formato v10 amplia o v9 com os atendimentos de venda. Ele exporta o tipo do atendimento, itens historicos de venda, unidades fisicas de equipamento e seus estados, preparacoes internas, reservas, consumos, devolucoes, regularizacoes, complementacoes de custo, recebimentos e chaves de idempotencia ja existentes.

Na restauracao, todos os identificadores sao remapeados para a empresa de destino autorizada. Os registros historicos sao inseridos diretamente na transacao: uma venda concluida nao consome o estoque novamente, uma preparacao nao baixa pecas outra vez e um recebimento nao gera nova receita. O mesmo arquivo e identificado pelo seu hash e nao e importado duas vezes.

Backups v1 a v9 continuam aceitos. Arquivos anteriores ao v10 nao precisam conter colecoes de vendas; seus atendimentos permanecem como `SERVICO`. A pre-visualizacao aponta conflitos de configuracao de estoque e referencias invalidas sao rejeitadas antes da confirmacao. A confirmacao e transacional, inclusive para os mapeamentos de importacao.

O backup nao substitui a aplicacao de migrations no banco local de uso diario nem a validacao manual da interface. Fluxos de devolucao pos-venda continuam fora deste formato operacional.
