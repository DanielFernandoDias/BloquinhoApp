let csrfToken = null;

export class ApiError extends Error {
  constructor(mensagem, { status, codigo, detalhes } = {}) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
    this.detalhes = detalhes;
  }
}

async function buscarCsrf() {
  const resposta = await fetch('/api/auth/csrf', { credentials: 'same-origin', cache: 'no-store' });
  if (!resposta.ok) throw new ApiError('Não foi possível iniciar uma sessão segura.', { status: resposta.status });
  csrfToken = (await resposta.json()).token;
  return csrfToken;
}

export function definirCsrf(token) { csrfToken = token || null; }
export function limparCsrf() { csrfToken = null; }

export async function api(caminho, { method = 'GET', body, repetirCsrf = true } = {}) {
  const inseguro = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  if (inseguro && !csrfToken) await buscarCsrf();
  let resposta;
  try {
    resposta = await fetch(`/api${caminho}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(inseguro ? { 'x-csrf-token': csrfToken } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.', { codigo: 'REDE_INDISPONIVEL' });
  }
  if (resposta.status === 403 && repetirCsrf) {
    const falha = await resposta.clone().json().catch(() => null);
    if (falha?.erro?.codigo === 'CSRF_INVALIDO') {
      await buscarCsrf();
      return api(caminho, { method, body, repetirCsrf: false });
    }
  }
  if (resposta.status === 204) return null;
  const conteudo = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    if (resposta.status === 401) window.dispatchEvent(new Event('bloquinho:sessao-expirada'));
    throw new ApiError(conteudo?.erro?.mensagem || 'Não foi possível concluir a operação.', {
      status: resposta.status, codigo: conteudo?.erro?.codigo, detalhes: conteudo?.erro?.detalhes,
    });
  }
  return conteudo;
}
