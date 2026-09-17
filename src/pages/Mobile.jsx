import { useEffect, useMemo, useState } from 'react';
import { calcularTotalItens, calcularTotalOrdem, db, UNIDADES_PECA } from '../lib/remote-store.js';
import {
  agoraInputSaoPaulo, formatData, formatDataHora, formatMoeda, inputSaoPauloParaISO,
  isoParaInputSaoPaulo, statusOSBadgeClass, statusOSLabel, statusPagamentoLabel, unidadeLabel,
} from '../lib/format.js';
import { gerarDocumentoGarantia } from '../lib/document.js';
import { abrirWhatsApp, baixarArquivo, montarMensagem, telefoneParaWhatsApp } from '../lib/whatsapp.js';
import Modal from '../components/Modal.jsx';
import ClienteFields, { clienteVazio, enderecoCliente } from '../components/ClienteFields.jsx';
import VendasOperacionais from '../components/VendasOperacionais.jsx';

const FORMAS_PAGAMENTO = ['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Transferência', 'Outro'];

function calcularTotalFormulario(valorServico, itens) {
  try { return calcularTotalOrdem(valorServico || 0, itens); }
  catch { return 0; }
}

export default function Mobile() {
  const [ordens, setOrdens] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [pecas, setPecas] = useState([]);
  const [estoque, setEstoque] = useState([]);
  const [equipamentos, setEquipamentos] = useState([]);
  const [pendenciasReserva, setPendenciasReserva] = useState([]);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('ATIVOS');
  const [modal, setModal] = useState(null);
  const [novaVendaChave, setNovaVendaChave] = useState(0);
  const [sucesso, setSucesso] = useState('');

  function recarregar() {
    setOrdens(db.listOrdens()); setClientes(db.listClientes()); setPecas(db.listPecas());
    db.consultarEstoque().then((resultado) => { setEstoque(resultado.produtos || []); setEquipamentos(resultado.equipamentos || []); }).catch(() => { setEstoque([]); setEquipamentos([]); });
    db.listarPendenciasReserva().then(setPendenciasReserva).catch(() => setPendenciasReserva([]));
  }

  useEffect(() => {
    let ativo=true;db.inicializar().then(()=>{if(ativo)recarregar();}).catch((erro)=>window.alert(erro.message));
    const remover=db.subscribe(recarregar);
    return ()=>{ativo=false;remover();};
  }, []);

  const ordensFiltradas = ordens.filter((o) => {
    const termo = `${o.numero} ${o.cliente?.nome} ${o.descricao}`.toLowerCase();
    const correspondeBusca = termo.includes(busca.trim().toLowerCase());
    let correspondeFiltro;
    if (filtro === 'ATIVOS') correspondeFiltro = !o.dataConclusao && o.status !== 'CANCELADA';
    else if (filtro === 'EM_ANDAMENTO') correspondeFiltro = ['EM_ANDAMENTO', 'AGUARDANDO_PECA'].includes(o.status);
    else if (filtro === 'AGUARDANDO_PAGAMENTO') correspondeFiltro = Boolean(o.dataConclusao && o.saldoPendente > 0);
    else correspondeFiltro = o.status === filtro;
    return correspondeBusca && correspondeFiltro;
  });

  async function atualizarStatus(id, status) {
    try { await db.atualizarStatusOrdem(id, status); } catch (erro) { window.alert(erro.message); }
  }
  async function aplicarPecas(ordem) {
    if (!window.confirm(`Aplicar as peças reservadas em ${ordem.numero}? Isso baixa o estoque e não altera o valor cobrado.`)) return;
    try { await db.aplicarPecas(ordem.id); recarregar(); } catch (erro) { window.alert(erro.message); }
  }

  async function excluirAtendimento(ordem) {
    if (!window.confirm(`Excluir definitivamente ${ordem.numero}? Os itens da OS serão removidos, mas o cliente e o catálogo serão preservados.`)) return;
    try { await db.excluirOrdem(ordem.id); } catch (erro) { window.alert(erro.message); }
  }

  async function cancelarAtendimento(ordem) {
    const financeiro = ordem.valorRecebido > 0
      ? ` Os ${formatMoeda(ordem.valorRecebido)} já recebidos continuarão no caixa e não haverá estorno automático.`
      : ' Nenhum lançamento financeiro será criado, apagado ou estornado.';
    if (!window.confirm(`Cancelar ${ordem.numero}? O histórico será preservado.${financeiro}`)) return;
    try { await db.cancelarOrdem(ordem.id); } catch (erro) { window.alert(erro.message); }
  }

  return (
    <div className="content">
      <div className="page-heading"><div><span className="eyebrow">OPERAÇÃO</span><h1>Atendimentos</h1></div><span className="count-chip">{ordensFiltradas.length}</span></div>
      <div className="search-field"><span>⌕</span><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente, OS ou serviço" /></div>
      <div className="status-filters">
        {[
          ['ATIVOS', 'Em aberto'], ['NOVO', 'Novos'], ['AGENDADO', 'Agendados'], ['EM_ANDAMENTO', 'Em andamento'],
          ['CONCLUIDA', 'Concluídos'], ['AGUARDANDO_PAGAMENTO', 'Aguardando pagamento'], ['CANCELADA', 'Cancelados'],
        ].map(([valor, rotulo]) => <button key={valor} className={filtro === valor ? 'active' : ''} onClick={() => setFiltro(valor)}>{rotulo}</button>)}
      </div>
      {sucesso && <p className="form-success" role="status">{sucesso}</p>}
      {pendenciasReserva.length > 0 && <section className="card reservation-pending-list"><h2>Reservas pendentes de OS abertas</h2><p>Estas peças foram registradas antes do controle ou ficaram com reserva incompleta. Reservar peças não regulariza saldo inicial e não baixa estoque.</p>{pendenciasReserva.map((pendencia) => <article key={pendencia.id}><div><strong>{pendencia.numero}</strong><span>{pendencia.descricao}</span><ul>{pendencia.itens.map((item) => <li key={item.id}>{item.nome}: solicitado {item.quantidadeSolicitada} · reservado {item.quantidadeReservada}</li>)}</ul></div><button className="btn btn-secondary" onClick={() => setModal({ revisarReserva: pendencia })}>Revisar e reservar</button></article>)}</section>}

      {ordensFiltradas.map((o) => (
        <article className="card order-card" key={o.id}>
          <div className="order-card-head">
            <div>
              <span className="order-number">{o.numero}</span>
              <p className="order-customer">{o.cliente?.nome || 'Cliente não encontrado'}</p>
              <p className="order-meta">Prestação de serviço</p>
              <p className="order-description">{o.descricao}</p>
              <p className="order-meta">Aberta em {formatData(o.dataAbertura)} · {formatMoeda(o.valor)}</p>
              {o.dataAgendada && <p className="scheduled-date">Visita: {formatDataHora(o.dataAgendada)}</p>}
              {o.dataConclusao && <p className="scheduled-date">Concluída: {formatDataHora(o.dataConclusao)}</p>}
            </div>
            <span className={`badge ${statusOSBadgeClass(o.status)}`}>{statusOSLabel(o.status)}</span>
          </div>

          {o.dataConclusao && (
            <div className="payment-summary">
              <span>Recebido <strong>{formatMoeda(o.valorRecebido)}</strong></span>
              <span>Saldo atual <strong>{formatMoeda(o.saldoPendente)}</strong></span>
              <span className={`badge ${o.statusPagamento === 'PAGO' ? 'badge-success' : 'badge-warning'}`}>{statusPagamentoLabel(o.statusPagamento)}</span>
            </div>
          )}

          {o.itens?.some((item) => item.estoque) && <section className="order-stock-items" aria-label={`Estoque de ${o.numero}`}>
            <h3>Estoque das peças</h3><p className="form-help">Ao concluir a OS, somente as reservas restantes são aplicadas. Peças já aplicadas não sofrem nova baixa.</p>
            {o.itens.filter((item) => item.estoque).map((item) => {
              const controle = item.estoque;
              return <div className="order-stock-item" key={item.id}>
                <div><strong>{item.nome}</strong><span>Solicitada: {controle.quantidadeSolicitada} · Reservada: {controle.quantidadeReservada} · Aplicada: {controle.quantidadeAplicada}</span><span>Devolvida: {controle.quantidadeDevolvida} · Pendente de aplicação: {controle.quantidadePendenteAplicacao} · Disponível para devolução: {controle.quantidadeDevolvivel}</span><span>{controle.custoHistorico !== null ? `Custo histórico: ${formatMoeda(controle.custoHistorico)}` : controle.custoEstimado !== null ? `Custo estimado: ${formatMoeda(controle.custoEstimado)}` : 'Custo pendente'}</span>{controle.quantidadeDevolvida > 0 && <span>Devoluções retornaram {controle.quantidadeDevolvida} ao saldo; o consumo histórico foi preservado.</span>}{controle.situacao === 'SEM_RESERVA' && <span className="status-warning">Sem reserva: revise esta OS antes de aplicar peças.</span>}</div>
                {controle.quantidadeDevolvivel > 0 && o.status !== 'CANCELADA' && <button className="btn btn-secondary" onClick={() => setModal({ devolver: { ordem: o, item } })}>Devolver ao estoque</button>}
              </div>;
            })}
          </section>}

          <div className="appointment-actions">
            <button className="action-link" disabled={!telefoneParaWhatsApp(o.cliente?.telefone)} onClick={() => abrirContato(o)}>WhatsApp</button>
            <button className="action-link" disabled={!o.cliente?.telefone} onClick={() => ligar(o.cliente?.telefone)}>Ligar</button>
            <button className="action-link" disabled={!o.endereco && !o.cliente?.endereco} onClick={() => abrirRota(o.endereco || o.cliente?.endereco)}>Rota</button>
          </div>

          {!o.dataConclusao && o.status !== 'CANCELADA' && (
            <>
              <button className="btn btn-block" onClick={() => setModal({ editar: o })}>Editar dados e valores</button>
              {o.itens?.some((item) => item.pecaId) && <button className="btn btn-block" onClick={() => aplicarPecas(o)}>Aplicar peças reservadas</button>}
              {['NOVO', 'AGENDADO'].includes(o.status) && <button className="btn btn-primary btn-block" onClick={() => atualizarStatus(o.id, 'EM_ANDAMENTO')}>Iniciar atendimento</button>}
              {o.status === 'EM_ANDAMENTO' && <div className="card-split-actions"><button className="btn" onClick={() => atualizarStatus(o.id, 'AGUARDANDO_PECA')}>Aguardar peça</button><button className="btn btn-primary" onClick={() => setModal({ concluir: o })}>Concluir</button></div>}
              {o.status === 'AGUARDANDO_PECA' && <button className="btn btn-primary btn-block" onClick={() => atualizarStatus(o.id, 'EM_ANDAMENTO')}>Retomar atendimento</button>}
              <div className="order-danger-actions"><button onClick={() => excluirAtendimento(o)}>Excluir</button><button onClick={() => cancelarAtendimento(o)}>Cancelar OS</button></div>
            </>
          )}

          {o.dataConclusao && (
            <>
              <div className="card-split-actions">
                <button className="btn" onClick={() => setModal({ posConclusao: o })}>Documento e WhatsApp</button>
                <button className="btn btn-primary" disabled={o.saldoPendente <= 0} onClick={() => setModal({ receber: o })}>{o.saldoPendente > 0 ? 'Registrar pagamento' : 'Pagamento quitado'}</button>
              </div>
              {o.recebimentos.length > 0 && <p className="order-meta">Último recebimento: {formatDataHora(o.recebimentos[0].dataHora)}</p>}
              {o.status !== 'CANCELADA' && <div className="order-danger-actions"><button onClick={() => cancelarAtendimento(o)}>Cancelar preservando financeiro</button></div>}
            </>
          )}
        </article>
      ))}
      {ordensFiltradas.length === 0 && <p className="empty-state">Nenhuma ordem encontrada neste filtro.</p>}

      <VendasOperacionais clientes={clientes} pecas={pecas} estoque={estoque} equipamentos={equipamentos} onAtualizar={recarregar} abrirNovaChave={novaVendaChave} />

      <button className="btn btn-primary btn-block fab" onClick={() => setModal({ escolherAtendimento: true })}>+ Registrar atendimento</button>

      {modal?.escolherAtendimento && <EscolherAtendimentoModal onClose={() => setModal(null)} onEscolher={(tipo) => { if (tipo === 'VENDA') { setModal(null); setNovaVendaChave((chave) => chave + 1); } else setModal('nova-os'); }} />}
      {modal === 'nova-os' && <OrdemModal clientes={clientes} pecas={pecas} estoque={estoque} onClose={() => setModal(null)} onSalvo={() => setModal(null)} />}
      {modal?.editar && <OrdemModal ordem={modal.editar} clientes={clientes} pecas={pecas} estoque={estoque} onClose={() => setModal(null)} onSalvo={() => setModal(null)} />}
      {modal?.concluir && <ConcluirOSModal ordem={db.getOrdem(modal.concluir.id)} onClose={() => setModal(null)} />}
      {modal?.receber && <RecebimentoComTaxaModal2 ordem={db.getOrdem(modal.receber.id)} onClose={() => setModal(null)} />}
      {modal?.posConclusao && <PosConclusaoModal ordem={db.getOrdem(modal.posConclusao.id)} onClose={() => setModal(null)} />}
      {modal?.devolver && <DevolucaoPecaModal ordem={modal.devolver.ordem} item={modal.devolver.item} onClose={() => setModal(null)} onConcluida={() => { setModal(null); setSucesso('Peça devolvida ao estoque.'); recarregar(); }} />}
      {modal?.revisarReserva && <RevisarReservaModal pendencia={modal.revisarReserva} onClose={() => setModal(null)} onConcluida={() => { setModal(null); setSucesso('Reservas revisadas para a OS.'); recarregar(); }} />}
    </div>
  );
}

