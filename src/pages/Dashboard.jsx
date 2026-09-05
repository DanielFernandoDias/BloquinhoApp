import { useEffect, useMemo, useState } from 'react';
import { CATEGORIAS_DESPESA, db } from '../lib/remote-store.js';
import {
  agoraInputSaoPaulo, formatDataHora, formatMoeda, inputSaoPauloParaISO,
  isoParaInputSaoPaulo, statusPagamentoLabel,
} from '../lib/format.js';
import { auth } from '../lib/auth-api.js';
import Modal from '../components/Modal.jsx';

const FORMAS_PAGAMENTO = ['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Transferência', 'Boleto', 'Outro'];

function hojeSaoPaulo() { return agoraInputSaoPaulo().slice(0, 10); }
function inicioMes() { return `${hojeSaoPaulo().slice(0, 7)}-01`; }
function formatarDataUTC(data) { return data.toISOString().slice(0, 10); }

export default function Dashboard() {
  const [inicio, setInicio] = useState(inicioMes());
  const [fim, setFim] = useState(hojeSaoPaulo());
  const [aba, setAba] = useState('CAIXA');
  const [resumo, setResumo] = useState(null);
  const [modal, setModal] = useState(null);
  const [erro, setErro] = useState('');

  async function recarregar() {
    try { setResumo(await db.resumoFinanceiro({ inicio, fim })); setErro(''); }
    catch (err) { setErro(err.message); }
  }

  useEffect(() => { let ativo=true;const carregar=async()=>{try{const r=await db.resumoFinanceiro({inicio,fim});if(ativo){setResumo(r);setErro('');}}catch(err){if(ativo)setErro(err.message);}};carregar();const remover=db.subscribe(carregar);return()=>{ativo=false;remover();}; }, [inicio, fim]);

  const movimentos = useMemo(() => {
    if (!resumo) return [];
    return [
      ...resumo.recebimentos.map((r) => ({ ...r, tipo: 'ENTRADA', descricao: `${r.ordem?.numero || 'OS'} · ${r.cliente?.nome || 'Cliente'}` })),
      ...resumo.despesas.map((d) => ({ ...d, tipo: 'SAIDA' })),
    ].sort((a, b) => new Date(b.dataHora) - new Date(a.dataHora));
  }, [resumo]);

  function usarHoje() { const hoje = hojeSaoPaulo(); setInicio(hoje); setFim(hoje); }
  function usarMes() { setInicio(inicioMes()); setFim(hojeSaoPaulo()); }
  function usarSemana() {
    const hoje = hojeSaoPaulo();
    const [ano, mes, dia] = hoje.split('-').map(Number);
    const atual = new Date(Date.UTC(ano, mes - 1, dia));
    const diasDesdeSegunda = (atual.getUTCDay() + 6) % 7;
    atual.setUTCDate(atual.getUTCDate() - diasDesdeSegunda);
    setInicio(formatarDataUTC(atual)); setFim(hoje);
  }
  function usarMesPassado() {
    const [ano, mes] = hojeSaoPaulo().split('-').map(Number);
    setInicio(formatarDataUTC(new Date(Date.UTC(ano, mes - 2, 1))));
    setFim(formatarDataUTC(new Date(Date.UTC(ano, mes - 1, 0))));
  }
  async function excluirDespesa(despesa) {
    if (!window.confirm(`Excluir a despesa “${despesa.descricao}” de ${formatMoeda(despesa.valor)}?`)) return;
    try { await db.excluirDespesa(despesa.id); } catch (err) { window.alert(err.message); }
  }

  if (!resumo) return <div className="content">Carregando gestão…</div>;
  const sessao = auth.getSessao();
  const nomeUsuario = sessao?.nome === 'Conta demo' ? (db.getPrestador().nome || 'usuário') : (sessao?.nome || db.getPrestador().nome || 'usuário');

  return (
    <div className="content">
      <section className="dashboard-hero">
        <div><span className="eyebrow">GESTÃO OPERACIONAL</span><h1>Olá, {nomeUsuario}.</h1><p>Produção e caixa são apurados por suas próprias datas.</p></div>
        <div className="hero-orb">{resumo.concluidasNoPeriodo}<small>serviços no período</small></div>
      </section>

      <section className="period-filter card">
        <div className="filter-fields"><div className="field"><label>Data inicial</label><input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></div><div className="field"><label>Data final</label><input type="date" value={fim} onChange={(e) => setFim(e.target.value)} /></div></div>
        <div className="filter-shortcuts"><button className="btn" onClick={usarHoje}>Hoje</button><button className="btn" onClick={usarSemana}>Esta semana</button><button className="btn" onClick={usarMes}>Este mês</button><button className="btn" onClick={usarMesPassado}>Mês passado</button></div>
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

      {resumo.pendenciasLegadas > 0 && <section className="legacy-warning"><h2>Recebimentos antigos para conferir</h2><p>Esses valores já reduzem o saldo da OS, mas não entram em nenhum período de caixa enquanto estiverem sem data. Informe somente a data e a forma reais do recebimento.</p><div className="legacy-list">{resumo.recebimentosLegadosPendentes.map((ordem) => <div key={ordem.id}><span><strong>{ordem.numero} · {ordem.cliente?.nome || 'Cliente'}</strong><small>{formatMoeda(ordem.valorRecebidoLegado)}</small></span><button className="btn" onClick={() => setModal({ legado: ordem })}>Conferir recebimento</button></div>)}</div></section>}

      <div className="management-tabs"><button className={aba === 'CAIXA' ? 'active' : ''} onClick={() => setAba('CAIXA')}>Entradas e saídas</button><button className={aba === 'PRODUCAO' ? 'active' : ''} onClick={() => setAba('PRODUCAO')}>Serviços concluídos</button></div>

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

      <GraficoDespesas despesas={resumo.despesas} />

      {modal?.legado ? <RegularizarLegadoModal ordem={modal.legado} onClose={() => setModal(null)} /> : modal && <DespesaModal despesa={modal.despesa} ordens={db.listOrdens()} onClose={() => setModal(null)} />}
    </div>
  );
}

