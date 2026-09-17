import { api as requisitar, ApiError } from './api.js';

async function api(caminho, opcoes) {
  const geracao = geracaoCache;
  const resultado = await requisitar(caminho, opcoes);
  if (geracao !== geracaoCache) throw new ApiError('A sessÃ£o ou empresa mudou. Recarregue os dados.', { codigo: 'CONTEXTO_ALTERADO' });
  return resultado;
}

export const UNIDADES_PECA=['UNIDADE','METRO','QUILOGRAMA'];
export const CATEGORIAS_DESPESA=['PeÃ§as e materiais','CombustÃ­vel e deslocamento','Ferramentas e manutenÃ§Ã£o','ServiÃ§os de terceiros','Aluguel e estrutura','Ãgua, energia, telefone e internet','Taxas e impostos','PrÃ³-labore','Outras despesas'];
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
function clienteParaApi(dados){return{nome:dados.nome||'',telefone:dados.telefone||'',tipoPessoa:dados.tipoPessoa||null,documento:dados.documento||'',cep:dados.cep||'',logradouro:dados.logradouro||'',numero:dados.numero||'',complemento:dados.complemento||'',bairro:dados.bairro||'',cidade:dados.cidade||'',uf:dados.uf||'',endereco:dados.endereco||''};}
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
  async criarCliente(dados){const item=await api('/clientes',{method:'POST',body:clienteParaApi(dados)});substituir(cache.clientes,item);emitir();return item;},
  async atualizarCliente(id,dados){const atual=cache.clientes.find(c=>c.id===id)||{};const item=await api(`/clientes/${id}`,{method:'PUT',body:clienteParaApi({...atual,...dados})});substituir(cache.clientes,item);await recarregarOrdens();return item;},
  async historicoCliente(id){return api(`/clientes/${id}/historico`);},
  listPecas(){return[...cache.pecas].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));},
  async criarPeca(dados){const completo={codigo:'',unidade:'UNIDADE',custo:null,precoVenda:null,tipoProduto:'PECA',marcaId:null,modeloEquipamentoId:null,codigoFabricante:'',descricao:'',observacao:'',situacao:'ATIVA',...dados};completo.custo=completo.custo===''?null:completo.custo;completo.precoVenda=completo.precoVenda===''?null:completo.precoVenda;const item=await api('/pecas',{method:'POST',body:completo});substituir(cache.pecas,item);emitir();return item;},
  async atualizarPeca(id,dados){const atual={...(cache.pecas.find(p=>p.id===id)||{}),...dados};const item=await api(`/pecas/${id}`,{method:'PUT',body:{nome:atual.nome,codigo:atual.codigo||'',unidade:atual.unidade,custo:atual.custo===''?null:atual.custo,precoVenda:atual.precoVenda===''?null:atual.precoVenda,tipoProduto:atual.tipoProduto||'PECA',marcaId:atual.marcaId||null,modeloEquipamentoId:atual.modeloEquipamentoId||null,codigoFabricante:atual.codigoFabricante||'',descricao:atual.descricao||'',observacao:atual.observacao||'',situacao:atual.situacao||'ATIVA'}});substituir(cache.pecas,item);emitir();return item;},
  listarTiposEquipamento(busca=''){return api(`/tipos-equipamento?busca=${encodeURIComponent(busca)}`);},criarTipoEquipamento(dados){return api('/tipos-equipamento',{method:'POST',body:dados});},atualizarTipoEquipamento(id,dados){return api(`/tipos-equipamento/${id}`,{method:'PUT',body:dados});},
  listarMarcas(busca=''){return api(`/marcas?busca=${encodeURIComponent(busca)}`);},criarMarca(dados){return api('/marcas',{method:'POST',body:dados});},atualizarMarca(id,dados){return api(`/marcas/${id}`,{method:'PUT',body:dados});},
  listarModelosEquipamento(busca=''){return api(`/modelos-equipamento?busca=${encodeURIComponent(busca)}`);},criarModeloEquipamento(dados){return api('/modelos-equipamento',{method:'POST',body:dados});},atualizarModeloEquipamento(id,dados){return api(`/modelos-equipamento/${id}`,{method:'PUT',body:dados});},
  listarCompatibilidadesPeca(id){return api(`/pecas/${id}/compatibilidades`);},salvarCompatibilidadePeca(id,dados){return api(`/pecas/${id}/compatibilidades`,{method:'PUT',body:dados});},removerCompatibilidadePeca(id,modeloId){return api(`/pecas/${id}/compatibilidades/${modeloId}`,{method:'DELETE'});},
  async excluirPeca(id){await api(`/pecas/${id}`,{method:'DELETE'});cache.pecas=cache.pecas.filter(p=>p.id!==id);emitir();},
  listOrdens({status}={}){return cache.ordens.filter(o=>!status||o.status===status);},getOrdem(id){return cache.ordens.find(o=>o.id===id)||null;},
  async criarOrdem(dados){const item=await api('/ordens',{method:'POST',body:ordemParaApi(dados)});substituir(cache.ordens,item);emitir();return item;},
  async atualizarOrdem(id,dados){const atual=cache.ordens.find(o=>o.id===id);const item=await api(`/ordens/${id}`,{method:'PUT',body:{...ordemParaApi(dados),versao:atual?.versao}});substituir(cache.ordens,item);emitir();return item;},
  async atualizarStatusOrdem(id,status){const atual=cache.ordens.find(o=>o.id===id);const item=await api(`/ordens/${id}/status`,{method:'PATCH',body:{status,versao:atual?.versao}});substituir(cache.ordens,item);emitir();return item;},
  async excluirOrdem(id){await api(`/ordens/${id}`,{method:'DELETE'});cache.ordens=cache.ordens.filter(o=>o.id!==id);emitir();},
  async cancelarOrdem(id,motivo=''){const item=await api(`/ordens/${id}/cancelamento`,{method:'POST',body:{motivo}});substituir(cache.ordens,item);emitir();return item;},
  async concluirOrdem(id,dados){const atual=cache.ordens.find(o=>o.id===id);const resultado=await api(`/ordens/${id}/conclusao`,{method:'POST',body:{...dados,confirmarTotal:true,itens:itensParaApi(dados.itens??atual.itens),valorServico:valorOuZero(dados.valorServico??atual.valorServico),versao:atual?.versao}});substituir(cache.ordens,resultado.ordem);emitir();return resultado;},
  async registrarRecebimento(id,dados){const item=await api(`/ordens/${id}/recebimentos`,{method:'POST',body:dados});await recarregarOrdens();return item;},
  async regularizarRecebimentoLegado(id,dados){const item=await api(`/ordens/${id}/recebimentos/regularizar-legado`,{method:'POST',body:dados});await recarregarOrdens();return item;},
  listarMeiosPagamento(){return api('/meios-pagamento');},
  criarMeioPagamento(dados){return api('/meios-pagamento',{method:'POST',body:dados});},
  atualizarMeioPagamento(id,dados){return api(`/meios-pagamento/${id}`,{method:'PUT',body:dados});},
  carregarConfiguracaoInicialMeios(){return api('/meios-pagamento/configuracao-inicial',{method:'POST',body:{}});},
  async criarDespesa(dados){const item=await api('/despesas',{method:'POST',body:dados});emitir();return item;},
  async atualizarDespesa(id,dados){const item=await api(`/despesas/${id}`,{method:'PUT',body:dados});emitir();return item;},
  async excluirDespesa(id){await api(`/despesas/${id}`,{method:'DELETE'});emitir();},
  listarDespesas({inicio='',fim=''}={}){return api(`/despesas?inicio=${encodeURIComponent(inicio)}&fim=${encodeURIComponent(fim)}`);},
  listarCategoriasDespesa(busca=''){return api(`/categorias-despesa?busca=${encodeURIComponent(busca)}`);},
  criarCategoriaDespesa(dados){return api('/categorias-despesa',{method:'POST',body:dados});},
  atualizarCategoriaDespesa(id,dados){return api(`/categorias-despesa/${id}`,{method:'PUT',body:dados});},
  listarFornecedores(busca=''){return api(`/fornecedores?busca=${encodeURIComponent(busca)}`);},
  criarFornecedor(dados){return api('/fornecedores',{method:'POST',body:dados});},
  atualizarFornecedor(id,dados){return api(`/fornecedores/${id}`,{method:'PUT',body:dados});},
  listarCompras(){return api('/compras');},criarCompra(dados){return api('/compras',{method:'POST',body:dados});},atualizarCompra(id,dados){return api(`/compras/${id}`,{method:'PUT',body:dados});},confirmarCompra(id){return api(`/compras/${id}/confirmar`,{method:'POST',body:{}});},cancelarCompra(id){return api(`/compras/${id}/cancelar`,{method:'POST',body:{}});},registrarPagamentoCompra(dados){return api('/pagamentos-compras',{method:'POST',body:dados});},consultarEstoque(){return api('/estoque');},consultarControleEstoque(){return api('/estoque/controle');},ativarControleEstoque(){return api('/estoque/ativar-controle',{method:'POST',body:{}});},regularizarEstoque(dados){return api('/estoque/regularizacoes',{method:'POST',body:dados});},complementarCustoRegularizacao(id,dados){return api(`/estoque/regularizacoes/${id}/custo`,{method:'POST',body:dados});},aplicarPecas(ordemId){return api(`/ordens/${ordemId}/estoque/aplicar`,{method:'POST',body:{}});},listarPendenciasReserva(){return api('/estoque/pendencias-reserva');},async revisarReservasOrdem(id){const ordem=await api(`/ordens/${id}/estoque/reservar`,{method:'POST',body:{}});await recarregarOrdens();return ordem;},async devolverPeca(dados){const resultado=await api('/estoque/devolucoes',{method:'POST',body:dados});await recarregarOrdens();return resultado;},
  listarVendas(){return api('/vendas');},obterVenda(id){return api(`/vendas/${id}`);},criarVenda(dados){return api('/vendas',{method:'POST',body:dados});},concluirVenda(id){return api(`/vendas/${id}/concluir`,{method:'POST',body:{}});},cancelarVenda(id,motivo=''){return api(`/vendas/${id}/cancelar`,{method:'POST',body:{motivo}});},prepararUnidadeRevenda(id,dados){return api(`/unidades-equipamento/${id}/preparacoes`,{method:'POST',body:dados});},listarPreparacoesUnidade(id){return api(`/unidades-equipamento/${id}/preparacoes`);},
  async resumoFinanceiro({inicio='',fim=''}){const resumo=await api(`/financeiro/resumo?inicio=${encodeURIComponent(inicio)}&fim=${encodeURIComponent(fim)}`);const porId=new Map(cache.ordens.map(o=>[o.id,o]));resumo.recebimentos=resumo.recebimentos.map(r=>{const ordem=porId.get(r.ordemServicoId);return{...r,ordem,cliente:ordem?.cliente};});resumo.despesas=resumo.despesas.map(d=>({...d,ordem:porId.get(d.ordemServicoId)}));return resumo;},
  async garantiasVencendo(dias=30){return api(`/garantias?dias=${dias}`);},async acionarGarantia(id){return api(`/garantias/${id}/acionamento`,{method:'POST',body:{}});},
  async exportarBackup(){return JSON.stringify(await api('/backup'),null,2);},
  listarContasConciliacao(){return api('/conciliacao/contas');},criarContaConciliacao(dados){return api('/conciliacao/contas',{method:'POST',body:dados});},atualizarContaConciliacao(id,dados){return api(`/conciliacao/contas/${id}`,{method:'PUT',body:dados});},previsualizarConciliacao(dados){return api('/conciliacao/preview',{method:'POST',body:dados});},importarConciliacao(dados){return api('/conciliacao/importacoes',{method:'POST',body:dados});},listarTransacoesConciliacao({contaId,inicio='',fim='',pagina=1,porPagina=10}){return api(`/conciliacao/transacoes?contaId=${encodeURIComponent(contaId)}&inicio=${encodeURIComponent(inicio)}&fim=${encodeURIComponent(fim)}&pagina=${pagina}&porPagina=${porPagina}`);},listarExtratoConciliado({inicio='',fim=''}){return api(`/conciliacao/extrato?inicio=${encodeURIComponent(inicio)}&fim=${encodeURIComponent(fim)}`);},confirmarConciliacao(dados){return api('/conciliacao/confirmacoes',{method:'POST',body:dados});},desfazerConciliacao(id,dados){return api(`/conciliacao/confirmacoes/${id}/desfazer`,{method:'POST',body:dados});},listarLancamentosAgrupados(id){return api(`/conciliacao/transacoes/${id}/lancamentos-agrupados`);},confirmarGrupoConciliacao(dados){return api('/conciliacao/grupos',{method:'POST',body:dados});},desfazerGrupoConciliacao(id,dados){return api(`/conciliacao/grupos/${id}/desfazer`,{method:'POST',body:dados});},mercadoPagoConexao(){return api('/mercado-pago/conexao');},iniciarMercadoPago(contaFinanceiraId){return api('/mercado-pago/conectar',{method:'POST',body:{contaFinanceiraId}});},sincronizarMercadoPago(){return api('/mercado-pago/sincronizar',{method:'POST',body:{}});},configurarMercadoPago(dados){return api('/mercado-pago/configuracao',{method:'PUT',body:dados});},desconectarMercadoPago(){return api('/mercado-pago/desconectar',{method:'POST',body:{}});},
  async inspecionarBackup(entrada){return api('/importacoes/preview',{method:'POST',body:{backup:typeof entrada==='string'?JSON.parse(entrada):entrada}});},
  async restaurarBackup(preview,empresaDestinoId){const resultado=await api('/importacoes/confirmar',{method:'POST',body:{previewId:preview.previewId,empresaDestinoId,confirmarDestino:true}});await carregarTudo();return resultado;},
  diagnosticoPersistencia(){return{modo:'SERVIDOR',compartilhadoEntreDispositivos:true,autenticacaoReal:true,possuiBackupAnterior:false};},
};
