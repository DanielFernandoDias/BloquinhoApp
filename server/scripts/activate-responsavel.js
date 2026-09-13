import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { carregarConfig } from '../config.js';
import { criarPool, emTransacao } from '../db.js';
import { normalizarEmail } from '../security/email.js';
import { criarHashSenha } from '../security/passwords.js';
import { auditar } from '../services/audit.js';

export async function ativarResponsavel({ pool, email, senha, hashSenha = criarHashSenha, auditarFn = auditar }) {
  const emailNormalizado = normalizarEmail(email);
  const senhaHash = await hashSenha(senha);
  return emTransacao(pool, async (cliente) => {
    const consulta = await cliente.query(`
      SELECT u.id, u.situacao, u.administrador_sistema,
             EXISTS (
               SELECT 1 FROM usuarios_empresas ue
               JOIN empresas e ON e.id = ue.empresa_id
              WHERE ue.usuario_id = u.id AND ue.situacao = 'ATIVO' AND e.situacao = 'ATIVA'
             ) AS tem_vinculo_ativo
        FROM usuarios u
       WHERE u.email_normalizado = $1
       FOR UPDATE
    `, [emailNormalizado]);
    const usuario = consulta.rows[0];
    if (!usuario) throw new Error('RESPONSAVEL_INEXISTENTE');
    if (usuario.situacao === 'SUSPENSO') throw new Error('RESPONSAVEL_SUSPENSO');
    if (usuario.situacao === 'ATIVO') throw new Error('RESPONSAVEL_JA_ATIVO');
    if (usuario.administrador_sistema) throw new Error('ADMINISTRADOR_NAO_PERMITIDO');
    if (!usuario.tem_vinculo_ativo) throw new Error('SEM_VINCULO_EMPRESARIAL');
    await cliente.query(`
      UPDATE usuarios
         SET senha_hash = $1, email_verificado_em = now(), senha_alterada_em = now(),
             situacao = 'ATIVO', atualizado_em = now()
       WHERE id = $2 AND situacao = 'PENDENTE' AND administrador_sistema = false
    `, [senhaHash, usuario.id]);
    await cliente.query(`
      UPDATE tokens_autenticacao SET usado_em = COALESCE(usado_em, now())
       WHERE usuario_id = $1 AND finalidade = 'ATIVACAO' AND usado_em IS NULL
    `, [usuario.id]);
    await auditarFn(cliente, {
      ator: usuario.id,
      acao: 'RESPONSAVEL_HOMOLOGACAO_ATIVADO_MANUALMENTE',
      alvoTipo: 'USUARIO',
      alvoId: usuario.id,
      detalhes: { procedimento: 'ativacao-manual-homologacao' },
    });
    return { usuarioId: usuario.id };
  }, { isolamento: 'SERIALIZABLE' });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const config = carregarConfig();
  const pool = criarPool(config);
  try {
    await ativarResponsavel({ pool, email: process.env.TEST_RESPONSAVEL_EMAIL, senha: process.env.TEST_RESPONSAVEL_PASSWORD });
    console.log('Responsável pendente ativado em homologação.');
  } catch {
    console.error('Não foi possível ativar o responsável pendente.');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
