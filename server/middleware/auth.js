import { ErroHttp, proibido } from '../errors.js';
import { hashPrivacidade } from '../security/tokens.js';

export function criarMiddlewaresAuth({ pool, config }) {
  async function exigirUsuario(req, _res, next) {
    try {
      if (!req.session?.usuarioId) throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Faça login para continuar.');
      const { rows } = await pool.query(`
        SELECT u.id, u.nome, u.email_normalizado, u.situacao, u.administrador_sistema, u.mfa_situacao,
               s.expira_absolutamente_em, s.revogada_em
          FROM sessoes_usuario s
          JOIN usuarios u ON u.id = s.usuario_id
         WHERE s.sid = $1 AND s.usuario_id = $2
      `, [req.sessionID, req.session.usuarioId]);
      const registro = rows[0];
      if (!registro || registro.revogada_em || registro.situacao !== 'ATIVO' || new Date(registro.expira_absolutamente_em) <= new Date()) {
        await destruirSessao(req);
        throw new ErroHttp(401, 'SESSAO_INVALIDA', 'Sua sessão expirou. Faça login novamente.');
      }
      await pool.query('UPDATE sessoes_usuario SET ultima_atividade_em = now() WHERE sid = $1', [req.sessionID]);
      req.usuario = registro;
      next();
    } catch (erro) {
      next(erro);
    }
  }

  async function exigirEmpresa(req, _res, next) {
    try {
      if (!req.session?.empresaId) throw proibido('Selecione uma empresa ativa.');
      const { rows } = await pool.query(`
        SELECT e.id, e.nome, e.situacao, ue.papel
          FROM usuarios_empresas ue
          JOIN empresas e ON e.id = ue.empresa_id
         WHERE ue.usuario_id = $1 AND ue.empresa_id = $2
           AND ue.situacao = 'ATIVO' AND e.situacao = 'ATIVA'
      `, [req.usuario.id, req.session.empresaId]);
      if (!rows[0]) throw proibido('Você não possui vínculo ativo com esta empresa.');
      req.empresa = rows[0];
      next();
    } catch (erro) {
      next(erro);
    }
  }

  function exigirResponsavel(req, _res, next) {
    if (req.empresa?.papel !== 'RESPONSAVEL') return next(proibido('Esta operação exige o papel de responsável pela empresa.'));
    return next();
  }

  function exigirAdmin(req, _res, next) {
    if (!req.usuario?.administrador_sistema || req.usuario.mfa_situacao !== 'ATIVO' || req.session.mfaValidado !== true) {
      return next(proibido('Acesso administrativo exige MFA validado.'));
    }
    return next();
  }

  function dadosAuditoria(req) {
    return {
      ator: req.usuario.id,
      ipHash: hashPrivacidade(req.ip, config.tokenPepper),
    };
  }

  return { exigirUsuario, exigirEmpresa, exigirResponsavel, exigirAdmin, dadosAuditoria };
}

export function destruirSessao(req) {
  return new Promise((resolve) => {
    if (!req.session) return resolve();
    req.session.destroy(() => resolve());
  });
}

export function regenerarSessao(req) {
  return new Promise((resolve, reject) => req.session.regenerate((erro) => (erro ? reject(erro) : resolve())));
}

export function salvarSessao(req) {
  return new Promise((resolve, reject) => req.session.save((erro) => (erro ? reject(erro) : resolve())));
}
