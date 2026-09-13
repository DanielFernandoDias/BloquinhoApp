import { useEffect, useMemo, useState } from 'react';
import { CATEGORIAS_DESPESA, db } from '../lib/remote-store.js';
import { agoraInputSaoPaulo, formatDataHora, formatMoeda, inputSaoPauloParaISO, isoParaInputSaoPaulo, statusPagamentoLabel } from '../lib/format.js';
import { auth } from '../lib/auth-api.js';
import Modal from '../components/Modal.jsx';

const FORMAS_PAGAMENTO = ['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Transferência', 'Boleto', 'Outro'];
function hojeSaoPaulo() { return agoraInputSaoPaulo().slice(0, 10); }
function inicioMes() { return `${hojeSaoPaulo().slice(0, 7)}-01`; }
function formatarDataUTC(data) { return data.toISOString().slice(0, 10); }

export default function Dashboard() {
  const [inicio, setInicio] = useState(inicioMes());
  const [fim, setFim] = useState(hojeSaoPaulo());
  const [inicioAplicado, setInicioAplicado] = useState(inicio);
  const [fimAplicado, setFimAplicado] = useState(fim);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [aba, setAba] = useState('VISAO_GERAL');
  const [resumo, setResumo] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [modal, setModal] = useState(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    const carregarResumo = async (motivo = 'carregar') => {
      if (motivo === 'atualizar') setCarregando(true);
      try {
        const r = await db.resumoFinanceiro({ inicio: inicioAplicado, fim: fimAplicado });
        if (ativo) { setResumo(r); setErro(''); }
      } catch (err) {
        if (ativo) {
          setResumo(null);
          setErro(motivo === 'atualizar' ? 'A atualização da gestão falhou. Tente novamente.' : (err.message || 'Não foi possível carregar a gestão.'));
        }
      } finally { if (ativo) setCarregando(false); }
    };
    carregarResumo();
    const remover = db.subscribe(() => { carregarResumo('atualizar'); });
    return () => { ativo = false; remover(); };
  }, [inicioAplicado, fimAplicado]);

  const movimentos = useMemo(() => resumo ? [...resumo.recebimentos.map((r) => ({ ...r, tipo: 'ENTRADA', descricao: `${r.ordem?.numero || 'OS'} · ${r.cliente?.nome || 'Cliente'}` })), ...resumo.despesas.map((d) => ({ ...d, tipo: 'SAIDA' }))].sort((a, b) => new Date(b.dataHora) - new Date(a.dataHora)) : [], [resumo]);
  function aplicarFiltros(event) { event?.preventDefault(); if (!inicio || !fim || inicio > fim) { setErro('A data inicial deve ser anterior ou igual à data final.'); return; } setErro(''); setInicioAplicado(inicio); setFimAplicado(fim); setFiltrosAbertos(false); }
  function limparFiltros() { const novoInicio = inicioMes(); const novoFim = hojeSaoPaulo(); setInicio(novoInicio); setFim(novoFim); setInicioAplicado(novoInicio); setFimAplicado(novoFim); setErro(''); setFiltrosAbertos(false); }
  function usarPeriodo(novoInicio, novoFim) { setInicio(novoInicio); setFim(novoFim); setInicioAplicado(novoInicio); setFimAplicado(novoFim); setFiltrosAbertos(false); }
  function usarHoje() { const hoje = hojeSaoPaulo(); usarPeriodo(hoje, hoje); }
  function usarMes() { usarPeriodo(inicioMes(), hojeSaoPaulo()); }
  function usarSemana() { const hoje = hojeSaoPaulo(); const [ano, mes, dia] = hoje.split('-').map(Number); const atual = new Date(Date.UTC(ano, mes - 1, dia)); atual.setUTCDate(atual.getUTCDate() - ((atual.getUTCDay() + 6) % 7)); usarPeriodo(formatarDataUTC(atual), hoje); }
  function usarMesPassado() { const [ano, mes] = hojeSaoPaulo().split('-').map(Number); usarPeriodo(formatarDataUTC(new Date(Date.UTC(ano, mes - 2, 1))), formatarDataUTC(new Date(Date.UTC(ano, mes - 1, 0)))); }
  async function excluirDespesa(despesa) { if (!window.confirm(`Excluir a despesa “${despesa.descricao}” de ${formatMoeda(despesa.valor)}?`)) return; try { await db.excluirDespesa(despesa.id); } catch (err) { window.alert(err.message); } }

  const sessao = auth.getSessao();
  const nomeUsuario = sessao?.nome === 'Conta demo' ? (db.getPrestador().nome || 'usuário') : (sessao?.nome || db.getPrestador().nome || 'usuário');
  return <div className="content">
    <section className="dashboard-hero"><div><span className="eyebrow">GESTÃO OPERACIONAL</span><h1>Olá, {nomeUsuario}.</h1><p>Período aplicado: {inicioAplicado} a {fimAplicado}. O último dia está incluído.</p></div><div className="hero-orb">{resumo?.concluidasNoPeriodo || 0}<small>serviços no período</small></div></section>
    <section className="management-toolbar" aria-label="Filtros de gestão"><div><strong>Período aplicado: {inicioAplicado} a {fimAplicado}</strong><small>Resumo e extrato usam as datas de movimentação/conclusão. OS abertas e total a receber são situação atual.</small></div><button className="btn" type="button" aria-expanded={filtrosAbertos} aria-controls="management-filters" onClick={() => setFiltrosAbertos((aberto) => !aberto)}>Filtros</button></section>
    {filtrosAbertos && <form id="management-filters" className="period-filter card" onSubmit={aplicarFiltros}><div className="filter-fields"><div className="field"><label htmlFor="dashboard-inicio">Data inicial</label><input id="dashboard-inicio" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} required /></div><div className="field"><label htmlFor="dashboard-fim">Data final</label><input id="dashboard-fim" type="date" value={fim} onChange={(e) => setFim(e.target.value)} required /></div></div><div className="filter-shortcuts"><button className="btn" type="button" onClick={usarHoje}>Hoje</button><button className="btn" type="button" onClick={usarSemana}>Esta semana</button><button className="btn" type="button" onClick={usarMes}>Este mês</button><button className="btn" type="button" onClick={usarMesPassado}>Mês passado</button></div><p>Somente o período é suportado pela API de resumo.</p><div className="filter-actions"><button className="btn" type="button" onClick={limparFiltros}>Limpar</button><button className="btn btn-primary" type="submit">Aplicar</button></div></form>}
    {erro && <p className="form-error" role="alert">{erro}</p>}
    {carregando && <p className="loading-state" role="status">Carregando gestão…</p>}
    {!carregando && resumo && <>
      <div className="management-tabs" role="tablist" aria-label="Seções da gestão"><button role="tab" aria-selected={aba === 'VISAO_GERAL'} className={aba === 'VISAO_GERAL' ? 'active' : ''} onClick={() => setAba('VISAO_GERAL')}>Visão geral</button><button role="tab" aria-selected={aba === 'EXTRATO'} className={aba === 'EXTRATO' ? 'active' : ''} onClick={() => setAba('EXTRATO')}>Extrato</button></div>
      {aba === 'VISAO_GERAL' && <section role="tabpanel"><div className="stat-grid finance-stats"><Stat label="OS em aberto agora" valor={String(resumo.osAbertas)} contexto="Situação atual" /><Stat label="OS concluídas" valor={String(resumo.concluidasNoPeriodo)} contexto="No período de conclusão" /><Stat label="Serviços concluídos" valor={formatMoeda(resumo.valorServicosConcluidos)} contexto="Valor das OS concluídas no período" /><Stat label="Recebido" valor={formatMoeda(resumo.recebidoNoPeriodo)} contexto="Entradas efetivas no período" /><Stat label="Despesas pagas" valor={formatMoeda(resumo.despesasNoPeriodo)} contexto="Saídas no período" /><Stat label="Saldo de caixa" valor={formatMoeda(resumo.saldoMovimentacao)} contexto="Recebido menos despesas no período" destaque={resumo.saldoMovimentacao < 0 ? 'danger' : 'success'} /><Stat label="Total a receber" valor={formatMoeda(resumo.totalAReceber)} contexto="Situação atual" destaque="warning" /><Stat label="Margem estimada das peças" valor={formatMoeda(resumo.margemBrutaPecas)} contexto="Estimativa no período" /></div><p className="section-caption">Serviços concluídos representam o valor contratado. Recebido representa somente pagamentos efetivamente registrados.</p>{resumo.pendenciasLegadas > 0 && <section className="legacy-warning"><h2>Recebimentos antigos para conferir</h2><p>Esses valores reduzem o saldo da OS, mas não entram no extrato enquanto estiverem sem data.</p><div className="legacy-list">{resumo.recebimentosLegadosPendentes.map((ordem) => <div key={ordem.id}><span><strong>{ordem.numero} · {ordem.cliente?.nome || 'Cliente'}</strong><small>{formatMoeda(ordem.valorRecebidoLegado)}</small></span><button className="btn" onClick={() => setModal({ legado: ordem })}>Conferir recebimento</button></div>)}</div></section>}<GraficoDespesas despesas={resumo.despesas} /><p className="section-title">Serviços concluídos no período</p><div className="card table-card"><table><thead><tr><th>OS</th><th>Cliente / serviço</th><th>Conclusão</th><th>Valor do serviço</th><th>Recebido</th><th>Pendente</th><th>Situação</th></tr></thead><tbody>{resumo.ordensConcluidas.map((o) => <tr key={o.id}><td><strong>{o.numero}</strong></td><td>{o.cliente?.nome}<small className="table-subtitle">{o.descricao}</small></td><td>{formatDataHora(o.dataConclusao)}</td><td>{formatMoeda(o.valor)}</td><td>{formatMoeda(o.valorRecebido)}</td><td>{formatMoeda(o.saldoPendente)}</td><td><span className={`badge ${o.statusPagamento === 'PAGO' ? 'badge-success' : 'badge-warning'}`}>{o.status === 'CANCELADA' ? 'Cancelada · financeiro preservado' : statusPagamentoLabel(o.statusPagamento)}</span></td></tr>)}{resumo.ordensConcluidas.length === 0 && <tr><td colSpan="7" className="empty-cell">Nenhum serviço concluído no período.</td></tr>}</tbody></table></div></section>}
      {aba === 'EXTRATO' && <section role="tabpanel"><div className="section-heading-row"><p className="section-caption">Entradas e despesas em ordem cronológica pela data da movimentação.</p><button className="btn btn-primary" onClick={() => setModal({ despesa: null })}>+ Registrar despesa paga</button></div><div className="card table-card"><table className="extract-table"><thead><tr><th>Data e hora</th><th>Tipo</th><th>Descrição</th><th>Categoria / forma</th><th>Valor</th><th></th></tr></thead><tbody>{movimentos.map((m) => <tr key={`${m.tipo}-${m.id}`}><td>{formatDataHora(m.dataHora)}</td><td><span className={`badge ${m.tipo === 'ENTRADA' ? 'badge-success' : 'badge-danger'}`}>{m.tipo === 'ENTRADA' ? 'Entrada' : 'Saída paga'}</span></td><td>{m.descricao}{m.ordemServicoId && m.tipo === 'SAIDA' && <small className="table-subtitle">{m.ordem?.numero || 'OS vinculada'}</small>}</td><td>{m.tipo === 'ENTRADA' ? m.formaPagamento : `${m.categoria} · ${m.formaPagamento}`}</td><td className={m.tipo === 'ENTRADA' ? 'money-in' : 'money-out'}>{m.tipo === 'ENTRADA' ? '+' : '−'} {formatMoeda(m.valor)}</td><td>{m.tipo === 'SAIDA' && <div className="row-actions"><button onClick={() => setModal({ despesa: m })}>Editar</button><button onClick={() => excluirDespesa(m)}>Excluir</button></div>}</td></tr>)}{movimentos.length === 0 && <tr><td colSpan="6" className="empty-cell">Nenhuma movimentação no período.</td></tr>}</tbody></table></div><div className="extract-list" aria-label="Movimentações em lista">{movimentos.map((m) => <article className="extract-item" key={`card-${m.tipo}-${m.id}`}><div><strong>{m.tipo === 'ENTRADA' ? 'Entrada' : 'Saída paga'}</strong><small>{formatDataHora(m.dataHora)}</small></div><p>{m.descricao}</p><small>Data e hora: {formatDataHora(m.dataHora)}</small><small>{m.categoria && `Categoria: ${m.categoria}`}{m.categoria && m.formaPagamento ? ' · ' : ''}{m.formaPagamento && `Forma: ${m.formaPagamento}`}</small>{m.ordemServicoId && <small>OS: {m.ordem?.numero || 'OS vinculada'}</small>}<b className={m.tipo === 'ENTRADA' ? 'money-in' : 'money-out'}>{m.tipo === 'ENTRADA' ? '+' : '−'} {formatMoeda(m.valor)}</b>{m.tipo === 'SAIDA' && <div className="row-actions"><button onClick={() => setModal({ despesa: m })}>Editar</button><button onClick={() => excluirDespesa(m)}>Excluir</button></div>}</article>)}</div></section>}
    </>}
    {!carregando && !resumo && !erro && <p className="empty-state">Nenhum dado disponível.</p>}
    {modal?.legado ? <RegularizarLegadoModal ordem={modal.legado} onClose={() => setModal(null)} /> : modal && <DespesaModal despesa={modal.despesa} ordens={db.listOrdens()} onClose={() => setModal(null)} />}
  </div>;
}
function Stat({ label, valor, destaque = '', contexto }) { return <div className={`stat-card ${destaque}`}><p className="stat-label">{label}</p><p className="stat-value">{valor}</p>{contexto && <small className="stat-context">{contexto}</small>}</div>; }
function GraficoDespesas({ despesas }) {
  const cores = ['#0f6e56', '#d97706', '#2563eb', '#7c3aed', '#dc2626', '#0891b2', '#65a30d', '#c2410c', '#64748b'];
  const porCategoria = Object.values(despesas.reduce((grupos, despesa) => { const categoria = despesa.categoria || 'Outras despesas'; grupos[categoria] = grupos[categoria] || { categoria, valor: 0 }; grupos[categoria].valor += Number(despesa.valor || 0); return grupos; }, {})).sort((a, b) => b.valor - a.valor);
  const total = porCategoria.reduce((soma, item) => soma + item.valor, 0); let acumulado = 0;
  const fatias = porCategoria.map((item, indice) => { const inicio = acumulado; acumulado += total ? (item.valor / total) * 100 : 0; return { ...item, cor: cores[indice % cores.length], inicio, fim: acumulado }; });
  const gradiente = fatias.map((item) => `${item.cor} ${item.inicio}% ${item.fim}%`).join(', ');
  return <section><p className="section-title">Maiores despesas por categoria</p><p className="section-caption">Distribuição das despesas pagas no período selecionado.</p><div className="card expense-chart-card">{total > 0 ? <><div className="expense-pie" style={{ background: `conic-gradient(${gradiente})` }} role="img" aria-label={`Gráfico de despesas por categoria, total ${formatMoeda(total)}`}><span>{formatMoeda(total)}<small>Total pago</small></span></div><div className="expense-legend">{fatias.map((item) => <div key={item.categoria}><span className="expense-dot" style={{ background: item.cor }} /><p><strong>{item.categoria}</strong><small>{formatMoeda(item.valor)} · {Math.round((item.valor / total) * 100)}%</small></p></div>)}</div></> : <p className="empty-state">Nenhuma despesa paga no período selecionado.</p>}</div></section>;
}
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

