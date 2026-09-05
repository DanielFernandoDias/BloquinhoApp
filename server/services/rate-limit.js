import { ErroHttp } from '../errors.js';
import { hashPrivacidade } from '../security/tokens.js';

const POLITICAS = {
  LOGIN_ORIGEM: { maximo: 30, janelaMinutos: 15, bloqueioMinutos: 15 },
  LOGIN_CONTA: { maximo: 5, janelaMinutos: 15, bloqueioMinutos: 15 },
  RECUPERACAO_ORIGEM: { maximo: 10, janelaMinutos: 60, bloqueioMinutos: 60 },
  RECUPERACAO_CONTA: { maximo: 3, janelaMinutos: 60, bloqueioMinutos: 60 },
  MFA_ORIGEM: { maximo: 20, janelaMinutos: 15, bloqueioMinutos: 15 },
  MFA_CONTA: { maximo: 5, janelaMinutos: 15, bloqueioMinutos: 15 },
};

function chave(tipo, valor, pepper) {
  return hashPrivacidade(`${tipo}:${valor}`, pepper);
}

export async function verificarLimites(pool, entradas, pepper) {
  for (const [tipo, valor] of entradas) {
    const politica = POLITICAS[tipo];
    const { rows } = await pool.query('SELECT bloqueado_ate FROM limites_autenticacao WHERE chave_hash = $1', [chave(tipo, valor, pepper)]);
    if (rows[0]?.bloqueado_ate && new Date(rows[0].bloqueado_ate) > new Date()) {
      throw new ErroHttp(429, 'MUITAS_TENTATIVAS', 'Aguarde antes de tentar novamente.');
    }
    if (!politica) throw new Error(`Política de limite desconhecida: ${tipo}`);
  }
}

export async function registrarTentativas(pool, entradas, pepper) {
  for (const [tipo, valor] of entradas) {
    const politica = POLITICAS[tipo];
    await pool.query(`
      INSERT INTO limites_autenticacao (chave_hash, tipo, tentativas, janela_iniciada_em, atualizado_em)
      VALUES ($1, $2, 1, now(), now())
      ON CONFLICT (chave_hash) DO UPDATE SET
        tentativas = CASE
          WHEN limites_autenticacao.janela_iniciada_em < now() - make_interval(mins => $3)
            THEN 1 ELSE limites_autenticacao.tentativas + 1 END,
        janela_iniciada_em = CASE
          WHEN limites_autenticacao.janela_iniciada_em < now() - make_interval(mins => $3)
            THEN now() ELSE limites_autenticacao.janela_iniciada_em END,
        bloqueado_ate = CASE
          WHEN (CASE WHEN limites_autenticacao.janela_iniciada_em < now() - make_interval(mins => $3)
                     THEN 1 ELSE limites_autenticacao.tentativas + 1 END) >= $4
            THEN now() + make_interval(mins => $5) ELSE limites_autenticacao.bloqueado_ate END,
        atualizado_em = now()
    `, [chave(tipo, valor, pepper), tipo, politica.janelaMinutos, politica.maximo, politica.bloqueioMinutos]);
  }
}

export async function limparTentativaConta(pool, tipo, valor, pepper) {
  await pool.query('DELETE FROM limites_autenticacao WHERE chave_hash = $1', [chave(tipo, valor, pepper)]);
}
