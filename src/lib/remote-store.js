import { api as requisitar, ApiError } from './api.js';

async function api(caminho, opcoes) {
  const geracao = geracaoCache;
  const resultado = await requisitar(caminho, opcoes);
  if (geracao !== geracaoCache) throw new ApiError('A sessão ou empresa mudou. Recarregue os dados.', { codigo: 'CONTEXTO_ALTERADO' });
  return resultado;
}

export const UNIDADES_PECA=['UNIDADE','METRO','QUILOGRAMA'];
export const CATEGORIAS_DESPESA=['Peças e materiais','Combustível e deslocamento','Ferramentas e manutenção','Serviços de terceiros','Aluguel e estrutura','Água, energia, telefone e internet','Taxas e impostos','Pró-labore','Outras despesas'];
export function calcularTotalItens(itens=[]){return Math.round(itens.reduce((s,item)=>s+Math.round(Number(item.quantidade||0)*Number(item.valorUnitario||0)*100)/100,0)*100)/100;}
export function calcularTotalOrdem(valorServico,itens=[]){return Math.round((Number(valorServico||0)+calcularTotalItens(itens))*100)/100;}
const prestadorVazio={nome:'',documento:'',endereco:'',telefone:'',chavePix:'',imagemPerfil:'',mensagemFeedback:'',termoGarantia:''};
let cache={prestador:{...prestadorVazio},clientes:[],pecas:[],ordens:[]};let carregando=null;const assinantes=new Set();
let geracaoCache=0;
function emitir(){for(const callback of assinantes)callback();}
function substituir(lista,item){const indice=lista.findIndex(x=>x.id===item.id);if(indice>=0)lista[indice]=item;else lista.push(item);}
function valorOuZero(valor){return valor===''||valor===null||valor===undefined?0:valor;}
function itensParaApi(itens=[]){return itens.map(i=>({...(typeof i.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(i.id)?{id:i.id}:{}),pecaId:i.pecaId||null,nome:i.nome,codigo:i.codigo||'',unidade:i.unidade,quantidade:i.quantidade,custoUnitario:valorOuZero(i.custoUnitario),valorUnitario:valorOuZero(i.valorUnitario)}));}
function ordemParaApi(dados){return{...dados,valorServico:valorOuZero(dados.valorServico),itens:itensParaApi(dados.itens)};}
async function carregarTudo(){const geracao=geracaoCache;const[prestador,clientes,pecas,ordens]=await Promise.all([api('/empresa'),api('/clientes'),api('/pecas'),api('/ordens')]);if(geracao!==geracaoCache)return cache;cache={prestador,clientes,pecas,ordens};emitir();return cache;}
async function recarregarOrdens(){cache.ordens=await api('/ordens');cache.clientes=await api('/clientes');emitir();}
function limparCache(){geracaoCache+=1;cache={prestador:{...prestadorVazio},clientes:[],pecas:[],ordens:[]};carregando=null;emitir();}
window.addEventListener('bloquinho:logout',limparCache);
window.addEventListener('bloquinho:sessao-expirada',limparCache);
window.addEventListener('bloquinho:empresa-alterada',limparCache);

