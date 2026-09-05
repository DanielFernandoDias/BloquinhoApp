export function validarBancoTeste(env) {
  const campos = ['TEST_DATABASE_URL', 'TEST_MIGRATIONS_DATABASE_URL', 'TEST_DATABASE_APP_ROLE'];
  if (campos.some(campo => !env[campo])) throw new Error('Configure as três variáveis do banco exclusivo de testes.');
  let app, migracao, desenvolvimento;
  try {
    app = new URL(env.TEST_DATABASE_URL);
    migracao = new URL(env.TEST_MIGRATIONS_DATABASE_URL);
    desenvolvimento = [env.DATABASE_URL, env.MIGRATIONS_DATABASE_URL].filter(Boolean).map(url => new URL(url));
  } catch { throw new Error('Configuração de banco inválida; credenciais omitidas.'); }
  if (!/test/i.test(app.pathname) || desenvolvimento.some(url => url.pathname === app.pathname)) {
    throw new Error('O banco de testes deve ser exclusivo e diferente do desenvolvimento.');
  }
  if (app.hostname !== migracao.hostname || app.port !== migracao.port || app.pathname !== migracao.pathname) {
    throw new Error('Aplicação e migrations de teste devem apontar para o mesmo banco.');
  }
  if (decodeURIComponent(app.username) !== env.TEST_DATABASE_APP_ROLE) throw new Error('Papel de teste divergente.');
}
