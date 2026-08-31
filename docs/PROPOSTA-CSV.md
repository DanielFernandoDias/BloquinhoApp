# Proposta futura: importação de extrato CSV

A importação não faz parte do MVP operacional. A implementação deve começar somente depois de receber:

1. um arquivo CSV real anonimizado de cada banco usado;
2. definição das colunas de data, descrição, documento, valor e tipo;
3. regra para distinguir crédito, débito e estorno;
4. critérios de correspondência com recebimentos e despesas;
5. comportamento para lançamentos sem correspondência;
6. confirmação humana antes de conciliar;
7. chave de deduplicação composta pelo identificador do banco ou, na ausência dele, pelos campos normalizados e pela origem do arquivo.

Fluxo proposto: importar em uma área temporária, validar o formato, mostrar erros por linha, detectar duplicidades, sugerir correspondências e pedir confirmação. O arquivo nunca deve alterar OS ou movimentações automaticamente durante a leitura.
