// Fecha o listener antes do pool para permitir que requisições em andamento terminem.
export function configurarEncerramento({ servidor, pool, app, processo = process, prazoMs = 10_000 }) {
  let encerramento;
  function encerrar() {
    if (encerramento) return encerramento;
    app.locals.pronto = false;
    const limite = setTimeout(() => {
      servidor.closeAllConnections();
      processo.exit(1);
    }, prazoMs);
    limite.unref();
    encerramento = new Promise((resolve, reject) => {
      servidor.close(erro => erro ? reject(erro) : resolve());
    }).then(() => pool.end()).then(() => {
      processo.exitCode = 0;
    }).catch(() => {
      console.error('Falha ao encerrar a API.');
      processo.exitCode = 1;
    }).finally(() => {
      clearTimeout(limite);
      processo.removeListener('SIGINT', encerrar);
      processo.removeListener('SIGTERM', encerrar);
    });
    return encerramento;
  }
  processo.on('SIGINT', encerrar);
  processo.on('SIGTERM', encerrar);
  return encerrar;
}
