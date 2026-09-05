import { randomBytes } from 'node:crypto';
import Iron from '@hapi/iron';
import { generateSecret, generateURI, verify } from 'otplib';
import { criarHashSecreto, conferirHashSecreto } from './passwords.js';

export function criarSegredoMfa() {
  return generateSecret({ length: 20 });
}

export function uriMfa(segredo, email) {
  return generateURI({ issuer: 'Bloquinho', label: email, secret: segredo });
}

export async function verificarTotp(segredo, codigo) {
  try {
    const resultado = await verify({ secret: segredo, token: String(codigo || '').replace(/\s/g, ''), epochTolerance: 30 });
    return resultado.valid;
  } catch {
    return false;
  }
}

export function selarSegredo(segredo, chave) {
  return Iron.seal({ segredo }, chave, Iron.defaults);
}

export async function abrirSegredo(selado, chave) {
  const resultado = await Iron.unseal(selado, chave, Iron.defaults);
  return resultado.segredo;
}

export async function gerarCodigosRecuperacao(quantidade = 8) {
  const codigos = Array.from({ length: quantidade }, () => randomBytes(6).toString('hex').toUpperCase());
  const hashes = [];
  for (const codigo of codigos) hashes.push(await criarHashSecreto(codigo));
  return { codigos, hashes };
}

export async function consumirCodigoRecuperacao(hashes, codigo) {
  const normalizado = String(codigo || '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  for (let indice = 0; indice < hashes.length; indice += 1) {
    if (await conferirHashSecreto(hashes[indice], normalizado)) {
      return { valido: true, restantes: hashes.filter((_, atual) => atual !== indice) };
    }
  }
  return { valido: false, restantes: hashes };
}
