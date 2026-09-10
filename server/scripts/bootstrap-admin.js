import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { carregarConfig } from '../config.js';
import { criarPool, emTransacao } from '../db.js';
import { normalizarEmail } from '../security/email.js';
import { hashToken } from '../security/tokens.js';
import { criarTokenAutenticacao } from '../services/auth-tokens.js';
import { auditar } from '../services/audit.js';
import { criarServicoEmail } from '../services/mail.js';

export async function bootstrapAdmin({ config, pool, email, nome, emailNormalizado, reenviar = false }) {
  const resultado = await emTransacao(pool, async (cliente) => {
    const existente = await cliente.query('SELECT id, situacao, administrador_sistema FROM usuarios WHERE email_normalizado = $1 FOR UPDATE', [emailNormalizado]);
    if (existente.rows[0] && !existente.rows[0].administrador_sistema) throw new Error('O e-mail já pertence a uma conta que não é administradora.');
    if (existente.rows[0] && existente.rows[0].situacao === 'ATIVO') throw new Error('A conta administrativa já foi ativada.');
    if (existente.rows[0] && !reenviar) throw new Error('A conta administrativa está pendente. Use --reenviar para invalidar o link anterior e enviar outro.');
    const usuario = existente.rows[0] || (await cliente.query(`INSERT INTO usuarios (nome, email_normalizado, situacao, administrador_sistema) VALUES ($1, $2, 'PENDENTE', true) RETURNING id`, [nome, emailNormalizado])).rows[0];
    if (!existente.rows[0]) await auditar(cliente, { ator: usuario.id, acao: 'ADMIN_INICIAL_CRIADO', alvoTipo: 'USUARIO', alvoId: usuario.id, detalhes: { procedimento: 'bootstrap-controlado' } });
    const token = await criarTokenAutenticacao(cliente, { usuarioId: usuario.id, finalidade: 'ATIVACAO', pepper: config.tokenPepper });
    if (existente.rows[0]) await auditar(cliente, { ator: usuario.id, acao: 'ADMIN_ATIVACAO_REENVIADA', alvoTipo: 'USUARIO', alvoId: usuario.id, detalhes: { procedimento: 'reenvio-controlado', tokensAnterioresInvalidados: true } });
    return { token, reenvio: Boolean(existente.rows[0]) };
  }, { isolamento: 'SERIALIZABLE' });
  const link = `${config.origem}/ativar?token=${encodeURIComponent(resultado.token)}`;
  await email.enviar({ para: emailNormalizado, assunto: 'Ativação do administrador do Bloquinho', texto: `Ative a conta administrativa em até 48 horas: ${link}\n\nDepois do primeiro login, configure e confirme o MFA antes de acessar /admin.`, idempotencia: `admin-ativacao:${hashToken(resultado.token, config.tokenPepper)}` });
  return { reenvio: resultado.reenvio };
}

function argumento(nome) { const indice = process.argv.indexOf(`--${nome}`); return indice >= 0 ? process.argv[indice + 1] : null; }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const nome = String(process.env.ADMIN_NOME || argumento('nome') || '').trim();
  const emailNormalizado = normalizarEmail(process.env.ADMIN_EMAIL || argumento('email'));
  if (!nome) throw new Error('Informe explicitamente --nome "Nome do administrador".');
  const config = carregarConfig();
  const pool = criarPool(config);
  try {
    const resultado = await bootstrapAdmin({ config, pool, email: criarServicoEmail(config), nome, emailNormalizado, reenviar: process.argv.includes('--reenviar') });
    console.log(resultado.reenvio ? 'Ativação administrativa reenviada para conta pendente.' : 'Conta administrativa criada e ativação enviada.');
  } finally { await pool.end(); }
}
