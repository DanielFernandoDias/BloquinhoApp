import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarDocumento, validarCnpj, validarCpf } from '../../domain/documentos.js';

test('valida CPF, CNPJ numérico e CNPJ alfanumérico sem apagar letras', () => {
  assert.equal(validarCpf('529.982.247-25'), true);
  assert.equal(validarCpf('529.982.247-24'), false);
  assert.equal(validarCnpj('04.252.011/0001-10'), true);
  assert.equal(validarCnpj('12.ABC.345/01DE-35'), true);
  assert.equal(normalizarDocumento('12.ABC.345/01DE-35'), '12ABC34501DE35');
  assert.equal(validarCnpj('12.ABC.345/01DE-34'), false);
});
