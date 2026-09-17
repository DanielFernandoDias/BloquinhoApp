export class ErroHttp extends Error {
  constructor(status, codigo, mensagem, detalhes = undefined) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
    this.detalhes = detalhes;
  }
}

export const naoEncontrado = (mensagem = 'Recurso nÃƒÆ’Ã‚Â£o encontrado.') => new ErroHttp(404, 'NAO_ENCONTRADO', mensagem);
export const proibido = (mensagem = 'Acesso negado.') => new ErroHttp(403, 'ACESSO_NEGADO', mensagem);
export const conflito = (mensagem) => new ErroHttp(409, 'CONFLITO', mensagem);
export const validacao = (mensagem, detalhes) => new ErroHttp(400, 'DADOS_INVALIDOS', mensagem, detalhes);

export function tratarErro(erro, req, res, _next) {
  if (erro?.name === 'ZodError') {
    return res.status(400).json({ erro: { codigo: 'DADOS_INVALIDOS', mensagem: 'Revise os campos informados.', detalhes: erro.issues } });
  }
  if (erro?.code === 'EBADCSRFTOKEN' || erro?.code === 'INVALID_CSRF_TOKEN') {
    return res.status(403).json({ erro: { codigo: 'CSRF_INVALIDO', mensagem: 'A sessÃƒÆ’Ã‚Â£o de formulÃƒÆ’Ã‚Â¡rio expirou. Atualize a pÃƒÆ’Ã‚Â¡gina.' } });
  }
  if (erro?.code === '23505') return res.status(409).json({ erro: { codigo: 'CONFLITO', mensagem: 'O registro jÃƒÆ’Ã‚Â¡ existe.' } });
  if (erro?.code === '23503' || erro?.code === '23514') return res.status(400).json({ erro: { codigo: 'INTEGRIDADE', mensagem: 'O relacionamento ou valor informado ÃƒÆ’Ã‚Â© invÃƒÆ’Ã‚Â¡lido.' } });
  if (erro?.code === '40001' || erro?.code === '40P01') return res.status(409).json({ erro: { codigo: 'CONCORRENCIA', mensagem: 'Os dados foram alterados ao mesmo tempo. Recarregue e tente novamente.' } });
  if (erro?.code === '22P02' || erro?.code === '22003') return res.status(400).json({ erro: { codigo: 'DADOS_INVALIDOS', mensagem: 'Um dos valores informados ÃƒÆ’Ã‚Â© invÃƒÆ’Ã‚Â¡lido.' } });
  const status = erro.status || 500;
  if (status >= 500) console.error('Erro interno da API.');
  const mensagemInterna = process.env.NODE_ENV === 'production' ? 'Não foi possível concluir a operação.' : (erro.message || 'Erro interno.');
  return res.status(status).json({ erro: { codigo: erro.codigo || 'ERRO_INTERNO', mensagem: status >= 500 ? 'NÃ£o foi possÃ­vel concluir a operaÃ§Ã£o.' : erro.message, detalhes: erro.detalhes } });
}
