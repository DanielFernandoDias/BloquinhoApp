import { formatDataHora, formatMoeda } from '../lib/format.js';

function Metric({ label, value, note, tone = '' }) {
  return <article className={`home-metric ${tone}`}><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}

function MiniChart({ recebimentos, despesas }) {
  const points = [...recebimentos.map((item) => ({ ...item, kind: 'in' })), ...despesas.map((item) => ({ ...item, kind: 'out' }))];
  const days = [...new Set(points.map((item) => new Date(item.dataHora).toLocaleDateString('pt-BR', { day: '2-digit', timeZone: 'America/Sao_Paulo' })))].slice(-7);
  const max = Math.max(1, ...points.map((item) => Number(item.valor || 0)));
  return <section className="home-card cashflow-card"><header><div><h2>Fluxo financeiro</h2><p>Entradas e saídas por dia</p></div><div className="chart-key"><span>Receita</span><span>Despesa</span></div></header><div className="mini-chart" role="img" aria-label="Gráfico de recebimentos e despesas do período">{days.map((day) => { const dayPoints = points.filter((item) => new Date(item.dataHora).toLocaleDateString('pt-BR', { day: '2-digit', timeZone: 'America/Sao_Paulo' }) === day); const input = dayPoints.filter((item) => item.kind === 'in').reduce((sum, item) => sum + Number(item.valor || 0), 0); const output = dayPoints.filter((item) => item.kind === 'out').reduce((sum, item) => sum + Number(item.valor || 0), 0); return <div className="chart-day" key={day}><i className="bar input" style={{ height: `${Math.max(4, (input / max) * 100)}%` }} /><i className="bar output" style={{ height: `${Math.max(4, (output / max) * 100)}%` }} /><small>{day}</small></div>; })}{days.length === 0 && <p className="empty-state">Sem movimentações no período.</p>}</div></section>;
}

export default function DashboardHome({ resumo, movimentos, onExpense, onFilters, filtersOpen, inicio, fim, setInicio, setFim, apply, clear }) {
  const contas = (resumo.ordensConcluidas || []).filter((ordem) => Number(ordem.saldoPendente || 0) > 0).slice(0, 4);
  const activity = movimentos.slice(0, 4);
  const categories = Object.values((resumo.despesas || []).reduce((all, item) => { const key = item.categoria || 'Outras despesas'; all[key] = all[key] || { name: key, value: 0 }; all[key].value += Number(item.valor || 0); return all; }, {})).sort((a, b) => b.value - a.value).slice(0, 4);
  const categoryTotal = Math.max(1, ...categories.map((item) => item.value));
  return <main className="dashboard-home content">
    <div className="dashboard-toolbar"><div className="period-switch" aria-label="Período selecionado"><span>30 dias</span><button type="button">Mês</button><button type="button">Ano</button></div><button className="icon-button" type="button" aria-expanded={filtersOpen} aria-controls="dashboard-filters" onClick={onFilters} aria-label="Abrir filtros">☷</button></div>
    {filtersOpen && <form id="dashboard-filters" className="home-filters" onSubmit={apply}><label>De<input type="date" value={inicio} onChange={(event) => setInicio(event.target.value)} required /></label><label>Até<input type="date" value={fim} onChange={(event) => setFim(event.target.value)} required /></label><button className="btn btn-primary" type="submit">Aplicar</button><button className="btn" type="button" onClick={clear}>Limpar</button></form>}
    <header className="dashboard-title"><span>VISÃO GERAL</span><h1>Saldo do dia</h1><p>Atualizado conforme as movimentações registradas.</p></header>
    <section className="daily-balance"><span>Saldo disponível</span><strong>{formatMoeda(resumo.saldoMovimentacao)}</strong><div><p>Recebido<b>{formatMoeda(resumo.recebidoNoPeriodo)}</b></p><p>Despesas<b>{formatMoeda(resumo.despesasNoPeriodo)}</b></p></div></section>
    <section className="home-metrics"><Metric label="OS abertas" value={String(resumo.osAbertas)} note="Em atendimento ou aguardando" /><Metric label="A receber" value={formatMoeda(resumo.totalAReceber)} note="Títulos pendentes" tone="warning" /><Metric label="Recebido" value={formatMoeda(resumo.recebidoNoPeriodo)} note="No período" /><Metric label="Despesas" value={formatMoeda(resumo.despesasNoPeriodo)} note="No período" /></section>
    <section className="home-grid"><MiniChart recebimentos={resumo.recebimentos || []} despesas={resumo.despesas || []} /><section className="home-card services-card"><header><div><h2>Serviços concluídos</h2><p>Produção no período</p></div><span>Total {resumo.concluidasNoPeriodo}</span></header>{categories.length ? categories.map((item) => <div className="category-row" key={item.name}><div><span>{item.name}</span><b>{formatMoeda(item.value)}</b></div><i><em style={{ width: `${(item.value / categoryTotal) * 100}%` }} /></i></div>) : <p className="empty-state">Nenhum serviço concluído no período.</p>}</section>
      <section className="home-card receivables-card"><header><div><h2>Contas a receber</h2><p>Próximos recebimentos</p></div><span>Ver todas</span></header>{contas.length ? contas.map((ordem) => <article key={ordem.id}><div><strong>{ordem.cliente?.nome || 'Cliente'}</strong><small>{ordem.numero} · {ordem.descricao}</small></div><b>{formatMoeda(ordem.saldoPendente)}</b></article>) : <p className="empty-state">Nenhuma conta pendente.</p>}</section>
      <section className="home-card activity-card"><header><h2>Atividade recente</h2></header>{activity.length ? activity.map((item) => <article key={`${item.tipo}-${item.id}`}><i className={item.tipo === 'ENTRADA' ? 'positive' : 'negative'} /><div><strong>{item.tipo === 'ENTRADA' ? 'Recebimento registrado' : 'Despesa lançada'} · {formatMoeda(item.valor)}</strong><small>{formatDataHora(item.dataHora)}</small></div></article>) : <p className="empty-state">Ainda não há atividade no período.</p>}</section></section>
    <button className="floating-expense" type="button" onClick={onExpense} aria-label="Registrar despesa">+</button>
  </main>;
}
