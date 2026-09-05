import { validacao } from '../errors.js';

// Política: remove espaços externos, normaliza Unicode NFKC e converte todo o
// endereço para minúsculas. Não altera pontos, tags ou regras de provedores.
export function normalizarEmail(email) {
  const normalizado = String(email || '').trim().normalize('NFKC').toLocaleLowerCase('en-US');
  if (normalizado.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizado)) throw validacao('Informe um e-mail válido.');
  return normalizado;
}
