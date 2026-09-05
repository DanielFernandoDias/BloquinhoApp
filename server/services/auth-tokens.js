import { novoToken, hashToken } from '../security/tokens.js';

const EXPIRACOES = { ATIVACAO: '48 hours', RECUPERACAO_SENHA: '30 minutes' };

export async function criarTokenAutenticacao(cliente, { usuarioId, finalidade, pepper }) {
  const token = novoToken();
  await cliente.query(
    `UPDATE tokens_autenticacao SET usado_em = COALESCE(usado_em, now())
      WHERE usuario_id = $1 AND finalidade = $2 AND usado_em IS NULL`,
    [usuarioId, finalidade],
  );
  await cliente.query(
    `INSERT INTO tokens_autenticacao (usuario_id, finalidade, token_hash, expira_em)
     VALUES ($1, $2, $3, now() + $4::interval)`,
    [usuarioId, finalidade, hashToken(token, pepper), EXPIRACOES[finalidade]],
  );
  return token;
}

export async function consumirTokenAutenticacao(cliente, { token, finalidade, pepper }) {
  const { rows } = await cliente.query(
    `SELECT t.id, t.usuario_id, u.email_normalizado, u.nome, u.administrador_sistema
       FROM tokens_autenticacao t
       JOIN usuarios u ON u.id = t.usuario_id
      WHERE t.token_hash = $1 AND t.finalidade = $2
        AND t.usado_em IS NULL AND t.expira_em > now()
        AND u.situacao <> 'SUSPENSO'
      FOR UPDATE OF t, u`,
    [hashToken(token, pepper), finalidade],
  );
  if (!rows[0]) return null;
  await cliente.query('UPDATE tokens_autenticacao SET usado_em = now() WHERE id = $1', [rows[0].id]);
  return rows[0];
}
