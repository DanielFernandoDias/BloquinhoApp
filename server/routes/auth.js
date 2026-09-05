import express from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { emTransacao } from '../db.js';
import { ErroHttp, validacao } from '../errors.js';
import { rota } from '../middleware/async.js';
import { destruirSessao, salvarSessao } from '../middleware/auth.js';
import { normalizarEmail } from '../security/email.js';
import { criarHashSenha, conferirSenha } from '../security/passwords.js';
import { abrirSegredo, consumirCodigoRecuperacao, criarSegredoMfa, gerarCodigosRecuperacao, selarSegredo, uriMfa, verificarTotp } from '../security/mfa.js';
import { consumirTokenAutenticacao, criarTokenAutenticacao } from '../services/auth-tokens.js';
import { limparTentativaConta, registrarTentativas, verificarLimites } from '../services/rate-limit.js';
import { criarSessaoLogin, revogarSessoesDoUsuario } from '../services/sessions.js';
import { hashPrivacidade, hashToken } from '../security/tokens.js';

const loginSchema = z.object({ email: z.string(), senha: z.string().max(256) });
const tokenSenhaSchema = z.object({ token: z.string().min(20).max(200), senha: z.string().min(15).max(256) });

async function empresasDoUsuario(pool, usuarioId) {
  const { rows } = await pool.query(`
    SELECT e.id, e.nome, ue.papel
      FROM usuarios_empresas ue
      JOIN empresas e ON e.id = ue.empresa_id
     WHERE ue.usuario_id = $1 AND ue.situacao = 'ATIVO' AND e.situacao = 'ATIVA'
     ORDER BY e.nome
  `, [usuarioId]);
  return rows;
}

function respostaUsuario(usuario, empresas, req) {
  return {
    usuario: {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email_normalizado,
      administradorSistema: usuario.administrador_sistema,
      mfaSituacao: usuario.mfa_situacao,
    },
    empresas,
    empresaAtivaId: req.session.empresaId || null,
    acessoAdmin: Boolean(usuario.administrador_sistema && usuario.mfa_situacao === 'ATIVO' && req.session.mfaValidado),
    mfaPendente: Boolean(usuario.administrador_sistema && (!req.session.mfaValidado || usuario.mfa_situacao !== 'ATIVO')),
  };
}