function DespesaModal({ despesa, ordens, onClose }) {
  const [dados, setDados] = useState({
    descricao: despesa?.descricao || '', categoria: despesa?.categoria || CATEGORIAS_DESPESA[0], valor: String(despesa?.valor ?? ''),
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
  return <Modal title={despesa ? 'Corrigir despesa paga' : 'Registrar despesa paga'} onClose={onClose}><p className="modal-copy">Este cadastro representa dinheiro que já saiu do caixa. Usar uma peça na OS não cria esta despesa automaticamente.</p><div className="field"><label>Descrição</label><input value={dados.descricao} onChange={(e) => campo('descricao', e.target.value)} placeholder="Ex.: Compra de tubos de cobre" /></div><div className="field"><label>Categoria</label><select value={dados.categoria} onChange={(e) => campo('categoria', e.target.value)}>{CATEGORIAS_DESPESA.map((categoria) => <option key={categoria}>{categoria}</option>)}</select></div><div className="form-grid"><div className="field"><label>Valor pago (R$)</label><input type="number" min="0.01" step="0.01" value={dados.valor} onChange={(e) => campo('valor', e.target.value)} /></div><div className="field"><label>Data e hora do pagamento</label><input type="datetime-local" value={dados.dataHora} onChange={(e) => campo('dataHora', e.target.value)} /></div><div className="field"><label>Forma de pagamento</label><select value={dados.formaPagamento} onChange={(e) => campo('formaPagamento', e.target.value)}>{FORMAS_PAGAMENTO.map((forma) => <option key={forma}>{forma}</option>)}</select></div><div className="field"><label>Vincular a uma OS (opcional)</label><select value={dados.ordemServicoId} onChange={(e) => campo('ordemServicoId', e.target.value)}><option value="">Sem vínculo</option>{ordens.map((o) => <option key={o.id} value={o.id}>{o.numero} · {o.cliente?.nome}</option>)}</select></div></div><div className="field"><label>Observação opcional</label><textarea rows="3" value={dados.observacao} onChange={(e) => campo('observacao', e.target.value)} /></div>{erro && <p className="form-error">{erro}</p>}<button className="btn btn-primary btn-block" onClick={salvar}>{despesa ? 'Salvar correção' : 'Registrar despesa paga'}</button></Modal>;
}