function EscolherAtendimentoModal({ onClose, onEscolher }) {
  return <Modal title="Novo atendimento" onClose={onClose}>
    <p className="modal-copy">Escolha o fluxo antes de começar. A prestação de serviço continua usando a OS; a venda reserva estoque próprio.</p>
    <div className="attendance-type-actions">
      <button className="btn btn-secondary btn-block" type="button" onClick={() => onEscolher('SERVICO')}><strong>Prestação de serviço</strong><span>Criar uma ordem de serviço para atendimento ao cliente.</span></button>
      <button className="btn btn-primary btn-block" type="button" onClick={() => onEscolher('VENDA')}><strong>Venda</strong><span>Vender peças ou uma unidade própria de revenda.</span></button>
    </div>
  </Modal>;
}

function RevisarReservaModal({ pendencia, onClose, onConcluida }) {
  const [confirmado, setConfirmado] = useState(false); const [salvando, setSalvando] = useState(false); const [erro, setErro] = useState('');
  async function confirmar() { try { setSalvando(true); setErro(''); await db.revisarReservasOrdem(pendencia.id); onConcluida(); } catch (err) { setErro(err.message); } finally { setSalvando(false); } }
  return <Modal title={`Revisar reservas — ${pendencia.numero}`} onClose={onClose}>
    <p className="modal-copy">Confirme a reserva das peças abaixo. O servidor valida o saldo disponível; falta de estoque não cria entradas fictícias.</p>
    <ul className="reservation-review-items">{pendencia.itens.map((item) => <li key={item.id}><strong>{item.nome}</strong><span>Solicitado: {item.quantidadeSolicitada} · Já reservado: {item.quantidadeReservada}</span></li>)}</ul>
    <label className="check-row"><input type="checkbox" checked={confirmado} onChange={(event) => setConfirmado(event.target.checked)} /> Confirmo que quero reservar as quantidades pendentes desta OS.</label>
    {erro && <p className="form-error" role="alert">{erro}</p>}
    <button className="btn btn-primary btn-block" disabled={!confirmado || salvando} onClick={confirmar}>{salvando ? 'Reservando…' : 'Confirmar reservas'}</button>
  </Modal>;
}

