import { novoIdMapeado } from './backup.js';
import { conflito } from '../errors.js';

function todosRegistros(dados) {
  return [
    ...dados.clientes.map((r) => ['CLIENTE', r]),
    ...dados.pecas.map((r) => ['PECA', r]),
    ...dados.ordens.map((r) => ['ORDEM', r]),
    ...dados.ordens.flatMap((o) => o.itens.map((r) => ['ITEM', r])),
    ...dados.recebimentos.map((r) => ['RECEBIMENTO', r]),
    ...dados.despesas.map((r) => ['DESPESA', r]),
    ...dados.garantias.map((r) => ['GARANTIA', r]),
  ];
}

export async function analisarConflitos(cliente, empresaId, dados) {
  const { rows } = await cliente.query('SELECT tipo,id_origem,id_destino,hash_registro FROM mapeamentos_importacao WHERE empresa_id=$1', [empresaId]);
  const mapa = new Map(rows.map((r) => [`${r.tipo}:${r.id_origem}`, r]));
  const inconsistencias=[];let repetidos=0;
  for(const [tipo,registro] of todosRegistros(dados)){const anterior=mapa.get(`${tipo}:${registro.idOrigem}`);if(anterior){if(anterior.hash_registro===registro.hash)repetidos+=1;else inconsistencias.push({codigo:'REGISTRO_ALTERADO',tipo,idOrigem:registro.idOrigem,mensagem:'O identificador já foi importado com conteúdo diferente.'});}}
  const ordensNovas=dados.ordens.filter(o=>!mapa.has(`ORDEM:${o.idOrigem}`));
  if(ordensNovas.length){const numeros=ordensNovas.map(o=>o.numero);const existentes=await cliente.query('SELECT numero_interno FROM ordens_servico WHERE empresa_id=$1 AND numero_interno=ANY($2::int[])',[empresaId,numeros]);for(const r of existentes.rows)inconsistencias.push({codigo:'NUMERO_OS_EXISTENTE',numero:r.numero_interno,mensagem:'O número da OS já existe na empresa de destino.'});}
  return{inconsistencias,repetidos,mapa};
}

async function registrarMapa(cliente,empresaId,tipo,registro,idDestino,importacaoId){await cliente.query('INSERT INTO mapeamentos_importacao (empresa_id,tipo,id_origem,id_destino,hash_registro,importacao_id) VALUES ($1,$2,$3,$4,$5,$6)',[empresaId,tipo,registro.idOrigem,idDestino,registro.hash,importacaoId]);}
function destino(mapa,tipo,idOrigem){const item=mapa.get(`${tipo}:${idOrigem}`);if(!item)throw new Error(`Mapeamento ausente para ${tipo}:${idOrigem}`);return item.id_destino;}

