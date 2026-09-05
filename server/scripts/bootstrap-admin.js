import process from 'node:process';
import { carregarConfig } from '../config.js';
import { criarPool, emTransacao } from '../db.js';
import { normalizarEmail } from '../security/email.js';
import { criarTokenAutenticacao } from '../services/auth-tokens.js';
import { auditar } from '../services/audit.js';
import { criarServicoEmail } from '../services/mail.js';

function argumento(nome) {
  const indice = process.argv.indexOf(`--${nome}`);
  return indice >= 0 ? process.argv[indice + 1] : null;
}

const nome = String(argumento('nome') || '').trim();
const emailNormalizado = normalizarEmail(argumento('email'));
if (!nome) throw new Error('Informe explicitamente --nome "Nome do administrador".');

const config = carregarConfig();
const pool = criarPool(config);
try {
  const token = await emTransacao(pool, async (cliente) => {
    const existente = await cliente.query('SELECT id, administrador_sistema FROM usuarios WHERE email_normalizado = $1 FOR UPDATE', [emailNormalizado]);
    if (existente.rows[0]) {
      if (!existente.rows[0].administrador_sistema) throw new Error('O e-mail já pertence a uma conta que não é administradora.');
      throw new Error('A conta administrativa já foi criada. Use recuperação de senha se necessário.');
    }
    const { rows } = await cliente.query(`
      INSERT INTO usuarios (nome, email_normalizado, situacao, administrador_sistema)
      VALUES ($1, $2, 'PENDENTE', true) RETURNING id
    `, [nome, emailNormalizado]);
    await auditar(cliente, { ator: rows[0].id, acao: 'ADMIN_INICIAL_CRIADO', alvoTipo: 'USUARIO', alvoId: rows[0].id, detalhes: { procedimento: 'bootstrap-controlado' } });
    return criarTokenAutenticacao(cliente, { usuarioId: rows[0].id, finalidade: 'ATIVACAO', pepper: config.tokenPepper });
  }, { isolamento: 'SERIALIZABLE' });
  const link = `${config.origem}/ativar?token=${encodeURIComponent(token)}`;
  await criarServicoEmail(config).enviar({ para: emailNormalizado, assunto: 'Ativação do administrador do Bloquinho', texto: `Ative a conta administrativa em até 48 horas: ${link}\n\nDepois do primeiro login, configure e confirme o MFA antes de acessar /admin.` });
  console.log(`Conta administrativa criada para ${emailNormalizado}. A ativação foi enviada pelo transporte de e-mail configurado.`);
} finally {
  await pool.end();
}