function DevolucaoPecaModal({ ordem, item, onClose, onConcluida }) {
  const limite = item.estoque?.quantidadeDevolvivel || 0;
  const [quantidade, setQuantidade] = useState(String(limite));
  const [motivo, setMotivo] = useState('');
  const [apta, setApta] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  async function confirmar() {
    try {
      setSalvando(true); setErro('');
      await db.devolverPeca({ reservaId: item.estoque.reservaId, quantidade, motivo, aptaParaReutilizacao: apta, chaveIdempotencia: crypto.randomUUID() });
      onConcluida();
    } catch (err) { setErro(err.message); } finally { setSalvando(false); }
  }
  return <Modal title={`Devolver peça — ${ordem.numero}`} onClose={onClose}>
    <p className="modal-copy"><strong>{item.nome}</strong></p>
    <p className="modal-copy">Aplicada: {item.estoque.quantidadeAplicada} · Já devolvida: {item.estoque.quantidadeDevolvida} · Limite disponível: {limite}.</p>
    <div className="field"><label>Quantidade a devolver</label><input autoFocus type="number" min="0.001" max={limite} step="0.001" value={quantidade} onChange={(event) => setQuantidade(event.target.value)} /></div>
    <div className="field"><label>Motivo</label><textarea rows="3" value={motivo} onChange={(event) => setMotivo(event.target.value)} placeholder="Ex.: peça não foi utilizada" /></div>
    <label className="check-row"><input type="checkbox" checked={apta} onChange={(event) => setApta(event.target.checked)} /> Confirmo que esta peça está apta para reutilização.</label>
    <p className="form-help">Peças danificadas não retornam ao estoque por esta ação. A devolução não altera o valor cobrado, recebimentos ou a situação da OS.</p>
    {erro && <p className="form-error" role="alert">{erro}</p>}
    <button className="btn btn-primary btn-block" disabled={salvando || !apta || !motivo.trim() || Number(quantidade) <= 0 || Number(quantidade) > limite} onClick={confirmar}>{salvando ? 'Devolvendo…' : 'Confirmar devolução'}</button>
  </Modal>;
}

function abrirContato(ordem) {
  const mensagem = montarMensagem('Olá {cliente}! Sobre a {os}: {servico}.', ordem.cliente, ordem);
  abrirWhatsApp({ mensagem, telefone: ordem.cliente?.telefone });
}

