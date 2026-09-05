import { hashPrivacidade } from '../security/tokens.js';
import { regenerarSessao, salvarSessao } from '../middleware/auth.js';

export async function criarSessaoLogin({ req, pool, config, usuario, empresaId = null, mfaValidado = false }) {
  await regenerarSessao(req);
  req.session.usuarioId = usuario.id;
  req.session.empresaId = empresaId;
  req.session.mfaValidado = mfaValidado;
  req.session.autenticadoEm = new Date().toISOString();
  req.session.cookie.maxAge = config.sessionIdleMs;
  await salvarSessao(req);
  await pool.query(`
    INSERT INTO sessoes_usuario
      (sid, usuario_id, expira_absolutamente_em, ip_hash, user_agent_hash)
    VALUES ($1, $2, now() + make_interval(secs => $3), $4, $5)
  `, [
    req.sessionID,
    usuario.id,
    Math.floor(config.sessionAbsoluteMs / 1000),
    hashPrivacidade(req.ip, config.tokenPepper),
    hashPrivacidade(req.get('user-agent'), config.tokenPepper),
  ]);
}

export async function revogarSessoesDoUsuario(cliente, usuarioId) {
  await cliente.query('UPDATE sessoes_usuario SET revogada_em = COALESCE(revogada_em, now()) WHERE usuario_id = $1', [usuarioId]);
  await cliente.query('DELETE FROM user_sessions WHERE sid IN (SELECT sid FROM sessoes_usuario WHERE usuario_id = $1)', [usuarioId]);
}