function Stat({ label, valor, destaque = '' }) {
  return <div className={`stat-card ${destaque}`}><p className="stat-label">{label}</p><p className="stat-value">{valor}</p></div>;
}

function GraficoDespesas({ despesas }) {
  const cores = ['#0f6e56', '#d97706', '#2563eb', '#7c3aed', '#dc2626', '#0891b2', '#65a30d', '#c2410c', '#64748b'];
  const porCategoria = Object.values(despesas.reduce((grupos, despesa) => {
    const categoria = despesa.categoria || 'Outras despesas';
    grupos[categoria] = grupos[categoria] || { categoria, valor: 0 };
    grupos[categoria].valor += Number(despesa.valor || 0);
    return grupos;
  }, {})).sort((a, b) => b.valor - a.valor);
  const total = porCategoria.reduce((soma, item) => soma + item.valor, 0);

  let acumulado = 0;
  const fatias = porCategoria.map((item, indice) => {
    const inicio = acumulado;
    acumulado += total ? (item.valor / total) * 100 : 0;
    return { ...item, cor: cores[indice % cores.length], inicio, fim: acumulado };
  });
  const gradiente = fatias.map((item) => `${item.cor} ${item.inicio}% ${item.fim}%`).join(', ');

  return <section><p className="section-title">Maiores despesas por categoria</p><p className="section-caption">Distribuição das despesas pagas no período selecionado.</p>
    <div className="card expense-chart-card">{total > 0 ? <><div className="expense-pie" style={{ background: `conic-gradient(${gradiente})` }} role="img" aria-label={`Gráfico de despesas por categoria, total ${formatMoeda(total)}`}><span>{formatMoeda(total)}<small>Total pago</small></span></div><div className="expense-legend">{fatias.map((item) => <div key={item.categoria}><span className="expense-dot" style={{ background: item.cor }} /><p><strong>{item.categoria}</strong><small>{formatMoeda(item.valor)} · {Math.round((item.valor / total) * 100)}%</small></p></div>)}</div></> : <p className="empty-state">Nenhuma despesa paga no período selecionado.</p>}</div>
  </section>;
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
