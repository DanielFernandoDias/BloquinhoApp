import { randomUUID } from 'node:crypto';
import { paraCentavos, paraMilesimos, milesimosParaDecimal, subtotalCentavos } from '../domain/financeiro.js';
import { validacao } from '../errors.js';
import { hashConteudo } from '../security/tokens.js';

export const VERSAO_BACKUP = 4;
const colecoesAtuais = ['clientes', 'ordens', 'garantias', 'pecas', 'recebimentos', 'despesas'];

function presente(objeto, campo) { return Object.prototype.hasOwnProperty.call(objeto, campo); }
function texto(valor, campo, { vazio = false } = {}) {
  const resultado = String(valor ?? '').trim();
  if (!vazio && !resultado) throw validacao(`O backup contém ${campo} ausente ou inválido.`);
  return resultado;
}
function data(valor, campo, { nulo = false } = {}) {
  if (nulo && (valor === null || valor === undefined || valor === '')) return null;
  const resultado = new Date(valor);
  if (Number.isNaN(resultado.getTime())) throw validacao(`O backup contém ${campo} ausente ou inválida.`);
  return resultado.toISOString();
}
function exigirObjeto(valor, campo) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) throw validacao(`O backup contém ${campo} corrompido.`);
}
function exigirColecao(dados, nome) {
  if (!presente(dados, nome)) throw validacao(`O backup está incompleto: falta a coleção ${nome}.`);
  if (!Array.isArray(dados[nome])) throw validacao(`A coleção ${nome} do backup está corrompida.`);
}
function dinheiroObrigatorio(registro, campo, rotulo, opcoes) {
  if (!presente(registro, campo)) throw validacao(`O backup contém o campo ${rotulo} ausente.`);
  return paraCentavos(registro[campo], rotulo, opcoes);
}
function numeroOS(valor) {
  const encontrado = String(valor || '').match(/^(?:OS-)?(\d+)$/i);
  if (!encontrado || Number(encontrado[1]) < 1 || Number(encontrado[1]) > 2_147_483_647) throw validacao('O backup contém número de OS ausente ou inválido.');
  return Number(encontrado[1]);
}
function unidade(valor) { return ['UNIDADE', 'METRO', 'QUILOGRAMA'].includes(valor) ? valor : 'UNIDADE'; }
function statusOrdem(valor) {
  const normalizado = valor === 'ABERTA' ? 'NOVO' : valor;
  if (!['NOVO','AGENDADO','EM_ANDAMENTO','AGUARDANDO_PECA','CONCLUIDA','CANCELADA'].includes(normalizado)) throw validacao('O backup contém status de OS inválido.');
  return normalizado;
}
function canonico(valor) {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`;
  if (valor && typeof valor === 'object') return `{${Object.keys(valor).sort().map((chave) => `${JSON.stringify(chave)}:${canonico(valor[chave])}`).join(',')}}`;
  return JSON.stringify(valor);
}
export function hashRegistro(valor) { return hashConteudo(canonico(valor)); }

function migrarLegado(backup, versao) {
  const dados = structuredClone(backup.dados);
  for (const nome of ['clientes','ordens','garantias','pecas']) exigirColecao(dados,nome);
  for (const nome of ['recebimentos','despesas']) {
    if (!presente(dados,nome)) dados[nome]=[];
    else if (!Array.isArray(dados[nome])) throw validacao(`A coleção ${nome} do backup está corrompida.`);
  }
  if (versao >= VERSAO_BACKUP) return dados;
  dados.ordens = dados.ordens.map((ordem) => {
    if (!Array.isArray(ordem.itens)) throw validacao('Uma OS antiga não possui a coleção de itens necessária para migração.');
    const itens = ordem.itens.map((item, indice) => {
      if (!presente(item,'quantidade')) throw validacao('Uma OS antiga não informa a quantidade do item.');
      const custoUnitario = presente(item,'custoUnitario') ? item.custoUnitario : item.custo;
      const valorUnitario = presente(item,'valorUnitario') ? item.valorUnitario : item.precoVenda;
      if (custoUnitario === undefined || valorUnitario === undefined) throw validacao('Uma OS antiga não informa custo ou preço unitário do item.');
      const quantidadeMilesimos=paraMilesimos(item.quantidade,'a quantidade');const valorCentavos=paraCentavos(valorUnitario,'o preço unitário');
      return {...item,id:item.id||`${ordem.id}:item:${indice}`,custoUnitario,valorUnitario,subtotal:presente(item,'subtotal')?item.subtotal:Number(subtotalCentavos(quantidadeMilesimos,valorCentavos))/100};
    });
    let valorServico;
    if(presente(ordem,'valorServico')) valorServico=ordem.valorServico;
    else if(itens.length===0&&presente(ordem,'valor')) valorServico=ordem.valor;
    else throw validacao('Uma OS antiga não informa a mão de obra e ela não pode ser inferida.');
    const totalItens=itens.reduce((s,item)=>s+dinheiroObrigatorio(item,'subtotal','subtotal do item'),0n);
    const valor=presente(ordem,'valor')?ordem.valor:Number(paraCentavos(valorServico,'a mão de obra')+totalItens)/100;
    let legado;
    if(presente(ordem,'valorRecebidoLegado')) legado=ordem.valorRecebidoLegado;
    else if(presente(ordem,'valorRecebido')) legado=ordem.valorRecebido;
    else if(ordem.statusPagamento==='PAGO') legado=valor;
    else if(ordem.statusPagamento==='PARCIAL') throw validacao('Uma OS antiga com pagamento parcial não informa o valor recebido.');
    else legado=0;
    return {...ordem,itens,valorServico,valor,valorRecebidoLegado:legado};
  });
  return dados;
}

export function validarENormalizarBackup(entrada) {
  let backup;
  try { backup=typeof entrada==='string'?JSON.parse(entrada):structuredClone(entrada); } catch { throw validacao('O arquivo não contém JSON válido.'); }
  exigirObjeto(backup,'arquivo');
  if(backup.formato!=='bloquinho-backup')throw validacao('Este arquivo não é um backup válido do Bloquinho.');
  const versao=Number(backup.versao);if(!Number.isInteger(versao)||versao<1)throw validacao('O backup não informa uma versão válida.');if(versao>VERSAO_BACKUP)throw validacao('O backup foi criado por uma versão mais nova do Bloquinho.');
  exigirObjeto(backup.dados,'bloco de dados');
  if(versao===VERSAO_BACKUP)for(const nome of colecoesAtuais)exigirColecao(backup.dados,nome);
  const dados=migrarLegado(backup,versao);
  for(const nome of colecoesAtuais)exigirColecao(dados,nome);
  const ids={};for(const nome of colecoesAtuais){ids[nome]=new Set();for(const registro of dados[nome]){exigirObjeto(registro,`registro em ${nome}`);const id=texto(registro.id,`identificador em ${nome}`);if(ids[nome].has(id))throw validacao(`A coleção ${nome} contém identificadores duplicados.`);ids[nome].add(id);}}
  const clientes=dados.clientes.map((c)=>({idOrigem:texto(c.id,'identificador de cliente'),nome:texto(c.nome,'nome de cliente'),telefone:texto(c.telefone,'telefone',{vazio:true}),endereco:texto(c.endereco,'endereço',{vazio:true}),hash:hashRegistro(c)}));
  const pecas=dados.pecas.map((p)=>({idOrigem:texto(p.id,'identificador de peça'),nome:texto(p.nome,'nome de peça'),codigo:texto(p.codigo,'código',{vazio:true}),unidade:unidade(p.unidade),custoCentavos:dinheiroObrigatorio(p,'custo','custo da peça').toString(),precoCentavos:dinheiroObrigatorio(p,'precoVenda','preço da peça').toString(),hash:hashRegistro(p)}));
  const ordens=dados.ordens.map((o)=>{if(!ids.clientes.has(String(o.clienteId)))throw validacao('O backup contém OS sem cliente válido.');if(!Array.isArray(o.itens))throw validacao('O backup contém uma OS sem itens.');const itens=o.itens.map((item,indice)=>{exigirObjeto(item,'item de OS');const quantidadeMilesimos=presente(item,'quantidade')?paraMilesimos(item.quantidade,'a quantidade'):(()=>{throw validacao('O backup contém o campo quantidade ausente.');})();const custo=dinheiroObrigatorio(item,'custoUnitario','custo unitário');const preco=dinheiroObrigatorio(item,'valorUnitario','preço unitário');const subtotal=dinheiroObrigatorio(item,'subtotal','subtotal');return{idOrigem:texto(item.id||`${o.id}:item:${indice}`,'identificador de item'),pecaIdOrigem:item.pecaId?texto(item.pecaId,'peça do item'):null,nome:texto(item.nome,'nome de item'),codigo:texto(item.codigo,'código',{vazio:true}),unidade:unidade(item.unidade),quantidadeDecimal:milesimosParaDecimal(quantidadeMilesimos),quantidadeMilesimos:quantidadeMilesimos.toString(),custoCentavos:custo.toString(),precoCentavos:preco.toString(),subtotalCentavos:subtotal.toString(),subtotalCalculadoCentavos:subtotalCentavos(quantidadeMilesimos,preco).toString(),hash:hashRegistro(item)};});for(const item of itens)if(item.pecaIdOrigem&&!ids.pecas.has(item.pecaIdOrigem))throw validacao('O backup contém item vinculado a uma peça inválida.');const mao=dinheiroObrigatorio(o,'valorServico','valorServico (mão de obra)');const total=dinheiroObrigatorio(o,'valor','valor total');const legado=dinheiroObrigatorio(o,'valorRecebidoLegado','valor recebido legado');const calculado=mao+itens.reduce((s,i)=>s+BigInt(i.subtotalCalculadoCentavos),0n);const divergentes=itens.filter(i=>i.subtotalCentavos!==i.subtotalCalculadoCentavos).map(i=>i.idOrigem);const status=statusOrdem(o.status);const conclusao=data(o.dataConclusao,'data de conclusão',{nulo:true});if(status==='CONCLUIDA'&&!conclusao)throw validacao('Uma OS concluída não possui data de conclusão.');if(!['CONCLUIDA','CANCELADA'].includes(status)&&conclusao)throw validacao('Uma OS aberta não pode possuir data de conclusão.');return{idOrigem:texto(o.id,'identificador de OS'),numero:numeroOS(o.numero),clienteIdOrigem:String(o.clienteId),descricao:texto(o.descricao,'descrição da OS'),equipamento:texto(o.equipamento,'equipamento',{vazio:true}),marca:texto(o.marca,'marca',{vazio:true}),modelo:texto(o.modelo,'modelo',{vazio:true}),numeroSerie:texto(o.numeroSerie,'número de série',{vazio:true}),capacidade:texto(o.capacidade,'capacidade',{vazio:true}),defeitoRelatado:texto(o.defeitoRelatado??o.defeito,'defeito',{vazio:true}),diagnostico:texto(o.diagnostico,'diagnóstico',{vazio:true}),servicoExecutado:texto(o.servicoExecutado,'serviço executado',{vazio:true}),observacao:texto(o.observacao,'observação',{vazio:true}),observacoesMateriais:texto(o.observacoesMateriais,'materiais',{vazio:true}),endereco:texto(o.endereco,'endereço',{vazio:true}),valorServicoCentavos:mao.toString(),valorTotalCentavos:total.toString(),valorRecebidoLegadoCentavos:legado.toString(),pagamentoLegadoPendenteRevisao:Boolean(o.pagamentoLegadoPendenteRevisao||legado>0n),servicoGratuito:Boolean(o.servicoGratuito),status,statusAntesCancelamento:o.statusAntesCancelamento?statusOrdem(o.statusAntesCancelamento):null,dataAbertura:data(o.dataAbertura,'data de abertura'),dataAgendada:data(o.dataAgendada,'data agendada',{nulo:true}),dataConclusao:conclusao,dataCancelamento:data(o.dataCancelamento,'data de cancelamento',{nulo:true}),motivoCancelamento:texto(o.motivoCancelamento,'motivo',{vazio:true}),divergenciaHistorica:calculado!==total||divergentes.length>0,detalhesDivergencia:{totalRegistradoCentavos:total.toString(),totalCalculadoAtualCentavos:calculado.toString(),itensDivergentes:divergentes},itens,hash:hashRegistro(o)};});
  if(new Set(ordens.map(o=>o.numero)).size!==ordens.length)throw validacao('O backup contém números de OS duplicados.');
  if(ordens.some(o=>o.servicoGratuito&&BigInt(o.valorTotalCentavos)>0n))throw validacao('O backup contém serviço marcado como gratuito com total maior que zero.');
  const idsItens=ordens.flatMap(o=>o.itens.map(i=>i.idOrigem));if(new Set(idsItens).size!==idsItens.length)throw validacao('O backup contém identificadores de itens duplicados.');
  const recebimentos=dados.recebimentos.map((r)=>{if(!ids.ordens.has(String(r.ordemServicoId)))throw validacao('O backup contém recebimento sem OS válida.');return{idOrigem:String(r.id),ordemIdOrigem:String(r.ordemServicoId),valorCentavos:dinheiroObrigatorio(r,'valor','valor do recebimento',{positivo:true}).toString(),dataHora:data(r.dataHora??r.data,'data do recebimento'),formaPagamento:texto(r.formaPagamento,'forma de pagamento'),observacao:texto(r.observacao,'observação',{vazio:true}),chaveIdempotencia:r.chaveIdempotencia?texto(r.chaveIdempotencia,'chave de idempotência'):null,hash:hashRegistro(r)};});
  const chaves=recebimentos.filter(r=>r.chaveIdempotencia).map(r=>r.chaveIdempotencia);if(new Set(chaves).size!==chaves.length)throw validacao('O backup contém chaves de recebimento duplicadas.');for(const ordem of ordens){const recebido=recebimentos.filter(r=>r.ordemIdOrigem===ordem.idOrigem).reduce((s,r)=>s+BigInt(r.valorCentavos),BigInt(ordem.valorRecebidoLegadoCentavos));if(recebido>BigInt(ordem.valorTotalCentavos))throw validacao(`Os recebimentos da OS-${String(ordem.numero).padStart(4,'0')} ultrapassam o total registrado.`);}
  const despesas=dados.despesas.map((d)=>{if(d.ordemServicoId&&!ids.ordens.has(String(d.ordemServicoId)))throw validacao('O backup contém despesa vinculada a uma OS inválida.');return{idOrigem:String(d.id),ordemIdOrigem:d.ordemServicoId?String(d.ordemServicoId):null,descricao:texto(d.descricao,'descrição da despesa'),categoria:texto(d.categoria,'categoria da despesa'),valorCentavos:dinheiroObrigatorio(d,'valor','valor da despesa',{positivo:true}).toString(),dataHora:data(d.dataHora??d.dataPagamento,'data da despesa'),formaPagamento:texto(d.formaPagamento,'forma de pagamento da despesa'),observacao:texto(d.observacao,'observação',{vazio:true}),hash:hashRegistro(d)};});
  const garantias=dados.garantias.map((g)=>{if(!ids.ordens.has(String(g.ordemServicoId)))throw validacao('O backup contém garantia sem OS válida.');const prazo=Number(g.prazoDias);if(!Number.isInteger(prazo)||prazo<=0)throw validacao('O backup contém prazo de garantia inválido.');const inicio=data(g.dataInicio,'data inicial da garantia');const vencimento=data(g.dataVencimento,'data final da garantia');if(new Date(vencimento)<=new Date(inicio))throw validacao('O backup contém garantia com vencimento inválido.');return{idOrigem:String(g.id),ordemIdOrigem:String(g.ordemServicoId),prazoDias:prazo,dataInicio:inicio,dataVencimento:vencimento,status:['VIGENTE','ACIONADA','CANCELADA','VENCIDA'].includes(g.status)?g.status:'VIGENTE',hash:hashRegistro(g)};});
  if(new Set(garantias.map(g=>g.ordemIdOrigem)).size!==garantias.length)throw validacao('O backup contém mais de uma garantia para a mesma OS.');
  const prestador=backup.prestador&&typeof backup.prestador==='object'?{nome:texto(backup.prestador.nome,'nome',{vazio:true}),documento:texto(backup.prestador.documento,'documento',{vazio:true}),endereco:texto(backup.prestador.endereco,'endereço',{vazio:true}),telefone:texto(backup.prestador.telefone,'telefone',{vazio:true}),chavePix:texto(backup.prestador.chavePix,'chave Pix',{vazio:true}),imagemPerfil:texto(backup.prestador.imagemPerfil,'imagem',{vazio:true}),mensagemFeedback:texto(backup.prestador.mensagemFeedback,'mensagem',{vazio:true}),termoGarantia:texto(backup.prestador.termoGarantia,'termo',{vazio:true})}:null;
  const normalizado={versaoOrigem:versao,clientes,pecas,ordens,recebimentos,despesas,garantias,prestador};
  return {normalizado,hashBackup:hashConteudo(canonico(backup)),resumo:{clientes:clientes.length,pecas:pecas.length,ordens:ordens.length,itens:ordens.reduce((s,o)=>s+o.itens.length,0),recebimentos:recebimentos.length,despesas:despesas.length,garantias:garantias.length,totalOrdens:Number(ordens.reduce((s,o)=>s+BigInt(o.valorTotalCentavos),0n))/100,totalRecebimentos:Number(recebimentos.reduce((s,r)=>s+BigInt(r.valorCentavos),0n))/100,totalDespesas:Number(despesas.reduce((s,d)=>s+BigInt(d.valorCentavos),0n))/100,divergenciasHistoricas:ordens.filter(o=>o.divergenciaHistorica).length},exportadoEm:backup.exportadoEm?data(backup.exportadoEm,'data de exportação',{nulo:true}):null};
}

export function novoIdMapeado(){return randomUUID();}
