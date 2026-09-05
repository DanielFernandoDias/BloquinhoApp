import test from 'node:test';
import assert from 'node:assert/strict';
import { paraCentavos, paraMilesimos, subtotalCentavos } from '../../domain/financeiro.js';

test('valores financeiros são convertidos sem ponto flutuante',()=>{
  assert.equal(paraCentavos('346.65'),34665n);
  assert.equal(paraCentavos(0),0n);
  assert.equal(paraMilesimos('1.5'),1500n);
  assert.equal(subtotalCentavos(1500n,1555n),2333n);
  assert.throws(()=>paraCentavos(undefined),/Informe/);
  assert.throws(()=>paraCentavos('1.001'),/casas decimais/);
});

test('arredondamento de itens ocorre individualmente, em meio centavo para cima',()=>{
  const a=subtotalCentavos(1500n,1555n);const b=subtotalCentavos(1500n,1555n);
  assert.equal(a+b,4666n);
});
