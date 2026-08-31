import { useEffect, useMemo, useState } from 'react';
import { CATEGORIAS_DESPESA, db } from '../lib/store.js';
import {
  agoraInputSaoPaulo, formatDataHora, formatMoeda, inputSaoPauloParaISO,
  isoParaInputSaoPaulo, statusOSBadgeClass, statusOSLabel, statusPagamentoLabel,
} from '../lib/format.js';
import { auth } from '../lib/auth.js';
import Modal from '../components/Modal.jsx';

const FORMAS_PAGAMENTO = ['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Transferência', 'Boleto', 'Outro'];

function hojeSaoPaulo() { return agoraInputSaoPaulo().slice(0, 10); }
function inicioMes() { return `${hojeSaoPaulo().slice(0, 7)}-01`; }

export default function Dashboard() {
  const [inicio, setInicio] = useState(inicioMes());
  const [fim, setFim] = useState(hojeSaoPaulo());
  const [aba, setAba] = useState('PRODUCAO');
  const [resumo, setResumo] = useState(null);
  const [vencendo, setVencendo] = useState([]);
  const [modal, setModal] = useState(null);
  const [erro, setErro] = useState('');

  function recarregar() {
    try { setResumo(db.resumoFinanceiro({ inicio, fim })); setVencendo(db.garantiasVencendo(30)); setErro(''); }
    catch (err) { setErro(err.message); }
  }

  useEffect(() => { recarregar(); return db.subscribe(recarregar); }, [inicio, fim]);

  const movimentos = useMemo(() => {
    if (!resumo) return [];
    return [
      ...resumo.recebimentos.map((r) => ({ ...r, tipo: 'ENTRADA', descricao: `${r.ordem?.numero || 'OS'} · ${r.cliente?.nome || 'Cliente'}` })),
      ...resumo.despesas.map((d) => ({ ...d, tipo: 'SAIDA' })),
    ].sort((a, b) => new Date(b.dataHora) - new Date(a.dataHora));
  }, [resumo]);

  function usarHoje() { const hoje = hojeSaoPaulo(); setInicio(hoje); setFim(hoje); }
  function usarMes() { setInicio(inicioMes()); setFim(hojeSaoPaulo()); }
  function excluirDespesa(despesa) {
    if (!window.confirm(`Excluir a despesa “${despesa.descricao}” de ${formatMoeda(despesa.valor)}?`)) return;
    try { db.excluirDespesa(despesa.id); } catch (err) { window.alert(err.message); }
  }

  if (!resumo) return <div className="content">Carregando gestão…</div>;

  return (
    <div className="content">
      <section className="dashboard-hero">
        <div><span className="eyebrow">GESTÃO OPERACIONAL</span><h1>Olá, {auth.getSessao()?.nome?.split(' ')[0]}.</h1><p>Produção e caixa são apurados por suas próprias datas.</p></div>
        <div className="hero-orb">{resumo.concluidasNoPeriodo}<small>serviços no período</small></div>
      </section>

      <section className="period-filter card">
        <div className="filter-fields"><div className="field"><label>Data inicial</label><input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></div><div className="field"><label>Data final</label><input type="date" value={fim} onChange={(e) => setFim(e.target.value)} /></div></div>
        <div className="filter-shortcuts"><button className="btn" onClick={usarHoje}>Hoje</button><button className="btn" onClick={usarMes}>Este mês</button></div>
        <p>Datas e horas exibidas em America/Sao_Paulo. O último dia do intervalo está incluído.</p>
      </section>
      {erro && <p className="form-error">{erro}</p>}

      <div className="stat-grid finance-stats">
        <Stat label="OS em aberto agora" valor={String(resumo.osAbertas)} />
        <Stat label="OS concluídas no período" valor={String(resumo.concluidasNoPeriodo)} />
        <Stat label="Serviços concluídos no período" valor={formatMoeda(resumo.valorServicosConcluidos)} />
        <Stat label="Recebido no período" valor={formatMoeda(resumo.recebidoNoPeriodo)} />
        <Stat label="Despesas pagas no período" valor={formatMoeda(resumo.despesasNoPeriodo)} />
        <Stat label="Saldo de movimentação" valor={formatMoeda(resumo.saldoMovimentacao)} destaque={resumo.saldoMovimentacao < 0 ? 'danger' : 'success'} />
        <Stat label="Total a receber atual" valor={formatMoeda(resumo.totalAReceber)} destaque="warning" />
        <Stat label="Margem bruta estimada das peças" valor={formatMoeda(resumo.margemBrutaPecas)} />
      </div>

      {resumo.pendenciasLegadas > 0 && <p className="legacy-warning">Há {resumo.pendenciasLegadas} OS com valor recebido legado sem data. Ele reduz o saldo atual, mas não entra em nenhum período de caixa até conferência.</p>}

      <div className="management-tabs"><button className={aba === 'PRODUCAO' ? 'active' : ''} onClick={() => setAba('PRODUCAO')}>Serviços concluídos</button><button className={aba === 'CAIXA' ? 'active' : ''} onClick={() => setAba('CAIXA')}>Entradas e saídas</button></div>

      {aba === 'PRODUCAO' && <section>
        <p className="section-caption">Filtrados pela data de conclusão da OS.</p>
        <div className="card table-card"><table><thead><tr><th>OS</th><th>Cliente / serviço</th><th>Conclusão</th><th>Total</th><th>Recebido</th><th>Pendente</th><th>Situação</th></tr></thead><tbody>
          {resumo.ordensConcluidas.map((o) => <tr key={o.id}><td><strong>{o.numero}</strong></td><td>{o.cliente?.nome}<small className="table-subtitle">{o.descricao}</small></td><td>{formatDataHora(o.dataConclusao)}</td><td>{formatMoeda(o.valor)}</td><td>{formatMoeda(o.valorRecebido)}</td><td>{formatMoeda(o.saldoPendente)}</td><td><span className={`badge ${o.status === 'CANCELADA' ? 'badge-danger' : o.statusPagamento === 'PAGO' ? 'badge-success' : 'badge-warning'}`}>{o.status === 'CANCELADA' ? 'Cancelada · financeiro preservado' : statusPagamentoLabel(o.statusPagamento)}</span></td></tr>)}
          {resumo.ordensConcluidas.length === 0 && <tr><td colSpan="7" className="empty-cell">Nenhuma OS concluída no período.</td></tr>}
        </tbody></table></div>
      </section>}

      {aba === 'CAIXA' && <section>
        <div className="section-heading-row"><p className="section-caption">Recebimentos e despesas já pagas, filtrados pela data da movimentação.</p><button className="btn btn-primary" onClick={() => setModal({ despesa: null })}>+ Registrar despesa paga</button></div>
        <div className="card table-card"><table><thead><tr><th>Data e hora</th><th>Tipo</th><th>Descrição</th><th>Categoria / forma</th><th>Valor</th><th></th></tr></thead><tbody>
          {movimentos.map((m) => <tr key={`${m.tipo}-${m.id}`}><td>{formatDataHora(m.dataHora)}</td><td><span className={`badge ${m.tipo === 'ENTRADA' ? 'badge-success' : 'badge-danger'}`}>{m.tipo === 'ENTRADA' ? 'Entrada' : 'Saída paga'}</span></td><td>{m.descricao}{m.ordemServicoId && m.tipo === 'SAIDA' && <small className="table-subtitle">{m.ordem?.numero || 'OS vinculada'}</small>}</td><td>{m.tipo === 'ENTRADA' ? m.formaPagamento : `${m.categoria} · ${m.formaPagamento}`}</td><td className={m.tipo === 'ENTRADA' ? 'money-in' : 'money-out'}>{m.tipo === 'ENTRADA' ? '+' : '−'} {formatMoeda(m.valor)}</td><td>{m.tipo === 'SAIDA' && <div className="row-actions"><button onClick={() => setModal({ despesa: m })}>Editar</button><button onClick={() => excluirDespesa(m)}>Excluir</button></div>}</td></tr>)}
          {movimentos.length === 0 && <tr><td colSpan="6" className="empty-cell">Nenhuma movimentação no período.</td></tr>}
        </tbody></table></div>
      </section>}

      <p className="section-title">Garantias vencendo em até 30 dias</p>
      <div className="card table-card"><table><thead><tr><th>OS</th><th>Cliente</th><th>Serviço</th><th>Vencimento</th></tr></thead><tbody>{vencendo.map((g) => <tr key={g.id}><td>{g.ordem?.numero}</td><td>{g.cliente?.nome}</td><td>{g.ordem?.descricao}</td><td><span className={`badge ${g.diasRestantes <= 3 ? 'badge-danger' : 'badge-warning'}`}>{g.diasRestantes < 0 ? `vencida há ${Math.abs(g.diasRestantes)} dia(s)` : g.diasRestantes === 0 ? 'vence hoje' : `${g.diasRestantes} dia(s)`}</span></td></tr>)}{vencendo.length === 0 && <tr><td colSpan="4" className="empty-cell">Nenhuma garantia vencendo.</td></tr>}</tbody></table></div>

      {modal && <DespesaModal despesa={modal.despesa} ordens={db.listOrdens()} onClose={() => setModal(null)} />}
    </div>
  );
}

