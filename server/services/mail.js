import fs from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';

export function criarServicoEmail(config) {
  const transporte = config.smtp.host ? nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.password } : undefined,
  }) : null;

  return {
    async enviar({ para, assunto, texto }) {
      if (transporte) {
        await transporte.sendMail({ from: config.smtp.from, to: para, subject: assunto, text: texto });
        return;
      }
      if (config.ambiente === 'production') throw new Error('O envio SMTP não está configurado.');
      const diretorio = path.resolve('.local', 'mailbox');
      await fs.mkdir(diretorio, { recursive: true });
      const arquivo = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID()}.json`;
      await fs.writeFile(path.join(diretorio, arquivo), JSON.stringify({ para, assunto, texto, capturadoEm: new Date().toISOString() }, null, 2), { encoding: 'utf8', mode: 0o600 });
    },
  };
}
