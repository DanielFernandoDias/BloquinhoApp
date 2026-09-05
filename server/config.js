import 'dotenv/config';
import { z } from 'zod';

const booleano = z.string().optional().transform((valor) => valor === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1).optional(),
  MIGRATIONS_DATABASE_URL: z.string().min(1).optional(),
  TEST_DATABASE_URL: z.string().min(1).optional(),
  TEST_MIGRATIONS_DATABASE_URL: z.string().min(1).optional(),
  SESSION_SECRET: z.string().min(64),
  TOKEN_PEPPER: z.string().min(32),
  MFA_ENCRYPTION_KEY: z.string().min(32),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  TRUST_PROXY: z.coerce.number().int().min(0).max(2).default(0),
  DATABASE_SSL: booleano,
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_SECURE: booleano,
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().default('Bloquinho <no-reply@localhost>'),
}).superRefine((dados, contexto) => {
  const campo = dados.NODE_ENV === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  if (!dados[campo]) contexto.addIssue({ code: 'custom', path: [campo], message: 'URL do banco ausente' });
});

export function carregarConfig(ambiente = process.env) {
  const resultado = schema.safeParse(ambiente);
  if (!resultado.success) {
    const campos = resultado.error.issues.map((item) => item.path.join('.') || 'configuração').join(', ');
    throw new Error(`Configuração inválida ou ausente: ${campos}. Consulte .env.example.`);
  }
  const config = resultado.data;
  if (config.NODE_ENV === 'production' && !config.SMTP_HOST) throw new Error('SMTP_HOST é obrigatório em produção.');
  return {
    ambiente: config.NODE_ENV,
    porta: config.API_PORT,
    origem: config.APP_ORIGIN,
    databaseUrl: config.NODE_ENV === 'test' ? config.TEST_DATABASE_URL : config.DATABASE_URL,
    migrationsDatabaseUrl: config.NODE_ENV === 'test'
      ? (config.TEST_MIGRATIONS_DATABASE_URL || config.TEST_DATABASE_URL)
      : (config.MIGRATIONS_DATABASE_URL || config.DATABASE_URL),
    databaseSsl: config.DATABASE_SSL ? { rejectUnauthorized: true } : false,
    sessionSecret: config.SESSION_SECRET,
    tokenPepper: config.TOKEN_PEPPER,
    mfaEncryptionKey: config.MFA_ENCRYPTION_KEY,
    sessionIdleMs: config.SESSION_IDLE_MINUTES * 60_000,
    sessionAbsoluteMs: config.SESSION_ABSOLUTE_HOURS * 3_600_000,
    trustProxy: config.TRUST_PROXY,
    smtp: {
      host: config.SMTP_HOST || '', port: config.SMTP_PORT, secure: config.SMTP_SECURE,
      user: config.SMTP_USER || '', password: config.SMTP_PASSWORD || '', from: config.SMTP_FROM,
    },
  };
}
