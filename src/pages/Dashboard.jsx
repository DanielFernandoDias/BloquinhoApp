import { useEffect, useState } from 'react';
import { db } from '../lib/store.js';
import { formatMoeda, formatData, statusOSLabel, statusOSBadgeClass, garantiaUrgenciaClass } from '../lib/format.js';
import { auth } from '../lib/auth.js';

export default function Dashboard() {
  const [metricas, setMetricas] = useState({ osAbertas: 0, concluidasNoMes: 0, faturamentoDoMes: 0, aReceber: 0, lucroPecasDoMes: 0 });
  const [vencendo, setVencendo] = useState([]);
  const [ordens, setOrdens] = useState([]);

  useEffect(() => {
    setMetricas(db.metricasDoMes());
    setVencendo(db.garantiasVencendo(30));
    setOrdens(db.listOrdens().slice(0, 8));
  }, []);

  return (
    <div className="content">
      <section className="dashboard-hero">
        <div><span className="eyebrow">VISÃO GERAL</span><h1>Olá, {auth.getSessao()?.nome?.split(' ')[0]}.</h1><p>Veja como está sua operação neste mês.</p></div>
        <div className="hero-orb">{metricas.concluidasNoMes}<small>serviços concluídos</small></div>
      </section>
      <div className="stat-grid">
        <div className="stat-card">
          <p className="stat-label">OS abertas</p>
          <p className="stat-value">{metricas.osAbertas}</p>
        </div>
        <div className="stat-card">
          <p className="stat-label">Concluídas no mês</p>
          <p className="stat-value">{metricas.concluidasNoMes}</p>
        </div>
        <div className="stat-card">
          <p className="stat-label">Faturamento do mês</p>
          <p className="stat-value">{formatMoeda(metricas.faturamentoDoMes)}</p>
        </div>
        <div className="stat-card warning">
          <p className="stat-label">A receber</p>
          <p className="stat-value">{formatMoeda(metricas.aReceber)}</p>
        </div>
        <div className="stat-card">
          <p className="stat-label">Lucro nas peças</p>
          <p className="stat-value">{formatMoeda(metricas.lucroPecasDoMes)}</p>
        </div>
        <div className="stat-card warning">
          <p className="stat-label">Garantias vencendo (30d)</p>
          <p className="stat-value">{vencendo.length}</p>
        </div>
      </div>

      <p className="section-title" style={{ marginTop: 0 }}>Garantias vencendo</p>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <table>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Serviço</th>
              <th>Vence em</th>
            </tr>
          </thead>
          <tbody>
            {vencendo.map((g) => (
              <tr key={g.id}>
                <td>{g.cliente?.nome}</td>
                <td style={{ color: 'var(--text-secondary)' }}>{g.ordem?.descricao}</td>
                <td>
                  <span className={`badge ${garantiaUrgenciaClass(g.diasRestantes)}`}>
                    {g.diasRestantes <= 0 ? 'vence hoje' : `${g.diasRestantes} dias`}
                  </span>
                </td>
              </tr>
            ))}
            {vencendo.length === 0 && (
              <tr><td colSpan={3} style={{ color: 'var(--text-muted)' }}>Nenhuma garantia vencendo.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="section-title">Ordens de serviço recentes</p>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <table>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Data</th>
              <th>Valor</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {ordens.map((o) => (
              <tr key={o.id}>
                <td>{o.cliente?.nome}</td>
                <td style={{ color: 'var(--text-secondary)' }}>{formatData(o.dataAbertura)}</td>
                <td>{formatMoeda(o.valor)}</td>
                <td><span className={`badge ${statusOSBadgeClass(o.status)}`}>{statusOSLabel(o.status)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
