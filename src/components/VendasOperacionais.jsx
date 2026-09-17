import { useEffect, useMemo, useState } from 'react';
import { db } from '../lib/remote-store.js';
import { agoraInputSaoPaulo, formatDataHora, formatMoeda, inputSaoPauloParaISO } from '../lib/format.js';
import Modal from './Modal.jsx';

const FORMAS_PAGAMENTO = ['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Transferência', 'Outro'];

function totalItens(itens) {
  return itens.reduce((total, item) => total + (Number(item.quantidade || 0) * Number(item.valorUnitario || 0)), 0);
}

function estoquePorProduto(produtos) {
  return new Map((produtos || []).map((produto) => [produto.produtoId, Number(produto.disponivel || 0)]));
}

function idempotencia() {
  return typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `venda-${Date.now()}-${Math.random()}`;
}

export default function VendasOperacionais({ clientes, pecas, estoque, equipamentos, onAtualizar, abrirNovaChave = 0 }) {
  const [vendas, setVendas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [modal, setModal] = useState(null);

  const carregar = async () => {
    try {
      setCarregando(true); setErro('');
      setVendas(await db.listarVendas());
    } catch (falha) { setErro(falha.message); }
    finally { setCarregando(false); }
  };

  useEffect(() => { carregar(); }, []);
  useEffect(() => { if (abrirNovaChave) setModal({ nova: true }); }, [abrirNovaChave]);
  const atualizado = async (mensagem) => { await Promise.all([carregar(), onAtualizar?.()]); setModal(null); if (mensagem) setErro(''); };

  return <section className="sales-operational" aria-labelledby="vendas-title">
    <div className="section-heading">
      <div><h2 id="vendas-title">Vendas</h2><p>Salvar reserva as peças; concluir efetiva a saída. Recebimentos são registrados separadamente.</p></div>
      <button className="btn btn-secondary" type="button" onClick={() => setModal({ nova: true })}>Nova venda</button>
    </div>
    {erro && <p className="form-error" role="alert">{erro}</p>}
    {carregando ? <p className="empty-state" role="status">Carregando vendas…</p> : vendas.length ? <div className="sales-list">
      {vendas.map((venda) => <article className="sale-row" key={venda.id}>
        <div><strong>{venda.numero} · {venda.clienteNome}</strong><span>Venda · {venda.descricao}</span><span>{venda.itens.length} item(ns) · {venda.situacao}</span></div>
        <div><strong>{formatMoeda(venda.total)}</strong><span>Recebido {formatMoeda(venda.recebido)} · A receber {formatMoeda(venda.saldoPendente)}</span></div>
        <button className="text-button" type="button" onClick={() => setModal({ detalhe: venda.id })}>Ver detalhes</button>
      </article>)}
    </div> : <p className="empty-state">Nenhuma venda registrada. Crie uma venda para reservar peças ou uma unidade disponível.</p>}
    <section className="sales-equipment" aria-labelledby="preparacao-title">
      <div><h3 id="preparacao-title">Unidades próprias para revenda</h3><p>Preparar uma unidade baixa peças uma única vez e compõe seu custo de preparação.</p></div>
      {(equipamentos || []).filter((unidade) => unidade.situacao === 'DISPONIVEL').length ? <div className="sales-equipment-list">{equipamentos.filter((unidade) => unidade.situacao === 'DISPONIVEL').map((unidade) => <article key={unidade.id}>
        <div><strong>{unidade.identificacaoInterna}</strong><span>{unidade.produtoNome}{unidade.numeroSerie ? ` · Série ${unidade.numeroSerie}` : ''}</span></div>
        <button className="btn btn-secondary" type="button" onClick={() => setModal({ preparar: unidade })}>Preparar</button>
      </article>)}</div> : <p className="form-help">Não há unidade disponível para preparação.</p>}
    </section>
    {modal?.nova && <VendaModal clientes={clientes} pecas={pecas} estoque={estoque} equipamentos={equipamentos} onClose={() => setModal(null)} onSalva={atualizado} />}
    {modal?.detalhe && <VendaDetalheModal vendaId={modal.detalhe} onClose={() => setModal(null)} onAtualizada={atualizado} />}
    {modal?.preparar && <PreparacaoUnidadeModal unidade={modal.preparar} pecas={pecas} estoque={estoque} onClose={() => setModal(null)} onSalva={atualizado} />}
  </section>;
}

function VendaModal({ clientes, pecas, estoque, equipamentos, onClose, onSalva }) {
  const [clienteId, setClienteId] = useState('');
  const [descricao, setDescricao] = useState('');
  const [itens, setItens] = useState([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const disponivel = useMemo(() => estoquePorProduto(estoque), [estoque]);
  const pecasAtivas = pecas.filter((peca) => peca.tipoProduto === 'PECA' && peca.situacao === 'ATIVA');
  const equipamentosDisponiveis = equipamentos.filter((unidade) => unidade.situacao === 'DISPONIVEL');
  const total = totalItens(itens);
  const alterarItem = (indice, alteracao) => setItens((atuais) => atuais.map((item, i) => i === indice ? { ...item, ...alteracao } : item));
  const adicionarPeca = () => setItens((atuais) => [...atuais, { chave: idempotencia(), tipo: 'PECA', produtoId: '', quantidade: '1', valorUnitario: '', descricao: '' }]);
  const adicionarEquipamento = () => setItens((atuais) => [...atuais, { chave: idempotencia(), tipo: 'EQUIPAMENTO_REVENDA', unidadeEquipamentoId: '', valorUnitario: '', descricao: '' }]);
  const salvar = async () => {
    if (salvando) return;
    try {
      setSalvando(true); setErro('');
      await db.criarVenda({ clienteId, descricao, itens: itens.map(({ chave, ...item }) => item) });
      await onSalva('Venda salva e estoque reservado.');
    } catch (falha) { setErro(falha.message); setSalvando(false); }
  };
  return <Modal title="Nova venda" onClose={onClose} wide>
    <p className="modal-copy">A venda usa rotas próprias. Ao salvar, as peças são reservadas e as unidades físicas ficam vinculadas; concluir efetiva a saída sem registrar recebimento.</p>
    <div className="form-grid"><label className="field">Cliente<select value={clienteId} onChange={(event) => setClienteId(event.target.value)}><option value="">Selecione</option>{clientes.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.nome}</option>)}</select></label><label className="field">Descrição da venda<input value={descricao} onChange={(event) => setDescricao(event.target.value)} placeholder="Ex.: venda de peça e equipamento" /></label></div>
    <div className="section-heading"><h3>Itens</h3><div className="inline-actions"><button className="btn btn-secondary" type="button" onClick={adicionarPeca}>Adicionar peça</button><button className="btn btn-secondary" type="button" onClick={adicionarEquipamento}>Adicionar equipamento</button></div></div>
    {itens.map((item, indice) => item.tipo === 'PECA' ? <div className="sale-item-form" key={item.chave}>
      <label className="field">Peça<select value={item.produtoId} onChange={(event) => { const peca = pecasAtivas.find((p) => p.id === event.target.value); alterarItem(indice, { produtoId: event.target.value, descricao: item.descricao || peca?.nome || '', valorUnitario: item.valorUnitario || peca?.precoVenda || '' }); }}><option value="">Selecione</option>{pecasAtivas.map((peca) => <option key={peca.id} value={peca.id}>{peca.nome} · disponível {disponivel.get(peca.id) ?? 0} {peca.unidade}</option>)}</select></label>
      <label className="field">Quantidade<input type="number" min="0.001" step="0.001" value={item.quantidade} onChange={(event) => alterarItem(indice, { quantidade: event.target.value })} /></label><label className="field">Preço de venda (R$)<input type="number" min="0.01" step="0.01" value={item.valorUnitario} onChange={(event) => alterarItem(indice, { valorUnitario: event.target.value })} /></label><button className="text-button" type="button" onClick={() => setItens((atuais) => atuais.filter((_, i) => i !== indice))}>Remover</button>
    </div> : <div className="sale-item-form" key={item.chave}>
      <label className="field">Unidade física<select value={item.unidadeEquipamentoId} onChange={(event) => { const unidade = equipamentosDisponiveis.find((u) => u.id === event.target.value); alterarItem(indice, { unidadeEquipamentoId: event.target.value, descricao: item.descricao || unidade?.produtoNome || '' }); }}><option value="">Selecione</option>{equipamentosDisponiveis.map((unidade) => <option key={unidade.id} value={unidade.id}>{unidade.identificacaoInterna} · {unidade.produtoNome}{unidade.numeroSerie ? ` · série ${unidade.numeroSerie}` : ''}</option>)}</select></label>
      <label className="field">Preço de venda (R$)<input type="number" min="0.01" step="0.01" value={item.valorUnitario} onChange={(event) => alterarItem(indice, { valorUnitario: event.target.value })} /></label><button className="text-button" type="button" onClick={() => setItens((atuais) => atuais.filter((_, i) => i !== indice))}>Remover</button>
    </div>)}
    {!itens.length && <p className="form-help">Inclua uma peça avulsa, uma unidade física, ou ambos.</p>}
    <p className="sale-total">Total vendido: <strong>{formatMoeda(total)}</strong></p>{erro && <p className="form-error" role="alert">{erro}</p>}
    <button className="btn btn-primary btn-block" type="button" disabled={salvando || !clienteId || !descricao.trim() || !itens.length || total <= 0} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar e reservar estoque'}</button>
  </Modal>;
}

function VendaDetalheModal({ vendaId, onClose, onAtualizada }) {
  const [venda, setVenda] = useState(null); const [erro, setErro] = useState(''); const [salvando, setSalvando] = useState(false); const [receber, setReceber] = useState(false);
  const carregar = async () => { try { setVenda(await db.obterVenda(vendaId)); } catch (falha) { setErro(falha.message); } };
  useEffect(() => { carregar(); }, [vendaId]);
  const concluir = async () => { try { setSalvando(true); setErro(''); await db.concluirVenda(vendaId); await onAtualizada('Venda concluída; os recebimentos continuam pendentes.'); } catch (falha) { setErro(falha.message); setSalvando(false); } };
  const cancelar = async () => { if (!window.confirm('Cancelar esta venda? As reservas serão liberadas e a unidade física voltará a ficar disponível.')) return; try { setSalvando(true); setErro(''); await db.cancelarVenda(vendaId, 'Cancelada pelo responsável'); await onAtualizada('Venda cancelada e reservas liberadas.'); } catch (falha) { setErro(falha.message); setSalvando(false); } };
  if (!venda) return <Modal title="Detalhes da venda" onClose={onClose}>{erro ? <p className="form-error" role="alert">{erro}</p> : <p role="status">Carregando venda…</p>}</Modal>;
  return <Modal title={`${venda.numero} · Venda`} onClose={onClose} wide>
    <div className="sale-detail-summary"><span>Tipo<strong>Venda</strong></span><span>Cliente<strong>{venda.clienteNome}</strong></span><span>Situação<strong>{venda.situacao}</strong></span><span>Total vendido<strong>{formatMoeda(venda.total)}</strong></span><span>Recebido<strong>{formatMoeda(venda.recebido)}</strong></span><span>A receber<strong>{formatMoeda(venda.saldoPendente)}</strong></span></div>
    <p className="modal-copy">{venda.descricao}</p><div className="sale-detail-items">{venda.itens.map((item) => <article key={item.id}><div><strong>{item.tipo === 'PECA' ? item.produtoNome : `${item.identificacaoInterna} · ${item.produtoNome}`}</strong><span>{item.quantidade} {item.unidade} · {formatMoeda(item.valorUnitario)} cada</span><span>{item.tipo === 'PECA' ? (item.custoHistorico === null ? 'Custo pendente' : `Custo histórico: ${formatMoeda(item.custoHistorico)}`) : `Aquisição: ${item.custoAquisicao === null ? 'Custo pendente' : formatMoeda(item.custoAquisicao)} · Preparação: ${formatMoeda(item.custoPreparacao)}`}</span></div><strong>{formatMoeda(item.subtotal)}</strong></article>)}</div>
    <p className="sale-margin">Margem bruta: <strong>{venda.custoPendente ? 'Custo pendente' : formatMoeda(venda.margemBruta)}</strong></p>
    {erro && <p className="form-error" role="alert">{erro}</p>}
    {venda.situacao !== 'CONCLUIDA' && venda.situacao !== 'CANCELADA' && <div className="card-split-actions"><button className="btn" type="button" disabled={salvando} onClick={cancelar}>Cancelar e liberar reservas</button><button className="btn btn-primary" type="button" disabled={salvando} onClick={concluir}>{salvando ? 'Concluindo…' : 'Concluir venda'}</button></div>}
    {venda.situacao === 'CONCLUIDA' && <><p className="form-help">Venda concluída não pode ser cancelada, excluída ou devolvida sem o fluxo seguro de pós-venda.</p><button className="btn btn-primary btn-block" type="button" disabled={venda.saldoPendente <= 0} onClick={() => setReceber(true)}>{venda.saldoPendente > 0 ? 'Registrar recebimento' : 'Pagamento quitado'}</button></>}
    {receber && <RecebimentoVenda venda={venda} onClose={() => setReceber(false)} onSalvo={async () => { setReceber(false); await carregar(); await onAtualizada(); }} />}
  </Modal>;
}

function RecebimentoVenda({ venda, onClose, onSalvo }) {
  const [valor, setValor] = useState(String(venda.saldoPendente)); const [formaPagamento, setFormaPagamento] = useState('PIX'); const [dataHora, setDataHora] = useState(agoraInputSaoPaulo()); const [observacao, setObservacao] = useState(''); const [erro, setErro] = useState(''); const [salvando, setSalvando] = useState(false);
  const salvar = async () => { try { setSalvando(true); setErro(''); await db.registrarRecebimento(venda.id, { valor, formaPagamento, dataHora: inputSaoPauloParaISO(dataHora), observacao, chaveIdempotencia: idempotencia() }); await onSalvo(); } catch (falha) { setErro(falha.message); setSalvando(false); } };
  return <div className="nested-sale-form"><h3>Registrar recebimento</h3><p>O recebimento não altera a baixa de estoque.</p><div className="form-grid"><label className="field">Valor (R$)<input type="number" min="0.01" max={venda.saldoPendente} step="0.01" value={valor} onChange={(event) => setValor(event.target.value)} /></label><label className="field">Forma<select value={formaPagamento} onChange={(event) => setFormaPagamento(event.target.value)}>{FORMAS_PAGAMENTO.map((forma) => <option key={forma}>{forma}</option>)}</select></label><label className="field">Data e hora<input type="datetime-local" value={dataHora} onChange={(event) => setDataHora(event.target.value)} /></label></div><label className="field">Observação<input value={observacao} onChange={(event) => setObservacao(event.target.value)} /></label>{erro && <p className="form-error" role="alert">{erro}</p>}<div className="card-split-actions"><button className="btn" type="button" onClick={onClose}>Voltar</button><button className="btn btn-primary" type="button" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Confirmar recebimento'}</button></div></div>;
}

function PreparacaoUnidadeModal({ unidade, pecas, estoque, onClose, onSalva }) {
  const [produtoId, setProdutoId] = useState(''); const [quantidade, setQuantidade] = useState('1'); const [motivo, setMotivo] = useState(''); const [historico, setHistorico] = useState([]); const [erro, setErro] = useState(''); const [salvando, setSalvando] = useState(false);
  const disponivel = useMemo(() => estoquePorProduto(estoque), [estoque]);
  const opcoes = pecas.filter((peca) => peca.tipoProduto === 'PECA' && peca.situacao === 'ATIVA');
  useEffect(() => { db.listarPreparacoesUnidade(unidade.id).then(setHistorico).catch((falha) => setErro(falha.message)); }, [unidade.id]);
  const salvar = async () => { try { setSalvando(true); setErro(''); await db.prepararUnidadeRevenda(unidade.id, { produtoId, quantidade, motivo, chaveIdempotencia: idempotencia() }); await onSalva('Preparação registrada com baixa de estoque.'); } catch (falha) { setErro(falha.message); setSalvando(false); } };
  return <Modal title={`Preparar ${unidade.identificacaoInterna}`} onClose={onClose}>
    <p className="modal-copy">{unidade.produtoNome}{unidade.numeroSerie ? ` · série ${unidade.numeroSerie}` : ''}. Confirmar baixa a peça do estoque e registra o custo histórico da preparação. Unidade vendida não pode ser preparada.</p>
    <div className="form-grid"><label className="field">Peça<select value={produtoId} onChange={(event) => setProdutoId(event.target.value)}><option value="">Selecione</option>{opcoes.map((peca) => <option key={peca.id} value={peca.id}>{peca.nome} · disponível {disponivel.get(peca.id) ?? 0} {peca.unidade}</option>)}</select></label><label className="field">Quantidade<input type="number" min="0.001" step="0.001" value={quantidade} onChange={(event) => setQuantidade(event.target.value)} /></label></div><label className="field">Motivo<textarea rows="3" value={motivo} onChange={(event) => setMotivo(event.target.value)} placeholder="Ex.: revisão antes da revenda" /></label>
    {historico.length > 0 && <section className="preparation-history"><h3>Histórico de aplicações</h3>{historico.map((registro) => <p key={registro.id}><strong>{registro.produtoNome}</strong> · {registro.quantidade} · {registro.custoHistorico === null ? 'Custo pendente' : formatMoeda(registro.custoHistorico)}<span>{formatDataHora(registro.dataHora)} · {registro.motivo}</span></p>)}</section>}
    {erro && <p className="form-error" role="alert">{erro}</p>}<button className="btn btn-primary btn-block" type="button" disabled={salvando || !produtoId || !motivo.trim() || Number(quantidade) <= 0} onClick={salvar}>{salvando ? 'Registrando…' : 'Confirmar baixa na preparação'}</button>
  </Modal>;
}