function ligar(telefone) { if (telefone) window.location.href = `tel:${telefone.replace(/\D/g, '')}`; }
function abrirRota(endereco) { if (endereco) window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(endereco)}`, '_blank'); }

function OrdemModal({ ordem = null, clientes, pecas, estoque, onClose, onSalvo }) {
  const editando = Boolean(ordem);
  const [clienteId, setClienteId] = useState(ordem?.clienteId || clientes[0]?.id || '');
  const [novoCliente, setNovoCliente] = useState(!editando && clientes.length === 0);
  const [novoClienteDados, setNovoClienteDados] = useState(clienteVazio);
  const [descricao, setDescricao] = useState(ordem?.descricao || '');
  const [valorServico, setValorServico] = useState(String(ordem?.valorServico ?? ''));
  const [itens, setItens] = useState(ordem?.itens || []);
  const [catalogo, setCatalogo] = useState(pecas);
  const [dataAgendada, setDataAgendada] = useState(isoParaInputSaoPaulo(ordem?.dataAgendada));
  const [mostrarDetalhes, setMostrarDetalhes] = useState(Boolean(ordem && [ordem.equipamento, ordem.marca, ordem.modelo, ordem.numeroSerie, ordem.capacidade, ordem.defeitoRelatado, ordem.diagnostico, ordem.servicoExecutado, ordem.observacao, ordem.observacoesMateriais].some(Boolean)));
  const [tecnico, setTecnico] = useState({
    equipamento: ordem?.equipamento || '', marca: ordem?.marca || '', modelo: ordem?.modelo || '', numeroSerie: ordem?.numeroSerie || '', capacidade: ordem?.capacidade || '',
    defeitoRelatado: ordem?.defeitoRelatado || '', diagnostico: ordem?.diagnostico || '', servicoExecutado: ordem?.servicoExecutado || '', observacao: ordem?.observacao || '', observacoesMateriais: ordem?.observacoesMateriais || '',
  });
  const [erro, setErro] = useState('');

  async function salvar() {
    try {
      let idCliente = clienteId;
      if (novoCliente) {
        idCliente = (await db.criarCliente(novoClienteDados)).id;
        setClienteId(idCliente); setNovoCliente(false);
      }
      const dados = { clienteId: idCliente, descricao, valorServico, itens, dataAgendada: inputSaoPauloParaISO(dataAgendada), ...tecnico };
      if (editando) await db.atualizarOrdem(ordem.id, dados); else await db.criarOrdem(dados);
      onSalvo();
    } catch (err) { setErro(err.message); }
  }

  const totalItens = calcularTotalItens(itens);
  const totalAtual = calcularTotalFormulario(valorServico, itens);
  return (
    <Modal title={editando ? `Editar ${ordem.numero}` : 'Registrar atendimento'} onClose={onClose} wide>
      {!novoCliente && <div className="field"><label>Cliente</label><select value={clienteId} onChange={(e) => setClienteId(e.target.value)}>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
        {!editando && clientes.length > 0 && <button className="text-button" type="button" onClick={() => setNovoCliente((v) => !v)}>{novoCliente ? 'Usar cliente já cadastrado' : '+ Cadastrar novo cliente'}</button>}
      </div>}
      {novoCliente && !editando && clientes.length > 0 && <button className="text-button" type="button" onClick={() => setNovoCliente(false)}>Usar cliente já cadastrado</button>}
      {novoCliente && <ClienteFields dados={novoClienteDados} onChange={setNovoClienteDados} />}
      {!novoCliente && <div className="field"><label>Endereço do cliente</label><p className="form-help">{enderecoCliente(clientes.find((c) => c.id === clienteId)) || 'Cliente sem endereço estruturado. Edite o cadastro do cliente antes de salvar um novo atendimento.'}</p><button type="button" className="text-button" onClick={() => { window.location.assign('/clientes'); }}>Editar cadastro do cliente</button></div>}
      <div className="field"><label>Serviço solicitado</label><input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Ar-condicionado não gela" /></div>
      <div className="form-grid"><div className="field"><label>Agendamento opcional</label><input type="datetime-local" value={dataAgendada} onChange={(e) => setDataAgendada(e.target.value)} /></div><div className="field"><label>Mão de obra (R$)</label><input type="number" min="0" step="0.01" value={valorServico} onChange={(e) => setValorServico(e.target.value)} placeholder="Pode ficar pendente" /></div></div>

      <ItensPecas pecas={catalogo} estoque={estoque} itens={itens} onChange={setItens} onCatalogo={() => setCatalogo(db.listPecas())} />
      <div className="order-value-summary"><span>Mão de obra</span><strong>{formatMoeda(Number(valorServico || 0))}</strong><span>Peças e materiais</span><strong>{formatMoeda(totalItens)}</strong><span>Total atual</span><strong>{formatMoeda(totalAtual)}</strong></div>

      {!mostrarDetalhes && <button className="btn spaced-bottom" onClick={() => setMostrarDetalhes(true)}>+ Detalhes técnicos (opcional)</button>}
      {mostrarDetalhes && <DetalhesTecnicos dados={tecnico} onChange={setTecnico} />}
      {erro && <p className="form-error">{erro}</p>}
      <button className="btn btn-primary btn-block" onClick={salvar}>{editando ? 'Salvar alterações' : 'Salvar atendimento'}</button>
    </Modal>
  );
}

function DetalhesTecnicos({ dados, onChange }) {
  const campo = (nome, valor) => onChange({ ...dados, [nome]: valor });
  return <section className="technical-fields"><div className="form-grid"><div className="field"><label>Tipo de equipamento</label><input value={dados.equipamento} onChange={(e) => campo('equipamento', e.target.value)} placeholder="Geladeira, split..." /></div><div className="field"><label>Marca</label><input value={dados.marca} onChange={(e) => campo('marca', e.target.value)} /></div><div className="field"><label>Modelo</label><input value={dados.modelo} onChange={(e) => campo('modelo', e.target.value)} /></div><div className="field"><label>Número de série</label><input value={dados.numeroSerie} onChange={(e) => campo('numeroSerie', e.target.value)} /></div><div className="field"><label>Capacidade / BTU</label><input value={dados.capacidade} onChange={(e) => campo('capacidade', e.target.value)} /></div></div>
    <div className="field"><label>Defeito relatado pelo cliente</label><textarea rows="2" value={dados.defeitoRelatado} onChange={(e) => campo('defeitoRelatado', e.target.value)} /></div>
    <div className="field"><label>Diagnóstico do técnico</label><textarea rows="2" value={dados.diagnostico} onChange={(e) => campo('diagnostico', e.target.value)} /></div>
    <div className="field"><label>Serviço executado</label><textarea rows="2" value={dados.servicoExecutado} onChange={(e) => campo('servicoExecutado', e.target.value)} /></div>
    <div className="field"><label>Observações e materiais utilizados</label><textarea rows="2" value={dados.observacoesMateriais} onChange={(e) => campo('observacoesMateriais', e.target.value)} /></div>
    <div className="field"><label>Outras observações</label><textarea rows="2" value={dados.observacao} onChange={(e) => campo('observacao', e.target.value)} /></div>
  </section>;
}

function ItensPecas({ pecas, estoque = [], itens, onChange, onCatalogo }) {
  const [pecaId, setPecaId] = useState('');
  const [quantidade, setQuantidade] = useState('1');
  const [valorUnitario, setValorUnitario] = useState('');
  const [atualizarPadrao, setAtualizarPadrao] = useState(false);
  const [cadastrando, setCadastrando] = useState(false);
  const [novaPeca, setNovaPeca] = useState({ nome: '', codigo: '', unidade: 'UNIDADE', custo: '', precoVenda: '' });
  const [erro, setErro] = useState('');
  const pecasParaNovaInclusao = pecas.filter((item) => item.tipoProduto === 'PECA' && item.situacao !== 'INATIVA');
  const peca = pecasParaNovaInclusao.find((item) => item.id === pecaId);

  function selecionar(id) { const selecionada = pecas.find((item) => item.id === id); setPecaId(id); setValorUnitario(selecionada ? String(selecionada.precoVenda) : ''); setAtualizarPadrao(false); }
  async function adicionar() {
    setErro('');
    if (!peca || Number(quantidade) <= 0 || Number(valorUnitario) < 0) { setErro('Selecione uma peça e informe quantidade e preço válidos.'); return; }
    const item = { id: `item-${Date.now()}-${Math.random()}`, pecaId: peca.id, nome: peca.nome, codigo: peca.codigo, unidade: peca.unidade, quantidade: Number(quantidade), custoUnitario: Number(peca.custo || 0), valorUnitario: Number(valorUnitario || 0) };
    try { if (atualizarPadrao && Number(valorUnitario) !== Number(peca.precoVenda)) await db.atualizarPeca(peca.id, { precoVenda: valorUnitario });onChange([...itens, item]);onCatalogo();selecionar('');setQuantidade('1'); }
    catch(err){setErro(err.message);}
  }
  async function cadastrarPeca() {
    try {
      const criada = await db.criarPeca(novaPeca); onCatalogo(); setNovaPeca({ nome: '', codigo: '', unidade: 'UNIDADE', custo: '', precoVenda: '' }); setCadastrando(false); setErro('');
      setPecaId(criada.id); setValorUnitario(String(criada.precoVenda));
    } catch (err) { setErro(err.message); }
  }
  function alterarItem(id, campo, valor) { onChange(itens.map((item) => item.id === id ? { ...item, [campo]: valor } : item)); }

  return <section className="parts-editor"><div className="parts-heading"><p className="parts-title">Peças e materiais <span>opcional</span></p><button type="button" className="action-link" onClick={() => setCadastrando((v) => !v)}>+ Cadastrar peça</button></div>
    {cadastrando && <div className="inline-create"><div className="form-grid"><div className="field"><label>Nome</label><input value={novaPeca.nome} onChange={(e) => setNovaPeca({ ...novaPeca, nome: e.target.value })} /></div><div className="field"><label>Código / referência</label><input value={novaPeca.codigo} onChange={(e) => setNovaPeca({ ...novaPeca, codigo: e.target.value })} /></div><div className="field"><label>Unidade</label><select value={novaPeca.unidade} onChange={(e) => setNovaPeca({ ...novaPeca, unidade: e.target.value })}><UnidadesOptions /></select></div><div className="field"><label>Custo (R$)</label><input type="number" min="0" step="0.01" value={novaPeca.custo} onChange={(e) => setNovaPeca({ ...novaPeca, custo: e.target.value })} /></div><div className="field"><label>Venda padrão (R$)</label><input type="number" min="0" step="0.01" value={novaPeca.precoVenda} onChange={(e) => setNovaPeca({ ...novaPeca, precoVenda: e.target.value })} /></div></div><button className="btn btn-block" type="button" onClick={cadastrarPeca}>Salvar no catálogo</button><p className="parts-empty">A peça permanece no catálogo mesmo se esta OS for cancelada.</p></div>}
    <div className="field"><label>Peça cadastrada</label><select value={pecaId} onChange={(e) => selecionar(e.target.value)}><option value="">Selecionar peça</option>{pecasParaNovaInclusao.map((item) => { const saldo=estoque.find((x) => x.produtoId === item.id); return <option key={item.id} value={item.id}>{item.nome}{saldo ? ` · disponível ${saldo.disponivel}` : ' · sem saldo registrado'}</option>; })}</select></div>
    {peca && <><div className="parts-grid"><div className="field"><label>Quantidade ({unidadeLabel(peca.unidade)})</label><input type="number" min="0.001" step="0.001" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} /></div><div className="field"><label>Preço praticado (R$)</label><input type="number" min="0" step="0.01" value={valorUnitario} onChange={(e) => setValorUnitario(e.target.value)} /></div></div>{Number(valorUnitario || 0) !== Number(peca.precoVenda) && <label className="update-default"><input type="checkbox" checked={atualizarPadrao} onChange={(e) => setAtualizarPadrao(e.target.checked)} /> Atualizar também o preço padrão do catálogo</label>}<button className="btn btn-block" type="button" onClick={adicionar}>+ Adicionar à OS</button></>}
    {itens.length > 0 && <div className="parts-list">{itens.map((item) => <div key={item.id} className="part-edit-row"><div><strong>{item.nome}</strong><small>{unidadeLabel(item.unidade)} · custo registrado {formatMoeda(item.custoUnitario)}</small></div><label>Qtd.<input type="number" min="0.001" step="0.001" value={item.quantidade} onChange={(e) => alterarItem(item.id, 'quantidade', e.target.value)} /></label><label>Preço<input type="number" min="0" step="0.01" value={item.valorUnitario} onChange={(e) => alterarItem(item.id, 'valorUnitario', e.target.value)} /></label><button type="button" onClick={() => onChange(itens.filter((atual) => atual.id !== item.id))} aria-label={`Remover ${item.nome}`}>×</button></div>)}</div>}
    {erro && <p className="form-error">{erro}</p>}
  </section>;
}

function UnidadesOptions() { return UNIDADES_PECA.map((unidade) => <option key={unidade} value={unidade}>{unidade === 'UNIDADE' ? 'Unidade' : unidade === 'METRO' ? 'Metro' : 'Quilograma'}</option>); }

function ClienteModal({ cliente, onClose, onSalvo }) {
  const [dados, setDados] = useState({ ...clienteVazio, ...cliente });
  const [erro, setErro] = useState('');
  async function salvar() { if(!dados.cidade.trim()||!dados.uf.trim()){setErro('Complete cidade e UF para salvar o cadastro.');return;} try { if (cliente) await db.atualizarCliente(cliente.id, dados); else await db.criarCliente(dados); onSalvo(); } catch (err) { setErro(err.message); } }
  return <Modal title={cliente ? 'Editar cliente' : 'Novo cliente'} onClose={onClose}><ClienteFields dados={dados} onChange={setDados} autoFocus />{erro && <p className="form-error">{erro}</p>}<button className="btn btn-primary btn-block" onClick={salvar}>Salvar cliente</button></Modal>;
}

function PecasModal({ pecas, onClose }) {
  const vazia = { nome: '', codigo: '', unidade: 'UNIDADE', custo: '', precoVenda: '' };
  const [dados, setDados] = useState(vazia); const [editando, setEditando] = useState(null); const [erro, setErro] = useState('');
  function selecionar(peca) { setEditando(peca.id); setDados({ nome: peca.nome, codigo: peca.codigo, unidade: peca.unidade, custo: String(peca.custo), precoVenda: String(peca.precoVenda) }); setErro(''); }
  async function salvar() { try { if (editando) await db.atualizarPeca(editando, dados); else await db.criarPeca(dados); setEditando(null); setDados(vazia); setErro(''); } catch (err) { setErro(err.message); } }
  async function excluir(peca) { if (!window.confirm(`Excluir “${peca.nome}” do catálogo? Itens já registrados em OS continuarão preservados.`)) return; try { await db.excluirPeca(peca.id); if (editando === peca.id) { setEditando(null); setDados(vazia); } } catch (err) { setErro(err.message); } }
  const catalogo = db.listPecas();
  return <Modal title="Peças e materiais" onClose={onClose} wide><p className="modal-copy">O catálogo é independente. Cada OS guarda uma cópia do nome, unidade, custo e preço praticados.</p><div className="form-grid"><div className="field"><label>Nome</label><input value={dados.nome} onChange={(e) => setDados({ ...dados, nome: e.target.value })} /></div><div className="field"><label>Código / referência</label><input value={dados.codigo} onChange={(e) => setDados({ ...dados, codigo: e.target.value })} /></div><div className="field"><label>Unidade</label><select value={dados.unidade} onChange={(e) => setDados({ ...dados, unidade: e.target.value })}><UnidadesOptions /></select></div><div className="field"><label>Custo unitário (R$)</label><input type="number" min="0" step="0.01" value={dados.custo} onChange={(e) => setDados({ ...dados, custo: e.target.value })} /></div><div className="field"><label>Venda padrão (R$)</label><input type="number" min="0" step="0.01" value={dados.precoVenda} onChange={(e) => setDados({ ...dados, precoVenda: e.target.value })} /></div></div>{erro && <p className="form-error">{erro}</p>}<button className="btn btn-primary btn-block" onClick={salvar}>{editando ? 'Salvar peça' : 'Cadastrar peça'}</button>{editando && <button className="text-button" onClick={() => { setEditando(null); setDados(vazia); }}>Cancelar edição</button>}
    <div className="catalog-list">{catalogo.map((peca) => <div className="catalog-row" key={peca.id}><div><strong>{peca.nome}</strong><small>{peca.codigo ? `${peca.codigo} · ` : ''}{unidadeLabel(peca.unidade)} · Custo {formatMoeda(peca.custo)} · Venda {formatMoeda(peca.precoVenda)}</small></div><button className="action-link" onClick={() => selecionar(peca)}>Editar</button><button onClick={() => excluir(peca)} aria-label={`Excluir ${peca.nome}`}>×</button></div>)}{catalogo.length === 0 && <p className="parts-empty">Nenhuma peça cadastrada.</p>}</div>
  </Modal>;
}

function ConcluirOSModal({ ordem, onClose }) {
  const [comGarantia, setComGarantia] = useState(true); const [prazo, setPrazo] = useState('90'); const [valorServico, setValorServico] = useState(String(ordem.valorServico ?? ''));
  const [servicoGratuito, setServicoGratuito] = useState(false); const [confirmarTotal, setConfirmarTotal] = useState(false); const [pagamento, setPagamento] = useState('PENDENTE');
  const [formaPagamento, setFormaPagamento] = useState('PIX'); const [valorRecebido, setValorRecebido] = useState(''); const [dataHora, setDataHora] = useState(agoraInputSaoPaulo()); const [meiosPagamento, setMeiosPagamento] = useState([]); const [meioPagamentoId, setMeioPagamentoId] = useState(''); const [taxaAplicada, setTaxaAplicada] = useState(''); const [motivoTaxa, setMotivoTaxa] = useState('');
  useEffect(() => { db.listarMeiosPagamento().then((lista) => { const ativos = lista.filter((x) => x.situacao === 'ATIVA'); setMeiosPagamento(ativos); setMeioPagamentoId(ativos[0]?.id || ''); }).catch((e) => setErro(e.message)); }, []);
  const [resultado, setResultado] = useState(null); const [statusEnvio, setStatusEnvio] = useState(null); const [erro, setErro] = useState(''); const [salvando, setSalvando] = useState(false);
  const totalPecas = calcularTotalItens(ordem.itens); const total = calcularTotalFormulario(valorServico, ordem.itens);
  const meioSelecionado = meiosPagamento.find((x) => x.id === meioPagamentoId); const valorBrutoPreview = pagamento === 'PARCIAL' ? Number(valorRecebido || 0) : total; const taxaPreview = meioSelecionado ? Math.round(valorBrutoPreview * Number(meioSelecionado.percentualTotal)) / 100 : 0; const taxaDivergente = taxaAplicada !== '' && Number(taxaAplicada) !== taxaPreview;
  async function salvar() {
    if (salvando) return; setSalvando(true); setErro('');
    try {
      const inicial = pagamento === 'PENDENTE' ? null : { valor: pagamento === 'PARCIAL' ? valorRecebido : undefined, receberTotal: pagamento === 'PAGO', formaPagamento: meioSelecionado?.nome || formaPagamento, dataHora: inputSaoPauloParaISO(dataHora), chaveIdempotencia: `conclusao:${ordem.id}`, meioPagamentoId: meioPagamentoId || undefined, parcelas: meioSelecionado?.parcelas, taxaAplicadaCentavos: taxaAplicada === '' ? undefined : Math.round(Number(taxaAplicada) * 100), taxaAjusteMotivo: taxaDivergente ? motivoTaxa : undefined };
      const r = await db.concluirOrdem(ordem.id, { prazoDiasGarantia: comGarantia ? Number(prazo) : null, valorServico, servicoGratuito, confirmarTotal, pagamentoInicial: inicial });
      setResultado(r); const prestador = db.getPrestador(); setStatusEnvio(abrirWhatsApp({ mensagem: montarMensagem(prestador.mensagemFeedback, r.cliente, r.ordem), telefone: r.cliente?.telefone }));
    } catch (err) { setErro(err.message); } finally { setSalvando(false); }
  }
  if (resultado) return <Modal title={`${resultado.ordem.numero} concluída`} onClose={onClose}><PosConclusao ordem={resultado.ordem} garantia={resultado.garantia} clienteInicial={resultado.cliente} statusInicial={statusEnvio} onClose={onClose} /></Modal>;
  return <Modal title={`Concluir ${ordem.numero}`} onClose={onClose}><p className="modal-copy">A conclusão bloqueia a edição de itens e valores. Pagamentos posteriores continuarão disponíveis.</p><label className="check-row"><input type="checkbox" checked={comGarantia} onChange={(e) => setComGarantia(e.target.checked)} /> Este serviço tem garantia</label>{comGarantia && <div className="field"><label>Prazo da garantia (dias)</label><input type="number" min="1" value={prazo} onChange={(e) => setPrazo(e.target.value)} /></div>}
    <div className="field"><label>Mão de obra (R$)</label><input type="number" min="0" step="0.01" value={valorServico} onChange={(e) => { setValorServico(e.target.value); setConfirmarTotal(false); }} /></div><div className="order-value-summary"><span>Peças e materiais</span><strong>{formatMoeda(totalPecas)}</strong><span>Total da OS</span><strong>{formatMoeda(total)}</strong></div>
    {total === 0 && <label className="check-row warning-check"><input type="checkbox" checked={servicoGratuito} onChange={(e) => setServicoGratuito(e.target.checked)} /> Confirmo que este serviço é gratuito</label>}
    <label className="check-row"><input type="checkbox" checked={confirmarTotal} onChange={(e) => setConfirmarTotal(e.target.checked)} /> Confirmo o total de {formatMoeda(total)}</label>
    <div className="field"><label>Recebimento na conclusão</label><select value={pagamento} onChange={(e) => setPagamento(e.target.value)}><option value="PENDENTE">Deixar pendente</option><option value="PARCIAL">Recebimento parcial</option><option value="PAGO">Receber o total</option></select></div>
    {pagamento !== 'PENDENTE' && <><div className="form-grid">{pagamento === 'PARCIAL' && <div className="field"><label>Valor bruto recebido (R$)</label><input type="number" min="0.01" max={total} step="0.01" value={valorRecebido} onChange={(e) => setValorRecebido(e.target.value)} /></div>}<div className="field"><label>Meio de pagamento</label><select value={meioPagamentoId} onChange={(e) => setMeioPagamentoId(e.target.value)}><option value="">Sem taxa configurada</option>{meiosPagamento.map((meio) => <option key={meio.id} value={meio.id}>{meio.nome} · {meio.parcelas}x · {meio.percentualTotal}%</option>)}</select></div><div className="field"><label>Data e hora</label><input type="datetime-local" value={dataHora} onChange={(e) => setDataHora(e.target.value)} /></div></div>{meioSelecionado && <div className="payment-fee-preview"><p>Taxa calculada: {formatMoeda(taxaPreview)} · Líquido: {formatMoeda(Math.max(0, valorBrutoPreview - (taxaAplicada === '' ? taxaPreview : Number(taxaAplicada))))}</p><label>Taxa aplicada (opcional)<input type="number" min="0" step="0.01" value={taxaAplicada} onChange={(e) => setTaxaAplicada(e.target.value)} /></label>{taxaDivergente && <label>Motivo do ajuste<textarea value={motivoTaxa} onChange={(e) => setMotivoTaxa(e.target.value)} /></label>}</div>}</>}
    {erro && <p className="form-error">{erro}</p>}<button className="btn btn-primary btn-block" disabled={salvando || (taxaDivergente && !motivoTaxa.trim())} onClick={salvar}>{salvando ? 'Salvando...' : 'Concluir e preparar WhatsApp'}</button>
  </Modal>;
}

function PosConclusaoModal({ ordem, onClose }) { return <Modal title={`${ordem.numero} concluída`} onClose={onClose}><PosConclusao ordem={ordem} garantia={ordem.garantia} clienteInicial={ordem.cliente} onClose={onClose} /></Modal>; }

function PosConclusao({ ordem, garantia, clienteInicial, statusInicial = null, onClose }) {
  const [cliente, setCliente] = useState(clienteInicial); const [telefone, setTelefone] = useState(clienteInicial?.telefone || ''); const [status, setStatus] = useState(statusInicial); const [documentoStatus, setDocumentoStatus] = useState(null); const [copiado, setCopiado] = useState(false);
  const prestador = db.getPrestador(); const mensagem = montarMensagem(prestador.mensagemFeedback, cliente, ordem);
  function abrir() { setStatus(abrirWhatsApp({ mensagem, telefone: cliente?.telefone })); }
  function documento() { try { const { file } = gerarDocumentoGarantia({ prestador, cliente, ordem, garantia }); baixarArquivo(file); setDocumentoStatus('ok'); } catch (err) { console.error(err); setDocumentoStatus('erro'); } }
  async function copiar() { try { await navigator.clipboard.writeText(mensagem); } catch { const area = document.createElement('textarea'); area.value = mensagem; document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove(); } setCopiado(true); }
  async function corrigirTelefone() { try { const atualizado = await db.atualizarCliente(cliente.id, { telefone }); setCliente(atualizado); setStatus(null); } catch { setStatus('erro-telefone'); } }
  return <div><p className="modal-copy">Conclusão salva em {formatDataHora(ordem.dataConclusao)}. O envio só acontece depois da sua confirmação no WhatsApp.</p>{garantia && <p className="notice-inline">Garantia registrada até {formatData(garantia.dataVencimento)}.</p>}
    <button className="btn btn-primary btn-block" onClick={abrir}>Abrir WhatsApp novamente</button><button className="btn btn-block spaced-button" onClick={documento}>Baixar documento do serviço{garantia ? ' e garantia' : ''}</button><button className="btn btn-block spaced-button" onClick={copiar}>{copiado ? 'Mensagem copiada ✓' : 'Copiar mensagem'}</button>
    {status === 'aberto' && <p className="success-copy">WhatsApp aberto com a mensagem pronta. Confira e confirme o envio.</p>}{status === 'bloqueado' && <p className="warning-copy">O navegador bloqueou a abertura. Libere pop-ups ou use “Abrir WhatsApp novamente”. A OS continua concluída.</p>}{status === 'sem-telefone' && <p className="warning-copy">Telefone ausente ou inválido. Corrija abaixo; a OS continua concluída.</p>}{documentoStatus === 'erro' && <p className="warning-copy">Não foi possível gerar o documento. A conclusão e o financeiro continuam salvos.</p>}{documentoStatus === 'ok' && <p className="success-copy">Documento baixado. O wa.me não permite anexá-lo automaticamente.</p>}
    {(status === 'sem-telefone' || status === 'erro-telefone') && <div className="inline-create"><div className="field"><label>Telefone / WhatsApp do cliente</label><input value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(61) 99999-0000" /></div><button className="btn btn-block" onClick={corrigirTelefone}>Salvar telefone</button></div>}
    <button className="text-button" onClick={onClose}>Fechar</button></div>;
}

function RecebimentoModal({ ordem, onClose }) {
  const [valor, setValor] = useState(String(ordem.saldoPendente)); const [dataHora, setDataHora] = useState(agoraInputSaoPaulo()); const [formaPagamento, setFormaPagamento] = useState('PIX'); const [observacao, setObservacao] = useState(''); const [erro, setErro] = useState(''); const [salvando, setSalvando] = useState(false);
  const chave = useMemo(() => `recebimento:${ordem.id}:${Date.now()}:${Math.random()}`, [ordem.id]);
  async function salvar() { if (salvando) return; setSalvando(true); try { await db.registrarRecebimento(ordem.id, { valor, dataHora: inputSaoPauloParaISO(dataHora), formaPagamento, observacao, chaveIdempotencia: chave }); onClose(); } catch (err) { setErro(err.message); setSalvando(false); } }
  return <Modal title={`Receber ${ordem.numero}`} onClose={onClose}><div className="order-value-summary"><span>Total da OS</span><strong>{formatMoeda(ordem.valor)}</strong><span>Já recebido</span><strong>{formatMoeda(ordem.valorRecebido)}</strong><span>Saldo atual</span><strong>{formatMoeda(ordem.saldoPendente)}</strong></div><div className="field"><label>Valor recebido (R$)</label><input type="number" min="0.01" max={ordem.saldoPendente} step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} /></div><div className="form-grid"><div className="field"><label>Data e hora</label><input type="datetime-local" value={dataHora} onChange={(e) => setDataHora(e.target.value)} /></div><div className="field"><label>Forma de pagamento</label><select value={formaPagamento} onChange={(e) => setFormaPagamento(e.target.value)}>{FORMAS_PAGAMENTO.map((forma) => <option key={forma}>{forma}</option>)}</select></div></div><div className="field"><label>Observação opcional</label><input value={observacao} onChange={(e) => setObservacao(e.target.value)} /></div>{erro && <p className="form-error">{erro}</p>}<button className="btn btn-primary btn-block" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando...' : 'Registrar recebimento'}</button></Modal>;
}
function RecebimentoComTaxaModal({ ordem, onClose }) {
  const [valor, setValor] = useState(String(ordem.saldoPendente)); const [dataHora, setDataHora] = useState(agoraInputSaoPaulo()); const [formaPagamento, setFormaPagamento] = useState('PIX'); const [meios, setMeios] = useState([]); const [meioPagamentoId, setMeioPagamentoId] = useState(''); const [taxa, setTaxa] = useState(''); const [motivo, setMotivo] = useState(''); const [erro, setErro] = useState(''); const [salvando, setSalvando] = useState(false); const chave = useMemo(() => `recebimento:${ordem.id}:${Date.now()}`, [ordem.id]);
  useEffect(() => { db.listarMeiosPagamento().then((lista) => { const ativos = lista.filter((item) => item.situacao === 'ATIVA'); setMeios(ativos); if (ativos[0]) setMeioPagamentoId(ativos[0].id); }).catch(() => {}); }, []);
  const meio = meios.find((item) => item.id === meioPagamentoId); const bruto = Number(valor || 0); const calculada = meio ? Math.round(bruto * Number(meio.percentualTotal)) / 100 : 0; const aplicada = taxa === '' ? calculada : Number(taxa); const ajustada = taxa !== '' && Math.abs(aplicada - calculada) > 0.0001;
  async function salvar() { if (salvando) return; setSalvando(true); setErro(''); try { await db.registrarRecebimento(ordem.id, { valor, dataHora: inputSaoPauloParaISO(dataHora), formaPagamento, observacao: '', chaveIdempotencia: chave, meioPagamentoId: meioPagamentoId || undefined, parcelas: meio?.parcelas, taxaAplicadaCentavos: meio && taxa !== '' ? Math.round(aplicada * 100) : undefined, taxaAjusteMotivo: ajustada ? motivo : undefined }); onClose(); } catch (e) { setErro(e.message); setSalvando(false); } }
  return <Modal title={`Receber ${ordem.numero}`} onClose={onClose}><div className="order-value-summary"><span>Saldo atual</span><strong>{formatMoeda(ordem.saldoPendente)}</strong></div><div className="field"><label>Valor bruto pago pelo cliente (R$)</label><input type="number" min="0.01" max={ordem.saldoPendente} step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} /></div><div className="form-grid"><div className="field"><label>Meio de pagamento</label><select value={meioPagamentoId} onChange={(e) => setMeioPagamentoId(e.target.value)}><option value="">Sem taxa configurada</option>{meios.map((item) => <option key={item.id} value={item.id}>{item.nome} · {item.parcelas}x · {item.percentualTotal}%</option>)}</select></div><div className="field"><label>Data e hora</label><input type="datetime-local" value={dataHora} onChange={(e) => setDataHora(e.target.value)} /></div></div>{meio && <div className="payment-fee-preview"><p>Base {meio.percentualBase}% + adicional {meio.percentualAdicional}% = {meio.percentualTotal}%</p><p>Taxa: <strong>{formatMoeda(aplicada)}</strong> · Líquido: <strong>{formatMoeda(Math.max(0, bruto - aplicada))}</strong></p><label>Taxa aplicada (opcional)<input type="number" min="0" step="0.01" value={taxa} onChange={(e) => setTaxa(e.target.value)} /></label>{ajustada && <label>Motivo do ajuste<textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>}</div>}{erro && <p className="form-error">{erro}</p>}<button className="btn btn-primary btn-block" disabled={salvando}>{salvando ? 'Salvando...' : 'Registrar recebimento bruto'}</button></Modal>;
}
function RecebimentoComTaxaModal2({ ordem, onClose }) {
  const [valor, setValor] = useState(String(ordem.saldoPendente)); const [dataHora, setDataHora] = useState(agoraInputSaoPaulo()); const [meios, setMeios] = useState([]); const [meioId, setMeioId] = useState(''); const [taxa, setTaxa] = useState(''); const [motivo, setMotivo] = useState(''); const [erro, setErro] = useState(''); const [salvando, setSalvando] = useState(false); const chave = useMemo(() => `recebimento:${ordem.id}:${Date.now()}`, [ordem.id]);
  useEffect(() => { db.listarMeiosPagamento().then((lista) => { const ativos = lista.filter((x) => x.situacao === 'ATIVA'); setMeios(ativos); setMeioId(ativos[0]?.id || ''); }).catch((e) => setErro(e.message)); }, []);
  const meio = meios.find((x) => x.id === meioId); const bruto = Number(valor || 0); const calculada = meio ? Math.round(bruto * Number(meio.percentualTotal)) / 100 : 0; const aplicada = taxa === '' ? calculada : Number(taxa); const ajustada = taxa !== '' && Math.abs(aplicada - calculada) > 0.0001;
  async function salvar() { if (salvando) return; setSalvando(true); setErro(''); try { await db.registrarRecebimento(ordem.id, { valor, dataHora: inputSaoPauloParaISO(dataHora), formaPagamento: meio?.nome || 'Não informado', observacao: '', chaveIdempotencia: chave, meioPagamentoId: meioId || undefined, parcelas: meio?.parcelas, taxaAplicadaCentavos: meio && taxa !== '' ? Math.round(aplicada * 100) : undefined, taxaAjusteMotivo: ajustada ? motivo : undefined }); onClose(); } catch (e) { setErro(e.message); setSalvando(false); } }
  return <Modal title={`Receber ${ordem.numero}`} onClose={onClose}><div className="order-value-summary"><span>Saldo atual</span><strong>{formatMoeda(ordem.saldoPendente)}</strong></div><div className="field"><label>Valor bruto pago pelo cliente (R$)</label><input type="number" min="0.01" max={ordem.saldoPendente} step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} /></div><div className="field"><label>Meio de pagamento</label><select value={meioId} onChange={(e) => setMeioId(e.target.value)}><option value="">Sem taxa configurada</option>{meios.map((x) => <option key={x.id} value={x.id}>{x.nome} · {x.parcelas}x · {x.percentualTotal}%</option>)}</select></div>{meio && <div className="payment-fee-preview"><p>Taxa calculada: <strong>{formatMoeda(calculada)}</strong> · Líquido: <strong>{formatMoeda(Math.max(0, bruto - aplicada))}</strong></p><label>Taxa aplicada (opcional)<input type="number" min="0" step="0.01" value={taxa} onChange={(e) => setTaxa(e.target.value)} /></label>{ajustada && <label>Motivo do ajuste<textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>}</div>}<div className="field"><label>Data e hora</label><input type="datetime-local" value={dataHora} onChange={(e) => setDataHora(e.target.value)} /></div>{erro && <p className="form-error" role="alert">{erro}</p>}<button className="btn btn-primary btn-block" disabled={salvando || (ajustada && !motivo.trim())} onClick={salvar}>{salvando ? 'Salvando...' : 'Registrar recebimento bruto'}</button></Modal>;
}
