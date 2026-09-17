import path from 'node:path';
import { fileURLToPath } from 'node:url';
import connectPgSimple from 'connect-pg-simple';
import { csrfSync } from 'csrf-sync';
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import { tratarErro } from './errors.js';
import { criarMiddlewaresAuth } from './middleware/auth.js';
import { criarRotasAdmin } from './routes/admin.js';
import { criarRotasAuth } from './routes/auth.js';
import { criarRotasImportacao } from './routes/importacao.js';
import { criarRotasCompras } from './routes/compras.js';
import { criarRotasOperacionais } from './routes/operacional.js';
import { criarRotasVendas } from './routes/vendas.js';
import { criarRotasConciliacao } from './routes/conciliacao.js';
import { criarRotasMercadoPago } from './routes/mercado-pago.js';
import { criarServicoEmail } from './services/mail.js';

export function criarAplicacao({ config, pool, mercadoPagoFetch }) {
  const app = express();
  const PgStore = connectPgSimple(session);
  const csrf = csrfSync();
  const auth = criarMiddlewaresAuth({ pool, config });
  const email = criarServicoEmail(config);

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({
    contentSecurityPolicy: config.ambiente === 'production' ? undefined : false,
    crossOriginEmbedderPolicy: false,
  }));
  app.use(express.json({ limit: '20mb', strict: true }));
  app.locals.pronto = true;
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store, private');
    res.set('Pragma', 'no-cache');
    next();
  });
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/ready', async (_req, res) => {
    try {
      if (!app.locals.pronto) return res.status(503).json({ status: 'indisponivel' });
      await pool.query({ text: 'SELECT 1', query_timeout: 2000 });
      if (!app.locals.pronto) return res.status(503).json({ status: 'indisponivel' });
      return res.json({ status: 'pronto' });
    } catch {
      return res.status(503).json({ status: 'indisponivel' });
    }
  });
  app.use(session({
    name: 'bloquinho.sid',
    store: new PgStore({ pool, tableName: 'user_sessions', createTableIfMissing: false }),
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      secure: config.ambiente === 'production',
      sameSite: 'lax',
      maxAge: config.sessionIdleMs,
      path: '/',
    },
  }));

  app.use('/api/auth', criarRotasAuth({ pool, config, email, auth, csrf }));
  app.use('/api', csrf.csrfSynchronisedProtection);
  app.use('/api/admin', criarRotasAdmin({ pool, config, email, auth }));
  app.use('/api', criarRotasImportacao({ pool, auth }));
  app.use('/api', criarRotasCompras({ pool, auth }));
  app.use('/api', criarRotasVendas({ pool, auth }));
  app.use('/api', criarRotasConciliacao({ pool, auth }));
  app.use('/api', criarRotasMercadoPago({ pool, config, auth, fetchImpl: mercadoPagoFetch }));
  app.use('/api', criarRotasOperacionais({ pool, auth }));

  if (config.ambiente === 'production') {
    const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('/{*caminho}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((_req, res) => res.status(404).json({ erro: { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' } }));
  app.use(tratarErro);
  return app;
}
