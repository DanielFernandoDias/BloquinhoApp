import { Algorithm, hash, verify } from '@node-rs/argon2';
import { validacao } from '../errors.js';

const opcoes = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

// Hash de texto fictício, sem relação com qualquer conta, usado para que um
// login inexistente também execute Argon2id e não revele cadastro pelo tempo.
const HASH_FICTICIO = '$argon2id$v=19$m=19456,t=2,p=1$4XRDVhRGMymX3X3QTl4iTA$PdeflCI3xegZz9gCpL36fsgLKIiMT1OD3RVhQNF0v2Q';

export function validarSenha(senha) {
  if (typeof senha !== 'string' || senha.length < 12) throw validacao('A senha deve ter pelo menos 12 caracteres.');
  if (senha.length > 256) throw validacao('A senha deve ter no máximo 256 caracteres.');
  return senha;
}

export function criarHashSenha(senha) {
  return hash(validarSenha(senha), opcoes);
}

export async function conferirSenha(hashSalvo, senha) {
  if (typeof senha !== 'string') return false;
  try {
    const confere = await verify(hashSalvo || HASH_FICTICIO, senha);
    return Boolean(hashSalvo && confere);
  } catch {
    return false;
  }
}

export function criarHashSecreto(valor) {
  return hash(valor, opcoes);
}

export async function conferirHashSecreto(hashSalvo, valor) {
  try {
    return await verify(hashSalvo, valor);
  } catch {
    return false;
  }
}
