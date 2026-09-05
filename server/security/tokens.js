import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function novoToken() {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token, pepper) {
  return createHmac('sha256', pepper).update(String(token)).digest('hex');
}

export function hashPrivacidade(valor, pepper) {
  return createHmac('sha256', pepper).update(String(valor || '')).digest('hex');
}

export function hashConteudo(valor) {
  return createHash('sha256').update(valor).digest('hex');
}

export function comparacaoConstante(a, b) {
  const esquerdo = Buffer.from(String(a));
  const direito = Buffer.from(String(b));
  return esquerdo.length === direito.length && timingSafeEqual(esquerdo, direito);
}