function Stat({ label, valor, destaque = '' }) {
  return <div className={`stat-card ${destaque}`}><p className="stat-label">{label}</p><p className="stat-value">{valor}</p></div>;
}

function DespesaModal({ despesa, ordens, onClose }) {
  const [dados, setDados] = useState({
    descricao: despesa?.descricao || '', categoria: despesa?.categoria || CATEGORIAS_DESPESA[0], valor: String(despesa?.valor ?? ''),
    dataHora: isoParaInputSaoPaulo(despesa?.dataHora) || agoraInputSaoPaulo(), formaPagamento: despesa?.formaPagamento || 'PIX', ordemServicoId: despesa?.ordemServicoId || '', observacao: despesa?.observacao || '',
  });
  const [erro, setErro] = useState('');
  const campo = (nome, valor) => setDados((atual) => ({ ...atual, [nome]: valor }));
  function salvar() {
    try {
      const payload = { ...dados, dataHora: inputSaoPauloParaISO(dados.dataHora), ordemServicoId: dados.ordemServicoId || null };
      if (despesa) db.atualizarDespesa(despesa.id, payload); else db.criarDespesa(payload);
      onClose();
    } catch (err) { setErro(err.message); }
  }
  return <Modal title={despesa ? 'Corrigir despesa paga' : 'Registrar despesa paga'} onClose={onClose}><p className="modal-copy">Este cadastro representa dinheiro que já saiu do caixa. Usar uma peça na OS não cria esta despesa automaticamente.</p><div className="field"><label>Descrição</label><input value={dados.descricao} onChange={(e) => campo('descricao', e.target.value)} placeholder="Ex.: Compra de tubos de cobre" /></div><div className="field"><label>Categoria</label><select value={dados.categoria} onChange={(e) => campo('categoria', e.target.value)}>{CATEGORIAS_DESPESA.map((categoria) => <option key={categoria}>{categoria}</option>)}</select></div><div className="form-grid"><div className="field"><label>Valor pago (R$)</label><input type="number" min="0.01" step="0.01" value={dados.valor} onChange={(e) => campo('valor', e.target.value)} /></div><div className="field"><label>Data e hora do pagamento</label><input type="datetime-local" value={dados.dataHora} onChange={(e) => campo('dataHora', e.target.value)} /></div><div className="field"><label>Forma de pagamento</label><select value={dados.formaPagamento} onChange={(e) => campo('formaPagamento', e.target.value)}>{FORMAS_PAGAMENTO.map((forma) => <option key={forma}>{forma}</option>)}</select></div><div className="field"><label>Vincular a uma OS (opcional)</label><select value={dados.ordemServicoId} onChange={(e) => campo('ordemServicoId', e.target.value)}><option value="">Sem vínculo</option>{ordens.map((o) => <option key={o.id} value={o.id}>{o.numero} · {o.cliente?.nome}</option>)}</select></div></div><div className="field"><label>Observação opcional</label><textarea rows="3" value={dados.observacao} onChange={(e) => campo('observacao', e.target.value)} /></div>{erro && <p className="form-error">{erro}</p>}<button className="btn btn-primary btn-block" onClick={salvar}>{despesa ? 'Salvar correção' : 'Registrar despesa paga'}</button></Modal>;
}