export const db={
  inicializar(){if(!carregando){const promessa=carregarTudo().finally(()=>{if(carregando===promessa)carregando=null;});carregando=promessa;}return carregando;},
  subscribe(callback){assinantes.add(callback);return()=>assinantes.delete(callback);},
  getPrestador(){return cache.prestador;},
  async salvarPrestador(dados){const combinado={...cache.prestador,...dados};const body={nome:combinado.nome||'',documento:combinado.documento||'',endereco:combinado.endereco||'',telefone:combinado.telefone||'',chavePix:combinado.chavePix||'',imagemPerfil:combinado.imagemPerfil||'',mensagemFeedback:combinado.mensagemFeedback||'',termoGarantia:combinado.termoGarantia||''};const salvo=await api('/empresa',{method:'PUT',body});cache.prestador={...cache.prestador,...salvo};emitir();return cache.prestador;},
  listClientes(){return[...cache.clientes].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));},
  async criarCliente(dados){const item=await api('/clientes',{method:'POST',body:dados});substituir(cache.clientes,item);emitir();return item;},
  async atualizarCliente(id,dados){const atual=cache.clientes.find(c=>c.id===id)||{};const item=await api(`/clientes/${id}`,{method:'PUT',body:{nome:atual.nome,telefone:atual.telefone,endereco:atual.endereco,...dados}});substituir(cache.clientes,item);await recarregarOrdens();return item;},
  async historicoCliente(id){return api(`/clientes/${id}/historico`);},
  listPecas(){return[...cache.pecas].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));},
  async criarPeca(dados){const completo={codigo:'',unidade:'UNIDADE',custo:0,precoVenda:0,...dados};completo.custo=valorOuZero(completo.custo);completo.precoVenda=valorOuZero(completo.precoVenda);const item=await api('/pecas',{method:'POST',body:completo});substituir(cache.pecas,item);emitir();return item;},
  async atualizarPeca(id,dados){const atual={...(cache.pecas.find(p=>p.id===id)||{}),...dados};const item=await api(`/pecas/${id}`,{method:'PUT',body:{nome:atual.nome,codigo:atual.codigo||'',unidade:atual.unidade,custo:atual.custo,precoVenda:atual.precoVenda}});substituir(cache.pecas,item);emitir();return item;},
  async excluirPeca(id){await api(`/pecas/${id}`,{method:'DELETE'});cache.pecas=cache.pecas.filter(p=>p.id!==id);emitir();},
  listOrdens({status}={}){return cache.ordens.filter(o=>!status||o.status===status);},getOrdem(id){return cache.ordens.find(o=>o.id===id)||null;},
  async criarOrdem(dados){const item=await api('/ordens',{method:'POST',body:ordemParaApi(dados)});substituir(cache.ordens,item);emitir();return item;},
  async atualizarOrdem(id,dados){const atual=cache.ordens.find(o=>o.id===id);const item=await api(`/ordens/${id}`,{method:'PUT',body:{...ordemParaApi(dados),versao:atual?.versao}});substituir(cache.ordens,item);emitir();return item;},
  async atualizarStatusOrdem(id,status){const atual=cache.ordens.find(o=>o.id===id);const item=await api(`/ordens/${id}/status`,{method:'PATCH',body:{status,versao:atual?.versao}});substituir(cache.ordens,item);emitir();return item;},
  async excluirOrdem(id){await api(`/ordens/${id}`,{method:'DELETE'});cache.ordens=cache.ordens.filter(o=>o.id!==id);emitir();},
  async cancelarOrdem(id,motivo=''){const item=await api(`/ordens/${id}/cancelamento`,{method:'POST',body:{motivo}});substituir(cache.ordens,item);emitir();return item;},
  async concluirOrdem(id,dados){const atual=cache.ordens.find(o=>o.id===id);const resultado=await api(`/ordens/${id}/conclusao`,{method:'POST',body:{...dados,itens:itensParaApi(dados.itens??atual.itens),valorServico:valorOuZero(dados.valorServico??atual.valorServico),versao:atual?.versao}});substituir(cache.ordens,resultado.ordem);emitir();return resultado;},
  async registrarRecebimento(id,dados){const item=await api(`/ordens/${id}/recebimentos`,{method:'POST',body:dados});await recarregarOrdens();return item;},
  async regularizarRecebimentoLegado(id,dados){const item=await api(`/ordens/${id}/recebimentos/regularizar-legado`,{method:'POST',body:dados});await recarregarOrdens();return item;},
  async criarDespesa(dados){const item=await api('/despesas',{method:'POST',body:dados});emitir();return item;},
  async atualizarDespesa(id,dados){const item=await api(`/despesas/${id}`,{method:'PUT',body:dados});emitir();return item;},
  async excluirDespesa(id){await api(`/despesas/${id}`,{method:'DELETE'});emitir();},
  async resumoFinanceiro({inicio='',fim=''}){const resumo=await api(`/financeiro/resumo?inicio=${encodeURIComponent(inicio)}&fim=${encodeURIComponent(fim)}`);const porId=new Map(cache.ordens.map(o=>[o.id,o]));resumo.recebimentos=resumo.recebimentos.map(r=>{const ordem=porId.get(r.ordemServicoId);return{...r,ordem,cliente:ordem?.cliente};});resumo.despesas=resumo.despesas.map(d=>({...d,ordem:porId.get(d.ordemServicoId)}));return resumo;},
  async garantiasVencendo(dias=30){return api(`/garantias?dias=${dias}`);},async acionarGarantia(id){return api(`/garantias/${id}/acionamento`,{method:'POST',body:{}});},
  async exportarBackup(){return JSON.stringify(await api('/backup'),null,2);},
  async inspecionarBackup(entrada){return api('/importacoes/preview',{method:'POST',body:{backup:typeof entrada==='string'?JSON.parse(entrada):entrada}});},
  async restaurarBackup(preview,empresaDestinoId){const resultado=await api('/importacoes/confirmar',{method:'POST',body:{previewId:preview.previewId,empresaDestinoId,confirmarDestino:true}});await carregarTudo();return resultado;},
  diagnosticoPersistencia(){return{modo:'SERVIDOR',compartilhadoEntreDispositivos:true,autenticacaoReal:true,possuiBackupAnterior:false};},
};
