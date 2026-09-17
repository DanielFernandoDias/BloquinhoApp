import { useEffect, useMemo, useState } from 'react';
import { db } from '../lib/remote-store.js';
import { agoraInputSaoPaulo, formatDataHora, formatMoeda, inputSaoPauloParaISO, isoParaInputSaoPaulo, statusPagamentoLabel } from '../lib/format.js';
import Modal from '../components/Modal.jsx';
import DashboardHome from '../components/DashboardHome.jsx';

const FORMAS_PAGAMENTO = ['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Transferência', 'Boleto', 'Outro'];
function hojeSaoPaulo() { return agoraInputSaoPaulo().slice(0, 10); }
function inicioMes() { return `${hojeSaoPaulo().slice(0, 7)}-01`; }
function formatarPeriodo(inicio, fim) { const fmt = (valor) => valor.split('-').reverse().slice(0, 2).join('/'); return inicio === fim ? fmt(inicio) : `${fmt(inicio)} - ${fmt(fim)}`; }

export default function Dashboard() {
  const [inicio, setInicio] = useState(hojeSaoPaulo());
  const [fim, setFim] = useState(hojeSaoPaulo());
  const [inicioAplicado, setInicioAplicado] = useState(inicio);
  const [fimAplicado, setFimAplicado] = useState(fim);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [periodoAtivo, setPeriodoAtivo] = useState('HOJE');
  const [aba, setAba] = useState('VISAO_GERAL');
  const [resumo, setResumo] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [modal, setModal] = useState(null);
  const [erro, setErro] = useState('');
  const [categorias, setCategorias] = useState([]);
  const [extratoConciliado, setExtratoConciliado] = useState([]);
  useEffect(()=>{db.listarCategoriasDespesa().then(setCategorias).catch(()=>setCategorias([]));},[]);
  useEffect(()=>{db.listarExtratoConciliado({inicio:inicioAplicado,fim:fimAplicado}).then(setExtratoConciliado).catch((e)=>setErro(e.message));},[inicioAplicado,fimAplicado]);

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    const carregarResumo = async (motivo = 'carregar') => {
      if (motivo === 'atualizar') setCarregando(true);
      try { const r = await db.resumoFinanceiro({ inicio: inicioAplicado, fim: fimAplicado }); if (ativo) { setResumo(r); setErro(''); } }
      catch (err) { if (ativo) { if (motivo !== 'atualizar') setResumo(null); setErro(motivo === 'atualizar' ? 'A atualização da gestão falhou. Os dados exibidos podem estar desatualizados.' : (err.message || 'Não foi possível carregar a gestão.')); } }
      finally { if (ativo) setCarregando(false); }
    };
    carregarResumo();
    const remover = db.subscribe(() => carregarResumo('atualizar'));
    return () => { ativo = false; remover(); };
  }, [inicioAplicado, fimAplicado]);

  const movimentos = useMemo(() => resumo ? [...resumo.recebimentos.map((r) => ({ ...r, tipo: 'ENTRADA', descricao: `${r.ordem?.numero || 'OS'} · ${r.cliente?.nome || 'Cliente'}` })), ...resumo.despesas.map((d) => ({ ...d, tipo: 'SAIDA' }))].sort((a, b) => new Date(b.dataHora) - new Date(a.dataHora)) : [], [resumo]);
  function aplicarFiltros(event) { event?.preventDefault(); if (!inicio || !fim || inicio > fim) { setErro('A data inicial deve ser anterior ou igual à data final.'); return; } setErro(''); setPeriodoAtivo('PERSONALIZADO'); setInicioAplicado(inicio); setFimAplicado(fim); setFiltrosAbertos(false); }
  function limparFiltros() { const novoInicio = inicioMes(); const novoFim = hojeSaoPaulo(); setInicio(novoInicio); setFim(novoFim); setInicioAplicado(novoInicio); setFimAplicado(novoFim); setErro(''); setFiltrosAbertos(false); }
  function usarPeriodo(novoInicio, novoFim) { setInicio(novoInicio); setFim(novoFim); setInicioAplicado(novoInicio); setFimAplicado(novoFim); setFiltrosAbertos(false); }
  function usarHoje() { const hoje = hojeSaoPaulo(); setPeriodoAtivo('HOJE'); usarPeriodo(hoje, hoje); }
  function usarSemana() { const hoje = hojeSaoPaulo(); const data = new Date(`${hoje}T12:00:00-03:00`); const dia = data.getDay() || 7; data.setDate(data.getDate() - dia + 1); setPeriodoAtivo('SEMANA'); usarPeriodo(data.toISOString().slice(0, 10), hoje); }
  function usarMes() { setPeriodoAtivo('MES'); usarPeriodo(inicioMes(), hojeSaoPaulo()); }
  function usarMesPassado() { const [ano, mes] = hojeSaoPaulo().split('-').map(Number); const inicioAnterior = new Date(ano, mes - 2, 1).toISOString().slice(0, 10); const fimAnterior = new Date(ano, mes - 1, 0).toISOString().slice(0, 10); setPeriodoAtivo('MES_PASSADO'); usarPeriodo(inicioAnterior, fimAnterior); }
  async function excluirDespesa(despesa) { if (!window.confirm(`Excluir a despesa “${despesa.descricao}” de ${formatMoeda(despesa.valor)}?`)) return; try { await db.excluirDespesa(despesa.id); } catch (err) { window.alert(err.message); } }

  if (resumo) return <>
    <DashboardHome resumo={resumo} erro={erro} movimentos={movimentos} extratoConciliado={extratoConciliado} aba={aba} setAba={setAba} periodoAtivo={periodoAtivo} periodoLabel={periodoAtivo === 'PERSONALIZADO' ? formatarPeriodo(inicioAplicado, fimAplicado) : ({ HOJE: 'Hoje', SEMANA: 'Esta semana', MES: 'Este mês', MES_PASSADO: 'Mês passado' }[periodoAtivo] || formatarPeriodo(inicioAplicado, fimAplicado))} atualizando={carregando} onExpense={() => window.location.assign('/compras')} onEditExpense={() => window.location.assign('/compras')} onDeleteExpense={() => window.location.assign('/compras')} onFilters={() => setFiltrosAbertos((aberto) => !aberto)} filtersOpen={filtrosAbertos} inicio={inicio} fim={fim} setInicio={setInicio} setFim={setFim} apply={aplicarFiltros} clear={limparFiltros} onToday={usarHoje} onWeek={usarSemana} onMonth={usarMes} onPreviousMonth={usarMesPassado} />
    {modal?.legado ? <RegularizarLegadoModal ordem={modal.legado} onClose={() => setModal(null)} /> : modal && <DespesaModal despesa={modal.despesa} categorias={categorias} ordens={db.listOrdens()} onClose={() => setModal(null)} />}
  </>;
  if (erro) return <main className="content"><p className="form-error" role="alert">{erro}</p></main>;
  return <main className="content"><p className="loading-state" role="status">Carregando gestão…</p></main>;

  return <main className="content management-page">
    <header className="management-header"><div><h1>Gestão</h1></div><div className="management-controls"><span className="period-badge">Este mês · {formatarPeriodo(inicioAplicado, fimAplicado)}</span><button className="btn filter-trigger" type="button" aria-expanded={filtrosAbertos} aria-controls="management-filters" onClick={() => setFiltrosAbertos((aberto) => !aberto)}>⚙ <span>Filtros</span></button></div></header>
    <div className="management-tabs" role="tablist" aria-label="Áreas da gestão"><button role="tab" aria-selected={aba === 'VISAO_GERAL'} className={aba === 'VISAO_GERAL' ? 'active' : ''} onClick={() => setAba('VISAO_GERAL')}>Visão geral</button><button role="tab" aria-selected={aba === 'EXTRATO'} className={aba === 'EXTRATO' ? 'active' : ''} onClick={() => setAba('EXTRATO')}>Extrato</button></div>
    {filtrosAbertos && <form id="management-filters" className="period-filter card" onSubmit={aplicarFiltros}><div className="filter-fields"><div className="field"><label htmlFor="dashboard-inicio">De</label><input id="dashboard-inicio" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} required /></div><div className="field"><label htmlFor="dashboard-fim">Até</label><input id="dashboard-fim" type="date" value={fim} onChange={(e) => setFim(e.target.value)} required /></div><button className="btn btn-primary" type="submit">Aplicar</button><button className="btn" type="button" onClick={limparFiltros}>Limpar</button></div></form>}
    {erro && <p className="form-error" role="alert">{erro}</p>}
    {carregando && <p className="loading-state" role="status">Carregando gestão…</p>}
    {!carregando && resumo && aba === 'VISAO_GERAL' && <section className="overview-sections" role="tabpanel">
      <section className="management-section"><h2>Situação atual</h2><div className="metric-grid metric-grid-two"><Stat label="OS abertas" valor={String(resumo.osAbertas)} contexto="Aguardando ou em atendimento" /><Stat label="A receber" valor={formatMoeda(resumo.totalAReceber)} contexto="Saldo pendente das OS" /></div></section>
      <section className="management-section"><h2>Movimentação no período</h2><div className="metric-grid metric-grid-three"><Stat label="Recebido" valor={formatMoeda(resumo.recebidoNoPeriodo)} contexto="Pagamentos efetivamente recebidos" /><Stat label="Despesas pagas" valor={formatMoeda(resumo.despesasNoPeriodo)} contexto="Saídas registradas e pagas" /><Stat label="Saldo do período" valor={formatMoeda(resumo.saldoMovimentacao)} contexto="Recebido − despesas pagas" destaque="highlight" /></div></section>
      <section className="management-section"><h2>Produção no período</h2><div className="production-summary"><div><small>Serviços concluídos</small><strong>{formatMoeda(resumo.valorServicosConcluidos)}</strong><small>Valor das OS finalizadas; não representa recebimento.</small></div><span>{resumo.concluidasNoPeriodo} OS</span></div></section>
      {resumo.pendenciasLegadas > 0 && <section className="legacy-warning"><h2>Recebimentos antigos para conferir</h2><p>Esses valores reduzem o saldo da OS, mas não entram no extrato enquanto estiverem sem data.</p><div className="legacy-list">{resumo.recebimentosLegadosPendentes.map((ordem) => <div key={ordem.id}><span><strong>{ordem.numero} · {ordem.cliente?.nome || 'Cliente'}</strong><small>{formatMoeda(ordem.valorRecebidoLegado)}</small></span><button className="btn" onClick={() => setModal({ legado: ordem })}>Conferir recebimento</button></div>)}</div></section>}
    </section>}
    {!carregando && resumo && aba === 'EXTRATO' && <section className="extract-section" role="tabpanel"><div className="extract-heading"><div><h2>Extrato geral</h2><p>Entradas e despesas registradas no período.</p></div><button className="btn btn-primary" onClick={() => setModal({ despesa: null })}>+ Registrar despesa</button></div><div className="extract-ledger">{movimentos.map((m) => <article className="extract-entry" key={`${m.tipo}-${m.id}`}><time>{formatDataHora(m.dataHora)}</time><div><strong>{m.descricao}</strong><small>{m.tipo === 'ENTRADA' ? `Cliente: ${m.cliente?.nome || 'Cliente'} · ${m.formaPagamento || ''}` : `Despesa · ${m.categoria || 'Outras despesas'} · ${m.formaPagamento || ''}`}</small>{m.ordemServicoId && <small>OS vinculada: {m.ordem?.numero || m.ordemServicoId}</small>}</div><b className={m.tipo === 'ENTRADA' ? 'money-in' : 'money-out'}>{m.tipo === 'ENTRADA' ? '+' : '−'} {formatMoeda(m.valor)}</b>{m.tipo === 'SAIDA' && <div className="row-actions"><button onClick={() => setModal({ despesa: m })}>Editar</button><button onClick={() => excluirDespesa(m)}>Excluir</button></div>}</article>)}{movimentos.length === 0 && <p className="empty-state">Nenhuma movimentação no período.</p>}</div></section>}
    {!carregando && !resumo && !erro && <p className="empty-state">Nenhum dado disponível.</p>}
    {modal?.legado ? <RegularizarLegadoModal ordem={modal.legado} onClose={() => setModal(null)} /> : modal && <DespesaModal despesa={modal.despesa} ordens={db.listOrdens()} onClose={() => setModal(null)} />}
  </main>;
}
function Stat({ label, valor, destaque = '', contexto }) { return <div className={`metric-card ${destaque}`}><small>{label}</small><strong>{valor}</strong><span>{contexto}</span></div>; }
function RegularizarLegadoModal({ ordem, onClose }) {
  const [dataHora, setDataHora] = useState('');
  const [formaPagamento, setFormaPagamento] = useState('PIX');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState('');
  async function salvar() {
    try {
      await db.regularizarRecebimentoLegado(ordem.id, {
        dataHora: inputSaoPauloParaISO(dataHora), formaPagamento, observacao,
      });
      onClose();
    } catch (err) { setErro(err.message); }
  }
  return <Modal title={`Conferir recebimento de ${ordem.numero}`} onClose={onClose}><p className="modal-copy">O valor de {formatMoeda(ordem.valorRecebidoLegado)} já está considerado como recebido. Esta conferência apenas o transforma em uma entrada datada, sem alterar o total recebido. Se a data real não for conhecida, feche esta tela e mantenha a pendência.</p><div className="form-grid"><div className="field"><label>Data e hora reais</label><input type="datetime-local" required value={dataHora} onChange={(e) => setDataHora(e.target.value)} /></div><div className="field"><label>Forma de pagamento</label><select value={formaPagamento} onChange={(e) => setFormaPagamento(e.target.value)}>{FORMAS_PAGAMENTO.map((forma) => <option key={forma}>{forma}</option>)}</select></div></div><div className="field"><label>Observação da conferência</label><input value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Ex.: conferido no extrato" /></div>{erro && <p className="form-error">{erro}</p>}<button className="btn btn-primary btn-block" onClick={salvar}>Confirmar recebimento antigo</button></Modal>;
}

