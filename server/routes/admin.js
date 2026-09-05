import express from 'express';
import { z } from 'zod';
import { emTransacao } from '../db.js';
import { conflito, naoEncontrado, validacao } from '../errors.js';
import { rota } from '../middleware/async.js';
import { normalizarEmail } from '../security/email.js';
import { criarTokenAutenticacao } from '../services/auth-tokens.js';
import { auditar } from '../services/audit.js';
import { revogarSessoesDoUsuario } from '../services/sessions.js';
import { hashPrivacidade, hashToken } from '../security/tokens.js';

const filtroSchema = z.object({ busca: z.string().max(100).optional().default(''), situacao: z.enum(['PENDENTE', 'ATIVO', 'SUSPENSO']).optional() });
const uuidParametro = z.object({ id: z.string().uuid() });

export function criarRotasAdmin({ pool, config, email, auth }) {
  const router = express.Router();
  router.use(auth.exigirUsuario, auth.exigirAdmin);

  router.get('/usuarios', rota(async (req, res) => {
    const filtro = filtroSchema.parse(req.query);
    const busca = `%${filtro.busca.trim()}%`;
    const { rows } = await pool.query(`
      SELECT u.id, u.nome, u.email_normalizado AS email, u.situacao, u.administrador_sistema,
             u.mfa_situacao, u.criado_em,
             COALESCE(jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'papel', ue.papel, 'situacao', ue.situacao))
               FILTER (WHERE e.id IS NOT NULL), '[]'::jsonb) AS empresas
        FROM usuarios u
        LEFT JOIN usuarios_empresas ue ON ue.usuario_id = u.id
        LEFT JOIN empresas e ON e.id = ue.empresa_id
       WHERE ($1 = '%%' OR u.nome ILIKE $1 OR u.email_normalizado ILIKE $1)
         AND ($2::text IS NULL OR u.situacao = $2)
       GROUP BY u.id
       ORDER BY u.criado_em DESC
       LIMIT 200
    `, [busca, filtro.situacao || null]);
    res.json(rows);
  }));

  router.get('/empresas', rota(async (req, res) => {
    const busca = `%${String(req.query.busca || '').trim()}%`;
    const situacao = req.query.situacao ? z.enum(['ATIVA', 'SUSPENSA']).parse(req.query.situacao) : null;
    const { rows } = await pool.query(`
      SELECT e.id, e.nome, e.documento, e.situacao, e.criado_em,
             count(ue.usuario_id)::integer AS total_usuarios
        FROM empresas e
        LEFT JOIN usuarios_empresas ue ON ue.empresa_id = e.id
       WHERE ($1 = '%%' OR e.nome ILIKE $1 OR e.documento ILIKE $1)
         AND ($2::text IS NULL OR e.situacao = $2)
       GROUP BY e.id ORDER BY e.criado_em DESC LIMIT 200
    `, [busca, situacao]);
    res.json(rows);
  }));

  router.post('/empresas', rota(async (req, res) => {
    const dados = z.object({ nome: z.string().trim().min(1).max(160), documento: z.string().trim().max(50).optional().default('') }).parse(req.body);
    const auditoria = auth.dadosAuditoria(req);
    const empresa = await emTransacao(pool, async (cliente) => {
      const { rows } = await cliente.query('INSERT INTO empresas (nome, documento) VALUES ($1, $2) RETURNING id, nome, documento, situacao, criado_em', [dados.nome, dados.documento]);
      await cliente.query('INSERT INTO configuracoes_empresa (empresa_id, nome, documento) VALUES ($1, $2, $3)', [rows[0].id, dados.nome, dados.documento]);
      await auditar(cliente, { ...auditoria, acao: 'EMPRESA_CRIADA', alvoTipo: 'EMPRESA', alvoId: rows[0].id, detalhes: { nome: dados.nome } });
      return rows[0];
    });
    res.status(201).json(empresa);
  }));

  router.post('/empresas/:id/convites', rota(async (req, res) => {
    const { id: empresaId } = uuidParametro.parse(req.params);
    const dados = z.object({ nome: z.string().trim().min(1).max(160), email: z.string() }).parse(req.body);
    const emailNormalizado = normalizarEmail(dados.email);
    const auditoria = auth.dadosAuditoria(req);
    const resultado = await emTransacao(pool, async (cliente) => {
      const empresa = await cliente.query("SELECT id, nome FROM empresas WHERE id = $1 AND situacao = 'ATIVA' FOR UPDATE", [empresaId]);
      if (!empresa.rows[0]) throw naoEncontrado('Empresa ativa não encontrada.');
      let usuario = await cliente.query('SELECT id, situacao, email_verificado_em FROM usuarios WHERE email_normalizado = $1 FOR UPDATE', [emailNormalizado]);
      let criado = false;
      if (!usuario.rows[0]) {
        usuario = await cliente.query(`
          INSERT INTO usuarios (nome, email_normalizado, situacao)
          VALUES ($1, $2, 'PENDENTE') RETURNING id, situacao, email_verificado_em
        `, [dados.nome, emailNormalizado]);
        criado = true;
      }
      if (usuario.rows[0].situacao === 'SUSPENSO') throw conflito('A conta informada está suspensa.');
      await cliente.query(`
        INSERT INTO usuarios_empresas (usuario_id, empresa_id, papel, situacao)
        VALUES ($1, $2, 'RESPONSAVEL', 'ATIVO')
        ON CONFLICT (usuario_id, empresa_id) DO UPDATE SET papel = 'RESPONSAVEL', situacao = 'ATIVO', atualizado_em = now()
      `, [usuario.rows[0].id, empresaId]);
      let token = null;
      if (!usuario.rows[0].email_verificado_em) token = await criarTokenAutenticacao(cliente, { usuarioId: usuario.rows[0].id, finalidade: 'ATIVACAO', pepper: config.tokenPepper });
      await auditar(cliente, {
        ...auditoria, acao: 'RESPONSAVEL_CONVIDADO', alvoTipo: 'USUARIO', alvoId: usuario.rows[0].id,
        detalhes: { empresaId, contaCriada: criado },
      });
      return { usuarioId: usuario.rows[0].id, empresa: empresa.rows[0], token, jaAtivo: Boolean(usuario.rows[0].email_verificado_em) };
    }, { isolamento: 'SERIALIZABLE' });
    const texto = resultado.token
      ? `Você foi convidado para administrar ${resultado.empresa.nome} no Bloquinho. Ative a conta em até 48 horas: ${config.origem}/ativar?token=${encodeURIComponent(resultado.token)}`
      : `Seu acesso à empresa ${resultado.empresa.nome} foi habilitado no Bloquinho.`;
    const idempotencia = resultado.token
      ? `convite:${hashToken(resultado.token, config.tokenPepper)}`
      : `acesso:${hashPrivacidade(`${resultado.usuarioId}:${empresaId}`, config.tokenPepper)}`;
    await email.enviar({ para: emailNormalizado, assunto: `Convite para ${resultado.empresa.nome}`, texto, idempotencia });
    res.status(201).json({ usuarioId: resultado.usuarioId, email: emailNormalizado, conviteEnviado: true, contaJaAtiva: resultado.jaAtivo });
  }));

  router.patch('/usuarios/:id/situacao', rota(async (req, res) => {
    const { id } = uuidParametro.parse(req.params);
    const { situacao } = z.object({ situacao: z.enum(['ATIVO', 'SUSPENSO']) }).parse(req.body);
    if (id === req.usuario.id && situacao === 'SUSPENSO') throw validacao('O administrador não pode suspender a própria sessão.');
    const auditoria = auth.dadosAuditoria(req);
    const usuario = await emTransacao(pool, async (cliente) => {
      const { rows, rowCount } = await cliente.query(`
        UPDATE usuarios SET situacao = $1, atualizado_em = now()
         WHERE id = $2 AND email_verificado_em IS NOT NULL
         RETURNING id, nome, email_normalizado AS email, situacao
      `, [situacao, id]);
      if (!rowCount) throw naoEncontrado('Usuário ativo ou suspenso não encontrado.');
      if (situacao === 'SUSPENSO') await revogarSessoesDoUsuario(cliente, id);
      await auditar(cliente, { ...auditoria, acao: situacao === 'SUSPENSO' ? 'USUARIO_SUSPENSO' : 'USUARIO_REATIVADO', alvoTipo: 'USUARIO', alvoId: id });
      return rows[0];
    });
    res.json(usuario);
  }));

  router.patch('/empresas/:id/situacao', rota(async (req, res) => {
    const { id } = uuidParametro.parse(req.params);
    const { situacao } = z.object({ situacao: z.enum(['ATIVA', 'SUSPENSA']) }).parse(req.body);
    const auditoria = auth.dadosAuditoria(req);
    const empresa = await emTransacao(pool, async (cliente) => {
      const { rows, rowCount } = await cliente.query('UPDATE empresas SET situacao = $1, atualizado_em = now() WHERE id = $2 RETURNING id, nome, situacao', [situacao, id]);
      if (!rowCount) throw naoEncontrado('Empresa não encontrada.');
      await auditar(cliente, { ...auditoria, acao: situacao === 'SUSPENSA' ? 'EMPRESA_SUSPENSA' : 'EMPRESA_REATIVADA', alvoTipo: 'EMPRESA', alvoId: id });
      return rows[0];
    });
    res.json(empresa);
  }));

  router.get('/auditoria', rota(async (req, res) => {
    const { rows } = await pool.query(`
      SELECT a.id, a.acao, a.alvo_tipo, a.alvo_id, a.detalhes, a.criado_em,
             jsonb_build_object('id', u.id, 'nome', u.nome, 'email', u.email_normalizado) AS ator
        FROM auditoria_admin a JOIN usuarios u ON u.id = a.ator_usuario_id
       ORDER BY a.criado_em DESC LIMIT 500
    `);
    res.json(rows);
  }));

  return router;
}
