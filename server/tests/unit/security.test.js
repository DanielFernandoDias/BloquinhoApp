import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarEmail } from '../../security/email.js';
import { criarHashSenha, conferirSenha } from '../../security/passwords.js';
import { hashToken, novoToken } from '../../security/tokens.js';

test('política de e-mail é determinística sem regras específicas de provedor',()=>{assert.equal(normalizarEmail('  Usuario+Tag@EXAMPLE.COM '),'usuario+tag@example.com');assert.throws(()=>normalizarEmail('invalido'),/válido/);});
test('Argon2id aceita senha longa, não armazena texto e verifica conta ausente',async()=>{const senha='uma senha longa de gerenciador '.repeat(8);const hash=await criarHashSenha(senha);assert.match(hash,/^\$argon2id\$/);assert.equal(hash.includes(senha),false);assert.equal(await conferirSenha(hash,senha),true);assert.equal(await conferirSenha(hash,'senha errada'),false);assert.equal(await conferirSenha(null,senha),false);});
test('tokens aleatórios são armazenados somente por HMAC',()=>{const token=novoToken();const hash=hashToken(token,'pepper-com-mais-de-trinta-e-dois-caracteres');assert.notEqual(hash,token);assert.equal(hash.length,64);assert.equal(hashToken(token,'pepper-com-mais-de-trinta-e-dois-caracteres'),hash);});
