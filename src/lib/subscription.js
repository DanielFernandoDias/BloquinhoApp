import { auth } from './auth.js';

const TRIAL_DIAS = 14;

export const planos = {
  trial: { nome: 'Teste grátis', valor: 'R$ 0', limiteOS: 30, limiteClientes: 50 },
  profissional: { nome: 'Profissional', valor: 'R$ 29/mês', limiteOS: Infinity, limiteClientes: Infinity },
};

function chave(prestadorId) {
  return `mei-app-subscription:${prestadorId}`;
}

function idAtual() {
  const sessao = auth.getSessao();
  if (!sessao) throw new Error('Faça login para acessar sua assinatura.');
  return sessao.prestadorId;
}

function inicial() {
  return { plano: 'trial', inicioTeste: new Date().toISOString(), onboardingConcluido: false };
}

export const assinatura = {
  get() {
    const raw = localStorage.getItem(chave(idAtual()));
    return raw ? { ...inicial(), ...JSON.parse(raw) } : inicial();
  },

  salvar(dados) {
    const atual = assinatura.get();
    const novo = { ...atual, ...dados };
    localStorage.setItem(chave(idAtual()), JSON.stringify(novo));
    return novo;
  },

  situacao() {
    const dados = assinatura.get();
    const plano = planos[dados.plano] || planos.trial;
    const diasUsados = Math.floor((Date.now() - new Date(dados.inicioTeste).getTime()) / 86400000);
    const diasRestantes = Math.max(0, TRIAL_DIAS - diasUsados);
    return { ...dados, planoInfo: plano, diasRestantes, expirado: dados.plano === 'trial' && diasRestantes === 0 };
  },

  concluirOnboarding() {
    return assinatura.salvar({ onboardingConcluido: true });
  },

  escolherPlano(plano) {
    if (!planos[plano]) throw new Error('Plano inválido.');
    return assinatura.salvar({ plano });
  },
};
