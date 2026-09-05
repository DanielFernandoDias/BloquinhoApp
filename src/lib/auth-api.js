import { api, definirCsrf, limparCsrf } from './api.js';

let sessao = null;
let inicializada = false;
const assinantes = new Set();
function emitir() { for (const callback of assinantes) callback(sessao); }
function adaptar(dados) {
  if (!dados?.usuario) return null;
  return { ...dados, ...dados.usuario, prestadorId: dados.empresaAtivaId };
}

export const auth = {
  async inicializar() {
    try { sessao = adaptar(await api('/auth/sessao')); }
    catch (erro) { if (erro.status !== 401) throw erro; sessao = null; }
    inicializada = true; emitir(); return sessao;
  },
  estaInicializada() { return inicializada; },
  getSessao() { return sessao; },
  subscribe(callback) { assinantes.add(callback); return () => assinantes.delete(callback); },
  async login(dados) { const resultado=await api('/auth/login',{method:'POST',body:dados});definirCsrf(resultado.csrfToken);sessao=adaptar(resultado);emitir();return sessao; },
  async selecionarEmpresa(empresaId) { await api('/auth/empresa-ativa',{method:'POST',body:{empresaId}});window.dispatchEvent(new Event('bloquinho:empresa-alterada'));sessao={...sessao,empresaAtivaId:empresaId,prestadorId:empresaId};emitir();return sessao; },
  async solicitarRecuperacao(email) { return api('/auth/recuperacao',{method:'POST',body:{email}}); },
  async redefinirSenha(token,senha) { return api('/auth/recuperacao/confirmar',{method:'POST',body:{token,senha}}); },
  async ativar(token,senha) { return api('/auth/ativacao',{method:'POST',body:{token,senha}}); },
  async prepararMfa() { return api('/auth/mfa/preparar',{method:'POST',body:{}}); },
  async confirmarMfa(codigo) { const resultado=await api('/auth/mfa/confirmar',{method:'POST',body:{codigo}});sessao=adaptar(await api('/auth/sessao'));emitir();return resultado; },
  async verificarMfa(codigo) { await api('/auth/mfa/verificar',{method:'POST',body:{codigo}});sessao=adaptar(await api('/auth/sessao'));emitir();return sessao; },
  async logout() { try{await api('/auth/logout',{method:'POST',body:{}});}finally{sessao=null;limparCsrf();emitir();window.dispatchEvent(new Event('bloquinho:logout'));} },
};

window.addEventListener('bloquinho:sessao-expirada',()=>{sessao=null;limparCsrf();emitir();});