export async function persistirImportacao(cliente,{empresaId,usuarioId,hashBackup,dados,resumo}){
  const existente=await cliente.query('SELECT id,resumo,criado_em FROM importacoes WHERE empresa_id=$1 AND hash_backup=$2',[empresaId,hashBackup]);
  if(existente.rows[0])return{jaImportado:true,importacao:existente.rows[0]};
  const analise=await analisarConflitos(cliente,empresaId,dados);if(analise.inconsistencias.length)throw conflito('A importação possui conflitos. Gere uma nova prévia.');
  const {rows}=await cliente.query('INSERT INTO importacoes (empresa_id,usuario_id,hash_backup,versao_origem,resumo,inconsistencias) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb) RETURNING id,criado_em',[empresaId,usuarioId,hashBackup,dados.versaoOrigem,JSON.stringify(resumo),'[]']);const importacaoId=rows[0].id;const mapa=analise.mapa;
  for(const r of dados.clientes){if(mapa.has(`CLIENTE:${r.idOrigem}`))continue;const id=novoIdMapeado();await cliente.query('INSERT INTO clientes (empresa_id,id,nome,telefone,endereco) VALUES ($1,$2,$3,$4,$5)',[empresaId,id,r.nome,r.telefone,r.endereco]);await registrarMapa(cliente,empresaId,'CLIENTE',r,id,importacaoId);mapa.set(`CLIENTE:${r.idOrigem}`,{id_destino:id});}
  for(const r of dados.pecas){if(mapa.has(`PECA:${r.idOrigem}`))continue;const id=novoIdMapeado();await cliente.query('INSERT INTO pecas (empresa_id,id,nome,codigo,unidade,custo_centavos,preco_venda_centavos) VALUES ($1,$2,$3,$4,$5,$6,$7)',[empresaId,id,r.nome,r.codigo,r.unidade,r.custoCentavos,r.precoCentavos]);await registrarMapa(cliente,empresaId,'PECA',r,id,importacaoId);mapa.set(`PECA:${r.idOrigem}`,{id_destino:id});}
  for(const r of dados.ordens){if(mapa.has(`ORDEM:${r.idOrigem}`))continue;const id=novoIdMapeado();await cliente.query(`INSERT INTO ordens_servico (empresa_id,id,numero_interno,cliente_id,descricao,equipamento,marca,modelo,numero_serie,capacidade,defeito_relatado,diagnostico,servico_executado,observacao,observacoes_materiais,endereco,valor_servico_centavos,valor_total_centavos,valor_recebido_legado_centavos,pagamento_legado_pendente_revisao,divergencia_historica,detalhes_divergencia_historica,servico_gratuito,status,status_antes_cancelamento,data_abertura,data_agendada,data_conclusao,data_cancelamento,motivo_cancelamento) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22::jsonb,$23,$24,$25,$26,$27,$28,$29,$30)`,[empresaId,id,r.numero,destino(mapa,'CLIENTE',r.clienteIdOrigem),r.descricao,r.equipamento,r.marca,r.modelo,r.numeroSerie,r.capacidade,r.defeitoRelatado,r.diagnostico,r.servicoExecutado,r.observacao,r.observacoesMateriais,r.endereco,r.valorServicoCentavos,r.valorTotalCentavos,r.valorRecebidoLegadoCentavos,r.pagamentoLegadoPendenteRevisao,r.divergenciaHistorica,JSON.stringify(r.detalhesDivergencia),r.servicoGratuito,r.status,r.statusAntesCancelamento,r.dataAbertura,r.dataAgendada,r.dataConclusao,r.dataCancelamento,r.motivoCancelamento]);await registrarMapa(cliente,empresaId,'ORDEM',r,id,importacaoId);mapa.set(`ORDEM:${r.idOrigem}`,{id_destino:id});}
  for(const ordem of dados.ordens){let posicao=0;for(const r of ordem.itens){if(mapa.has(`ITEM:${r.idOrigem}`)){posicao+=1;continue;}const id=novoIdMapeado();await cliente.query('INSERT INTO itens_ordem (empresa_id,ordem_id,id,peca_id,nome,codigo,unidade,quantidade,custo_unitario_centavos,valor_unitario_centavos,subtotal_centavos,posicao) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[empresaId,destino(mapa,'ORDEM',ordem.idOrigem),id,r.pecaIdOrigem?destino(mapa,'PECA',r.pecaIdOrigem):null,r.nome,r.codigo,r.unidade,r.quantidadeDecimal,r.custoCentavos,r.precoCentavos,r.subtotalCentavos,posicao]);await registrarMapa(cliente,empresaId,'ITEM',r,id,importacaoId);mapa.set(`ITEM:${r.idOrigem}`,{id_destino:id});posicao+=1;}}
  for(const r of dados.recebimentos){if(mapa.has(`RECEBIMENTO:${r.idOrigem}`))continue;const id=novoIdMapeado();await cliente.query('INSERT INTO recebimentos (empresa_id,id,ordem_id,valor_centavos,data_hora,forma_pagamento,observacao,chave_idempotencia) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',[empresaId,id,destino(mapa,'ORDEM',r.ordemIdOrigem),r.valorCentavos,r.dataHora,r.formaPagamento,r.observacao,r.chaveIdempotencia]);await registrarMapa(cliente,empresaId,'RECEBIMENTO',r,id,importacaoId);mapa.set(`RECEBIMENTO:${r.idOrigem}`,{id_destino:id});}
  for(const r of dados.despesas){if(mapa.has(`DESPESA:${r.idOrigem}`))continue;const id=novoIdMapeado();await cliente.query('INSERT INTO despesas (empresa_id,id,ordem_id,descricao,categoria,valor_centavos,data_hora,forma_pagamento,observacao) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',[empresaId,id,r.ordemIdOrigem?destino(mapa,'ORDEM',r.ordemIdOrigem):null,r.descricao,r.categoria,r.valorCentavos,r.dataHora,r.formaPagamento,r.observacao]);await registrarMapa(cliente,empresaId,'DESPESA',r,id,importacaoId);mapa.set(`DESPESA:${r.idOrigem}`,{id_destino:id});}
  for(const r of dados.garantias){if(mapa.has(`GARANTIA:${r.idOrigem}`))continue;const id=novoIdMapeado();await cliente.query('INSERT INTO garantias (empresa_id,id,ordem_id,prazo_dias,data_inicio,data_vencimento,status) VALUES ($1,$2,$3,$4,$5,$6,$7)',[empresaId,id,destino(mapa,'ORDEM',r.ordemIdOrigem),r.prazoDias,r.dataInicio,r.dataVencimento,r.status]);await registrarMapa(cliente,empresaId,'GARANTIA',r,id,importacaoId);mapa.set(`GARANTIA:${r.idOrigem}`,{id_destino:id});}
  if(dados.prestador)await cliente.query('UPDATE configuracoes_empresa SET nome=$2,documento=$3,endereco=$4,telefone=$5,chave_pix=$6,imagem_perfil=$7,mensagem_feedback=$8,termo_garantia=$9,atualizado_em=now() WHERE empresa_id=$1',[empresaId,dados.prestador.nome,dados.prestador.documento,dados.prestador.endereco,dados.prestador.telefone,dados.prestador.chavePix,dados.prestador.imagemPerfil,dados.prestador.mensagemFeedback,dados.prestador.termoGarantia]);
  await cliente.query('UPDATE empresas SET proximo_numero_os=GREATEST(proximo_numero_os,COALESCE((SELECT max(numero_interno)+1 FROM ordens_servico WHERE empresa_id=$1),1)),atualizado_em=now() WHERE id=$1',[empresaId]);
  return{jaImportado:false,importacao:{id:importacaoId,criado_em:rows[0].criado_em},repetidosIgnorados:analise.repetidos};
}