function DespesaModal({ despesa, categorias, ordens, onClose }) {
  const [dados, setDados] = useState({
    descricao: despesa?.descricao || '', categoriaId: despesa?.categoriaId || categorias.find((c)=>c.nome===despesa?.categoria)?.id || categorias.find((c)=>c.situacao==='ATIVA')?.id || '', valor: String(despesa?.valor ?? ''),
    dataHora: isoParaInputSaoPaulo(despesa?.dataHora) || agoraInputSaoPaulo(), formaPagamento: despesa?.formaPagamento || 'PIX', ordemServicoId: despesa?.ordemServicoId || '', observacao: despesa?.observacao || '',
  });
  const [erro, setErro] = useState('');
  const campo = (nome, valor) => setDados((atual) => ({ ...atual, [nome]: valor }));
  async function salvar() {
    try {
      const payload = { ...dados, dataHora: inputSaoPauloParaISO(dados.dataHora), ordemServicoId: dados.ordemServicoId || null };
      if (despesa) await db.atualizarDespesa(despesa.id, payload); else await db.criarDespesa(payload);
      onClose();
    } catch (err) { setErro(err.message); }
  }
  return <Modal title={despesa ? 'Corrigir despesa paga' : 'Registrar despesa paga'} onClose={onClose}><p className="modal-copy">Este cadastro representa dinheiro que já saiu do caixa.</p><div className="field"><label>Descrição</label><input value={dados.descricao} onChange={(e) => campo('descricao', e.target.value)} /></div><div className="field"><label>Categoria</label><select value={dados.categoriaId} onChange={(e) => campo('categoriaId', e.target.value)} required><option value="">Selecione</option>{categorias.filter(c=>c.situacao==='ATIVA'||c.id===dados.categoriaId).map(c=><option key={c.id} value={c.id}>{c.nome}{c.situacao==='INATIVA'?' (inativa)':''}</option>)}</select></div><div className="form-grid"><div className="field"><label>Valor pago (R$)</label><input type="number" min="0.01" step="0.01" value={dados.valor} onChange={(e) => campo('valor', e.target.value)} /></div><div className="field"><label>Data e hora do pagamento</label><input type="datetime-local" value={dados.dataHora} onChange={(e) => campo('dataHora', e.target.value)} /></div></div>{erro && <p className="form-error">{erro}</p>}<button className="btn btn-primary btn-block" onClick={salvar}>{despesa ? 'Salvar correção' : 'Registrar despesa paga'}</button></Modal>;
}
