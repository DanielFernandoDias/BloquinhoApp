// Autenticação SIMULADA, só pra validar o fluxo de login/cadastro no frontend
// antes de existir backend. Senha guardada em texto puro de propósito —
// isso NUNCA deve ir pra produção, é só um placeholder de UX. Quando o
// backend (mei-app) estiver no ar, isso é trocado por chamadas reais de
// /auth/cadastro e /auth/login, com JWT guardado no lugar da sessão local.

const AUTH_KEY = 'mei-app-auth';
const DEMO_PRESTADOR_ID = 'demo-prestador';

function uid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function load() {
  const raw = localStorage.getItem(AUTH_KEY);
  return raw ? JSON.parse(raw) : { contas: [], sessao: null };
}

function save(data) {
  localStorage.setItem(AUTH_KEY, JSON.stringify(data));
}

export const auth = {
  getSessao() {
    return load().sessao;
  },

  cadastrar({ nome, email, senha }) {
    const data = load();
    const jaExiste = data.contas.some((c) => c.email.toLowerCase() === email.toLowerCase());
    if (jaExiste) {
      throw new Error('Já existe uma conta com esse e-mail.');
    }
    const conta = { prestadorId: uid(), nome, email, senha };
    data.contas.push(conta);
    data.sessao = { prestadorId: conta.prestadorId, nome: conta.nome, email: conta.email };
    save(data);
    return data.sessao;
  },

  login({ email, senha }) {
    const data = load();
    const conta = data.contas.find(
      (c) => c.email.toLowerCase() === email.toLowerCase() && c.senha === senha,
    );
    if (!conta) {
      throw new Error('E-mail ou senha incorretos.');
    }
    data.sessao = { prestadorId: conta.prestadorId, nome: conta.nome, email: conta.email };
    save(data);
    return data.sessao;
  },

  entrarComoDemo() {
    const data = load();
    data.sessao = { prestadorId: DEMO_PRESTADOR_ID, nome: 'Conta demo', email: 'demo@mei-app.com' };
    save(data);
    return data.sessao;
  },

  logout() {
    const data = load();
    data.sessao = null;
    save(data);
  },
};