export function criarRotasAuth({ pool, config, email, auth, csrf }) {
  const router = express.Router();

  router.get('/csrf', rota(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ token: csrf.generateToken(req) });
  }));

  router.post('/login', csrf.csrfSynchronisedProtection, rota(async (req, res) => {
    const dados = loginSchema.parse(req.body);
    const emailNormalizado = normalizarEmail(dados.email);
    const limites = [['LOGIN_ORIGEM', req.ip], ['LOGIN_CONTA', emailNormalizado]];
    await verificarLimites(pool, limites, config.tokenPepper);
    const { rows } = await pool.query('SELECT * FROM usuarios WHERE email_normalizado = $1', [emailNormalizado]);
    const usuario = rows[0];
    const senhaCorreta = await conferirSenha(usuario?.senha_hash, dados.senha);
    if (!usuario || !senhaCorreta || usuario.situacao !== 'ATIVO' || !usuario.email_verificado_em) {
      await registrarTentativas(pool, limites, config.tokenPepper);
      throw new ErroHttp(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
    }
    await limparTentativaConta(pool, 'LOGIN_CONTA', emailNormalizado, config.tokenPepper);
    const empresas = await empresasDoUsuario(pool, usuario.id);
    const empresaId = empresas.length === 1 ? empresas[0].id : null;
    const mfaValidado = !usuario.administrador_sistema;
    await criarSessaoLogin({ req, pool, config, usuario, empresaId, mfaValidado });
    res.set('Cache-Control', 'no-store');
    res.json({ ...respostaUsuario(usuario, empresas, req), csrfToken: csrf.generateToken(req, true) });
  }));

  router.post('/recuperacao', csrf.csrfSynchronisedProtection, rota(async (req, res) => {
    const emailNormalizado = normalizarEmail(z.object({ email: z.string() }).parse(req.body).email);
    const limites = [['RECUPERACAO_ORIGEM', req.ip], ['RECUPERACAO_CONTA', emailNormalizado]];
    await verificarLimites(pool, limites, config.tokenPepper);
    await registrarTentativas(pool, limites, config.tokenPepper);
    const { rows } = await pool.query("SELECT id, nome FROM usuarios WHERE email_normalizado = $1 AND situacao <> 'SUSPENSO'", [emailNormalizado]);
    if (rows[0]) {
      const token = await emTransacao(pool, (cliente) => criarTokenAutenticacao(cliente, { usuarioId: rows[0].id, finalidade: 'RECUPERACAO_SENHA', pepper: config.tokenPepper }));
      const link = `${config.origem}/recuperar-senha?token=${encodeURIComponent(token)}`;
      await email.enviar({ para: emailNormalizado, assunto: 'Recuperação de senha do Bloquinho', texto: `Use este link em até 30 minutos: ${link}\n\nSe você não fez o pedido, ignore esta mensagem.`, idempotencia: `recuperacao:${hashToken(token, config.tokenPepper)}` });
    }
    res.status(202).json({ mensagem: 'Se a conta puder ser recuperada, enviaremos as instruções por e-mail.' });
  }));

  router.post('/recuperacao/confirmar', csrf.csrfSynchronisedProtection, rota(async (req, res) => {
    const dados = tokenSenhaSchema.parse(req.body);
    const senhaHash = await criarHashSenha(dados.senha);
    const usuario = await emTransacao(pool, async (cliente) => {
      const consumido = await consumirTokenAutenticacao(cliente, { token: dados.token, finalidade: 'RECUPERACAO_SENHA', pepper: config.tokenPepper });
      if (!consumido) throw validacao('O link é inválido, já foi usado ou expirou.');
      await cliente.query('UPDATE usuarios SET senha_hash = $1, senha_alterada_em = now(), atualizado_em = now() WHERE id = $2', [senhaHash, consumido.usuario_id]);
      await revogarSessoesDoUsuario(cliente, consumido.usuario_id);
      return consumido;
    }, { isolamento: 'SERIALIZABLE' });
    res.json({ mensagem: 'Senha alterada. Faça login novamente.', usuarioId: usuario.usuario_id });
  }));

  router.post('/ativacao', csrf.csrfSynchronisedProtection, rota(async (req, res) => {
    const dados = tokenSenhaSchema.parse(req.body);
    const senhaHash = await criarHashSenha(dados.senha);
    await emTransacao(pool, async (cliente) => {
      const consumido = await consumirTokenAutenticacao(cliente, { token: dados.token, finalidade: 'ATIVACAO', pepper: config.tokenPepper });
      if (!consumido) throw validacao('O convite é inválido, já foi usado ou expirou.');
      await cliente.query(`
        UPDATE usuarios SET senha_hash = $1, email_verificado_em = now(), senha_alterada_em = now(),
               situacao = 'ATIVO', atualizado_em = now()
         WHERE id = $2 AND situacao = 'PENDENTE'
      `, [senhaHash, consumido.usuario_id]);
    }, { isolamento: 'SERIALIZABLE' });
    res.json({ mensagem: 'Conta ativada. Faça login para continuar.' });
  }));

  router.get('/sessao', auth.exigirUsuario, rota(async (req, res) => {
    const empresas = await empresasDoUsuario(pool, req.usuario.id);
    if (req.session.empresaId && !empresas.some((empresa) => empresa.id === req.session.empresaId)) {
      req.session.empresaId = null;
      await salvarSessao(req);
    }
    res.set('Cache-Control', 'no-store');
    res.json(respostaUsuario(req.usuario, empresas, req));
  }));

  router.post('/empresa-ativa', csrf.csrfSynchronisedProtection, auth.exigirUsuario, rota(async (req, res) => {
    const { empresaId } = z.object({ empresaId: z.string().uuid() }).parse(req.body);
    const empresas = await empresasDoUsuario(pool, req.usuario.id);
    if (!empresas.some((empresa) => empresa.id === empresaId)) throw new ErroHttp(403, 'ACESSO_NEGADO', 'Você não possui vínculo ativo com esta empresa.');
    req.session.empresaId = empresaId;
    await salvarSessao(req);
    res.json({ empresaAtivaId: empresaId });
  }));

  router.post('/mfa/preparar', csrf.csrfSynchronisedProtection, auth.exigirUsuario, rota(async (req, res) => {
    if (!req.usuario.administrador_sistema) throw new ErroHttp(403, 'ACESSO_NEGADO', 'MFA administrativo não disponível para esta conta.');
    if (req.usuario.mfa_situacao === 'ATIVO') throw validacao('O MFA já está ativo.');
    const segredo = criarSegredoMfa();
    const selado = await selarSegredo(segredo, config.mfaEncryptionKey);
    await pool.query("UPDATE usuarios SET mfa_segredo_selado = $1, mfa_situacao = 'PENDENTE', atualizado_em = now() WHERE id = $2", [selado, req.usuario.id]);
    const uri = uriMfa(segredo, req.usuario.email_normalizado);
    res.set('Cache-Control', 'no-store');
    res.json({ segredo, qrCode: await QRCode.toDataURL(uri) });
  }));

  router.post('/mfa/confirmar', csrf.csrfSynchronisedProtection, auth.exigirUsuario, rota(async (req, res) => {
    const { codigo } = z.object({ codigo: z.string().min(6).max(12) }).parse(req.body);
    const limites = [['MFA_ORIGEM', req.ip], ['MFA_CONTA', req.usuario.id]];
    await verificarLimites(pool, limites, config.tokenPepper);
    const { rows } = await pool.query("SELECT mfa_segredo_selado FROM usuarios WHERE id = $1 AND administrador_sistema AND mfa_situacao = 'PENDENTE'", [req.usuario.id]);
    if (!rows[0]) throw validacao('Inicie a configuração do MFA primeiro.');
    const segredo = await abrirSegredo(rows[0].mfa_segredo_selado, config.mfaEncryptionKey);
    if (!await verificarTotp(segredo, codigo)) { await registrarTentativas(pool, limites, config.tokenPepper); throw validacao('Código MFA inválido.'); }
    const recuperacao = await gerarCodigosRecuperacao();
    await pool.query("UPDATE usuarios SET mfa_situacao = 'ATIVO', mfa_recuperacao_hashes = $1::jsonb, atualizado_em = now() WHERE id = $2", [JSON.stringify(recuperacao.hashes), req.usuario.id]);
    await criarSessaoLogin({ req, pool, config, usuario: req.usuario, empresaId: req.session.empresaId || null, mfaValidado: true });
    await limparTentativaConta(pool, 'MFA_CONTA', req.usuario.id, config.tokenPepper);
    res.set('Cache-Control', 'no-store');
    res.json({ mensagem: 'MFA ativado.', codigosRecuperacao: recuperacao.codigos });
  }));

  router.post('/mfa/verificar', csrf.csrfSynchronisedProtection, auth.exigirUsuario, rota(async (req, res) => {
    const { codigo } = z.object({ codigo: z.string().min(6).max(32) }).parse(req.body);
    const limites = [['MFA_ORIGEM', req.ip], ['MFA_CONTA', req.usuario.id]];
    await verificarLimites(pool, limites, config.tokenPepper);
    if (!req.usuario.administrador_sistema || req.usuario.mfa_situacao !== 'ATIVO') throw new ErroHttp(403, 'ACESSO_NEGADO', 'O MFA não está ativo.');
    const validado = await emTransacao(pool, async (cliente) => {
      const { rows } = await cliente.query('SELECT mfa_segredo_selado, mfa_recuperacao_hashes FROM usuarios WHERE id = $1 FOR UPDATE', [req.usuario.id]);
      const segredo = await abrirSegredo(rows[0].mfa_segredo_selado, config.mfaEncryptionKey);
      if (await verificarTotp(segredo, codigo)) return true;
      const recuperacao = await consumirCodigoRecuperacao(rows[0].mfa_recuperacao_hashes, codigo);
      if (!recuperacao.valido) return false;
      await cliente.query('UPDATE usuarios SET mfa_recuperacao_hashes = $1::jsonb, atualizado_em = now() WHERE id = $2', [JSON.stringify(recuperacao.restantes), req.usuario.id]);
      return true;
    }, { isolamento: 'SERIALIZABLE' });
    if (!validado) { await registrarTentativas(pool, limites, config.tokenPepper); throw validacao('Código MFA inválido.'); }
    await criarSessaoLogin({ req, pool, config, usuario: req.usuario, empresaId: req.session.empresaId || null, mfaValidado: true });
    await limparTentativaConta(pool, 'MFA_CONTA', req.usuario.id, config.tokenPepper);
    res.json({ mensagem: 'Segundo fator validado.' });
  }));

  router.post('/logout', csrf.csrfSynchronisedProtection, rota(async (req, res) => {
    if (req.sessionID) await pool.query('UPDATE sessoes_usuario SET revogada_em = COALESCE(revogada_em, now()) WHERE sid = $1', [req.sessionID]);
    csrf.revokeToken(req);
    await destruirSessao(req);
    res.clearCookie('bloquinho.sid', { httpOnly: true, sameSite: 'lax', secure: config.ambiente === 'production', path: '/' });
    res.status(204).end();
  }));

  return router;
}
