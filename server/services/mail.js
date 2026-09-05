import fs from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';

export function criarServicoEmail(config, { fetchImpl = globalThis.fetch } = {}) {
  const provider = config.email?.provider || (config.smtp?.host ? 'smtp' : ['development', 'test'].includes(config.ambiente) ? 'local' : 'smtp');
  const transporte = provider === 'smtp' && config.smtp?.host ? nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.password } : undefined,
  }) : null;

  async function enviarResend({ para, assunto, texto, idempotencia }) {
    try {
      const resposta = await fetchImpl(config.email.resendApiUrl, {
        method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${config.email.resendApiKey}`, ...(idempotencia ? { 'Idempotency-Key': idempotencia } : {}) },
        body: JSON.stringify({ from: config.smtp.from, to: [para], subject: assunto, text: texto }),
      });
      if (!resposta.ok) throw new Error('provider');
    } catch {
      throw new Error('Não foi possível enviar o e-mail.');
    }
  }

  return {
    async enviar({ para, assunto, texto, idempotencia }) {
      if (provider === 'resend') return enviarResend({ para, assunto, texto, idempotencia });
      if (provider === 'smtp' && transporte) {
        await transporte.sendMail({ from: config.smtp.from, to: para, subject: assunto, text: texto });
        return;
      }
      if (provider !== 'local' || !['development', 'test'].includes(config.ambiente)) throw new Error('O provedor de e-mail não está configurado.');
      const diretorio = path.resolve('.local', 'mailbox');
      await fs.mkdir(diretorio, { recursive: true });
      const arquivo = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID()}.json`;
      await fs.writeFile(path.join(diretorio, arquivo), JSON.stringify({ para, assunto, texto, capturadoEm: new Date().toISOString() }, null, 2), { encoding: 'utf8', mode: 0o600 });
    },
  };
}
