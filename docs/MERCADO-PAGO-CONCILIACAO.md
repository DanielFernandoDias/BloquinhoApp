# Mercado Pago: consulta e conciliação

Esta integração consulta exclusivamente o relatório **Dinheiro em conta** do Mercado Pago (`settlement_report`). Ela não cria pagamentos, cobranças, Pix, links, transferências, saques ou reembolsos.

## Dados importados

O sincronizador lista e baixa arquivos CSV já disponíveis na lista de relatórios pelos endpoints:

- `GET /v1/account/settlement_report/list`
- `GET /v1/account/settlement_report/{file_name}`

Cada linha usa `SETTLEMENT_DATE` (ou `TRANSACTION_DATE`), `SETTLEMENT_NET_AMOUNT`, `SETTLEMENT_CURRENCY`, `TRANSACTION_TYPE`, `SOURCE_ID` e `EXTERNAL_REFERENCE`. O parser aceita os separadores `;` e `,` usados na configuração de relatórios. Somente BRL é aceito. `SETTLEMENT_NET_AMOUNT` é o impacto líquido do evento no dinheiro em conta; não é receita bruta.

`SOURCE_ID` identifica a operação Mercado Pago, mas a mesma operação pode ter mais de um evento econômico. A deduplicação usa uma chave do evento (`SOURCE_ID`, tipo, data, valor e referência), e não apenas `SOURCE_ID`. Linhas sem identificador confiável não são descartadas automaticamente e exigem revisão ao comparar períodos sobrepostos.

## Conciliação automática

Ela só confirma um recebimento quando há a referência externa exata e única no recebimento interno. Atualmente o contrato é a chave de idempotência `mercado-pago:<EXTERNAL_REFERENCE>`, com mesma direção e valor. A interface ainda não oferece um fluxo para cadastrar essa referência; portanto, a conciliação automática não está disponível de ponta a ponta para usuários finais. Data e valor iguais nunca confirmam um vínculo automaticamente.

## OAuth e configuração

Cadastre uma URL de retorno estática no painel Mercado Pago e configure o mesmo valor em `MERCADO_PAGO_REDIRECT_URI`. O callback é `/api/mercado-pago/callback`; em desenvolvimento Vite encaminha `/api` para `API_PROXY_TARGET`. Produção exige origem HTTPS.

O token OAuth é selado no servidor. O código não pede um `scope` explícito; o consentimento e os scopes efetivos são definidos pela aplicação Mercado Pago e devem ser revisados no painel antes de conectar uma conta.
