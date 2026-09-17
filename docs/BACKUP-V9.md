# Backup v9

O formato `bloquinho-backup` v9 mantém as coleções já exportadas no v8 e acrescenta o histórico do controle de estoque: estado de ativação, movimentações de estoque, reservas, devoluções, regularizações iniciais e complementações de custo. Os itens da OS incluem o custo histórico de estoque quando ele existir.

Na restauração, os identificadores de origem são mapeados para a empresa de destino autorizada. O processo grava os registros históricos diretamente dentro de uma transação: não confirma compras, não reserva novamente peças e não executa novos consumos ou devoluções. A reimportação do mesmo arquivo é identificada pelo hash do conteúdo; mapeamentos de registros evitam duplicação.

Backups anteriores continuam aceitos. Como não possuem dados de estoque, eles não alteram a ativação do controle nem inventam reservas, custos ou consumos. Um backup v9 que declara uma ativação de estoque diferente da configuração já existente no destino é apresentado como conflito na prévia e não pode ser confirmado sem resolver a divergência.

A autoria original das regularizações e complementações não é mapeável entre empresas: na restauração o responsável registrado é o usuário autorizado que confirma a importação. Datas, valores, motivos e referências históricas são preservados.
