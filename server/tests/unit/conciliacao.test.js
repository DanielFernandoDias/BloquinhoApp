import test from 'node:test';
import assert from 'node:assert/strict';
import { lerArquivoFinanceiro } from '../../services/conciliacao.js';

test('CSV financeiro aceita formato brasileiro e preserva sinais em centavos', () => {
  const itens = lerArquivoFinanceiro({ origem:'CSV', conteudo:'data;descricao;valor\n15/09/2026;Recebimento;1.234,56\n16/09/2026;Tarifa;-12,34\n' });
  assert.equal(itens.length,2); assert.equal(itens[0].valorCentavos,123456n); assert.equal(itens[1].valorCentavos,-1234n);
});

test('CSV aceita cabeçalhos fora de ordem, aspas e mapeamento revisado', () => {
  const itens = lerArquivoFinanceiro({ origem:'CSV', conteudo:'Histórico;Identificador;Data lançamento;Montante\n"Serviço; urgente";abc-1;15/09/2026;1.234,56\n', mapeamento:{ data:'Data lançamento', descricao:'Histórico', valor:'Montante', identificador:'Identificador', delimitador:'PONTO_VIRGULA', formatoData:'DD/MM/AAAA' } });
  assert.equal(itens.length, 1); assert.equal(itens[0].linha, 2); assert.equal(itens[0].descricao, 'Serviço; urgente'); assert.equal(itens[0].identificadorBanco, 'abc-1'); assert.equal(itens[0].valorCentavos, 123456n);
});

test('CSV aceita crédito e débito separados e identifica linhas contraditórias', () => {
  const itens = lerArquivoFinanceiro({ origem:'CSV', conteudo:'Data,Descrição,Crédito,Débito\n2026-09-15,Receita,100.00,\n2026-09-16,Despesa,,12.34\n', mapeamento:{ data:'Data', descricao:'Descrição', credito:'Crédito', debito:'Débito', delimitador:'VIRGULA', formatoData:'AAAA-MM-DD' } });
  assert.deepEqual(itens.map((item) => item.valorCentavos), [10000n, -1234n]);
  assert.throws(() => lerArquivoFinanceiro({ origem:'CSV', conteudo:'Data,Descrição,Crédito,Débito\n2026-09-15,Inválida,10,5\n', mapeamento:{ data:'Data', descricao:'Descrição', credito:'Crédito', debito:'Débito' } }), /Linha 2/);
});

test('CSV rejeita coluna ausente, valor inválido e data sem formato seguro', () => {
  assert.throws(() => lerArquivoFinanceiro({ origem:'CSV', conteudo:'Data,Descrição,Valor\n15/09/2026,Teste,10\n', mapeamento:{ data:'Data', descricao:'Descrição', valor:'Ausente' } }), /não existe/i);
  assert.throws(() => lerArquivoFinanceiro({ origem:'CSV', conteudo:'Data,Descrição,Valor\n09/15/2026,Teste,10\n', mapeamento:{ data:'Data', descricao:'Descrição', valor:'Valor', formatoData:'AUTO' } }), /Linha 2/);
  assert.throws(() => lerArquivoFinanceiro({ origem:'CSV', conteudo:'Data,Descrição,Valor\n2026-09-15,Teste,abc\n', mapeamento:{ data:'Data', descricao:'Descrição', valor:'Valor' } }), /Linha 2/);
});
test('CSV rejeita data ambígua e OFX sem transações', () => {
  assert.throws(()=>lerArquivoFinanceiro({ origem:'CSV', conteudo:'data,descricao,valor\n09/15/2026,Teste,10.00\n' }));
  assert.throws(()=>lerArquivoFinanceiro({ origem:'OFX', conteudo:'OFXHEADER:100\nDATA:OFXSGML\n<OFX></OFX>' }));
});

test('OFX aceita data bancária sem horário e respeita fuso quando informado', () => {
  const cabecalho = 'OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\n\n';
  const arquivo = `${cabecalho}<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST><STMTTRN><DTPOSTED>20260915<TRNAMT>-10.00<FITID>data-sem-hora<NAME>Débito</STMTTRN><STMTTRN><DTPOSTED>20260915143000.000[-3:BRT]<TRNAMT>20.00<FITID>com-fuso<NAME>Crédito</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const itens = lerArquivoFinanceiro({ origem:'OFX', conteudo:arquivo });
  assert.equal(itens.length, 2);
  assert.equal(itens[0].dataHora, '2026-09-15T12:00:00.000Z');
  assert.equal(itens[1].dataHora, '2026-09-15T17:30:00.000Z');
  assert.equal(itens[0].valorCentavos, -1000n);
  assert.throws(() => lerArquivoFinanceiro({ origem:'OFX', conteudo:`${cabecalho}<OFX><BANKTRANLIST><STMTTRN><DTPOSTED>20260230<TRNAMT>1<FITID>invalida<NAME>Teste</STMTTRN></BANKTRANLIST></OFX>` }), /data inválida/i);
});
test('CSV permite escolher a linha do cabeçalho após um resumo', () => {
  const conteudo = 'INITIAL_BALANCE;CREDITS;DEBITS;FINAL_BALANCE\n0;4.567,55;-3.753,68;813,87\n\nRELEASE_DATE;TRANSACTION_TYPE;REFERENCE_ID;TRANSACTION_NET_AMOUNT;PARTIAL_BALANCE\n01/09/2026;Pix recebido MONICA CANDIDA DOURADO;175753E+11;160;160\n01/09/2026;Pagamento com QR Pix;175754E+11;-14,5;145,5\n';
  const itens = lerArquivoFinanceiro({ origem: 'CSV', conteudo, mapeamento: { linhaCabecalho: 4, data: 'RELEASE_DATE', descricao: 'TRANSACTION_TYPE', identificador: 'REFERENCE_ID', valor: 'TRANSACTION_NET_AMOUNT', delimitador: 'PONTO_VIRGULA', formatoData: 'DD/MM/AAAA' } });
  assert.equal(itens.length, 2);
  assert.equal(itens[0].linha, 5);
  assert.equal(itens[0].valorCentavos, 16000n);
  assert.equal(itens[1].valorCentavos, -1450n);
  assert.equal(itens[0].identificadorBanco, '175753E+11');
});
test('CSV aceita datas brasileiras com hífen', () => {
  const itens = lerArquivoFinanceiro({ origem: 'CSV', conteudo: 'data;descricao;valor\n01-09-2026;Receita;160,00\n', mapeamento: { formatoData: 'AUTO' } });
  assert.equal(itens[0].dataHora, '2026-09-01T12:00:00.000Z');
  assert.equal(itens[0].valorCentavos, 16000n);
});
