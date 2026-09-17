import 'dotenv/config';
import { z } from 'zod';
import { isIP } from 'node:net';

const booleano = z.string().optional().transform((valor) => valor === 'true');
const proxies = z.string().default('0').transform((valor, contexto) => {
  if (valor === '0') return false;
  if (valor === 'render-single-proxy') return valor;
  const enderecos = valor.split(',').map(item => item.trim());
  const valido = enderecos.every(item => {
    const partes = item.split('/');
    const versao = isIP(partes[0]);
    return versao && partes.length <= 2 && (partes.length === 1 ||
      (/^\d+$/.test(partes[1]) && Number(partes[1]) > 0 && Number(partes[1]) <= (versao === 4 ? 32 : 128)));
  });
  if (!valido) {
    contexto.addIssue({ code: 'custom', message: 'Use 0 ou IPs/CIDRs explícitos dos proxies confiáveis.' });
    return z.NEVER;
  }
  return enderecos;
});

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  PORT: z.preprocess((valor) => valor === '' ? undefined : valor, z.coerce.number().int().min(1).max(65535).optional()),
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
  TRUST_PROXY: proxies,
  DATABASE_SSL: booleano,
  DATABASE_CA_CERT: z.string().optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
  EMAIL_PROVIDER: z.enum(['local', 'smtp', 'resend']).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  RESEND_API_URL: z.string().url().default('https://api.resend.com/emails'),
  MERCADO_PAGO_CLIENT_ID: z.string().optional(),
  MERCADO_PAGO_CLIENT_SECRET: z.string().optional(),
  MERCADO_PAGO_REDIRECT_URI: z.string().url().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_SECURE: booleano,
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().default('Bloquinho <no-reply@localhost>'),
}).superRefine((dados, contexto) => {
  const campo = dados.NODE_ENV === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  if (!dados[campo]) contexto.addIssue({ code: 'custom', path: [campo], message: 'URL do banco ausente' });
  if (dados.TRUST_PROXY === 'render-single-proxy' && dados.NODE_ENV !== 'production') contexto.addIssue({ code: 'custom', path: ['TRUST_PROXY'], message: 'render-single-proxy só é permitido em produção.' });
});

export function carregarConfig(ambiente = process.env) {
  const resultado = schema.safeParse(ambiente);
  if (!resultado.success) {
    const campos = resultado.error.issues.map((item) => item.path.join('.') || 'configuração').join(', ');
    throw new Error(`Configuração inválida ou ausente: ${campos}. Consulte .env.example.`);
  }
  const config = resultado.data;
  const provedorEmail = config.EMAIL_PROVIDER || (config.SMTP_HOST ? 'smtp' : config.NODE_ENV === 'development' ? 'local' : 'smtp');
  if (config.NODE_ENV === 'production' && provedorEmail === 'smtp' && !config.SMTP_HOST) throw new Error('SMTP_HOST é obrigatório em produção.');
  if (provedorEmail === 'resend' && !config.RESEND_API_KEY) throw new Error('RESEND_API_KEY é obrigatório quando EMAIL_PROVIDER=resend.');
  if (provedorEmail === 'resend' && config.RESEND_API_URL.startsWith('https://') === false) throw new Error('RESEND_API_URL deve usar HTTPS.');
  if (config.NODE_ENV === 'production' && !config.DATABASE_SSL) throw new Error('DATABASE_SSL=true é obrigatório em produção.');
  const origem = new URL(config.APP_ORIGIN);
  if (origem.username || origem.password || origem.search || origem.hash || origem.pathname !== '/' ||
      (config.NODE_ENV === 'production' && origem.protocol !== 'https:')) {
    throw new Error('APP_ORIGIN deve ser uma origem sem caminho ou credenciais e usar HTTPS em produção.');
  }
  return {
    ambiente: config.NODE_ENV,
    porta: config.PORT ?? config.API_PORT,
    host: config.NODE_ENV === 'production' || config.PORT !== undefined ? '0.0.0.0' : '127.0.0.1',
    origem: origem.origin,
    databaseUrl: config.NODE_ENV === 'test' ? config.TEST_DATABASE_URL : config.DATABASE_URL,
    migrationsDatabaseUrl: config.NODE_ENV === 'test'
      ? (config.TEST_MIGRATIONS_DATABASE_URL || config.TEST_DATABASE_URL)
      : (config.MIGRATIONS_DATABASE_URL || config.DATABASE_URL),
    databaseSsl: config.DATABASE_SSL ? { rejectUnauthorized: true, ...(config.DATABASE_CA_CERT ? { ca: config.DATABASE_CA_CERT } : {}) } : false,
    databasePoolMax: config.DATABASE_POOL_MAX,
    sessionSecret: config.SESSION_SECRET,
    tokenPepper: config.TOKEN_PEPPER,
    mfaEncryptionKey: config.MFA_ENCRYPTION_KEY,
    sessionIdleMs: config.SESSION_IDLE_MINUTES * 60_000,
    sessionAbsoluteMs: config.SESSION_ABSOLUTE_HOURS * 3_600_000,
    trustProxy: config.TRUST_PROXY === 'render-single-proxy' ? 1 : config.TRUST_PROXY,
    smtp: {
      host: config.SMTP_HOST || '', port: config.SMTP_PORT, secure: config.SMTP_SECURE,
      user: config.SMTP_USER || '', password: config.SMTP_PASSWORD || '', from: config.SMTP_FROM,
    },
    email: { provider: provedorEmail, resendApiKey: config.RESEND_API_KEY || '', resendApiUrl: config.RESEND_API_URL },
    mercadoPago: { clientId: config.MERCADO_PAGO_CLIENT_ID || '', clientSecret: config.MERCADO_PAGO_CLIENT_SECRET || '', redirectUri: config.MERCADO_PAGO_REDIRECT_URI || '' },
  };
}
