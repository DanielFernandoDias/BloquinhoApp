import { useState, useEffect } from 'react';
import { db } from '../lib/store.js';
import { formatMoeda, formatData, statusOSLabel, statusOSBadgeClass } from '../lib/format.js';
import { gerarDocumentoGarantia } from '../lib/document.js';
import { baixarEAbrirWhatsApp, montarMensagem, telefoneParaWhatsApp } from '../lib/whatsapp.js';
import Modal from '../components/Modal.jsx';

export default function Mobile() {
  const [ordens, setOrdens] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [pecas, setPecas] = useState([]);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('ATIVOS');
  const [modal, setModal] = useState(null); // 'nova-os' | 'novo-cliente' | { concluir: ordemId }

  function recarregar() {
    setOrdens(db.listOrdens());
    setClientes(db.listClientes());
    setPecas(db.listPecas());
  }

  useEffect(recarregar, []);
  const ordensFiltradas = ordens.filter((o) => {
    const correspondeBusca = `${o.cliente?.nome} ${o.descricao}`.toLowerCase().includes(busca.toLowerCase());
    const correspondeFiltro = filtro === 'ATIVOS' ? !['CONCLUIDA', 'CANCELADA'].includes(o.status) : o.status === filtro;
    return correspondeBusca && correspondeFiltro;
  });

  function atualizarStatus(id, status) {
    db.atualizarStatusOrdem(id, status);
    recarregar();
  }

  function excluirAtendimento(ordem) {
    if (!window.confirm(`Excluir o atendimento de ${ordem.cliente?.nome || 'cliente'}?`)) return;
    try {
      db.excluirOrdem(ordem.id);
      recarregar();
    } catch (erro) {
      window.alert(erro.message);
    }
  }

  function cancelarAtendimento(ordem) {
    if (!window.confirm('Cancelar esta OS? O histórico será preservado.')) return;
    db.cancelarOrdem(ordem.id);
    recarregar();
  }

  return (
    <div className="content">
      <div className="page-heading"><div><span className="eyebrow">OPERAÇÃO</span><h1>Atendimentos</h1></div><span className="count-chip">{ordensFiltradas.length}</span></div>
      <div className="search-field"><span>⌕</span><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente ou serviço" /></div>
      <div className="status-filters">
        {[['ATIVOS', 'Em aberto'], ['AGENDADO', 'Agendados'], ['AGUARDANDO_PECA', 'Peças'], ['CONCLUIDA', 'Concluídos']].map(([valor, rotulo]) => <button key={valor} className={filtro === valor ? 'active' : ''} onClick={() => setFiltro(valor)}>{rotulo}</button>)}
      </div>

      {ordens.length === 0 && <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>Nenhuma OS ainda.</p>}

      {ordensFiltradas.map((o) => (
        <div className="card" key={o.id}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <p style={{ margin: 0, fontWeight: 600, fontSize: 15 }}>{o.cliente?.nome}</p>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>{o.descricao}</p>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                {formatData(o.dataAbertura)} · {formatMoeda(o.valor)}
              </p>
              {o.dataAgendada && <p className="scheduled-date">Visita: {new Date(o.dataAgendada).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</p>}
              {o.itens?.length > 0 && <p className="scheduled-date">{o.itens.length} {o.itens.length === 1 ? 'peça adicionada' : 'peças adicionadas'}</p>}
            </div>
            <span className={`badge ${statusOSBadgeClass(o.status)}`}>{statusOSLabel(o.status)}</span>
          </div>

          <div className="appointment-actions">
            <button className="action-link" onClick={() => abrirWhatsApp(o.cliente?.telefone, o.cliente?.nome)}>WhatsApp</button>
            <button className="action-link" onClick={() => ligar(o.cliente?.telefone)}>Ligar</button>
            <button className="action-link" disabled={!o.endereco && !o.cliente?.endereco} onClick={() => abrirRota(o.endereco || o.cliente?.endereco)}>Rota</button>
          </div>
          {o.status === 'NOVO' || o.status === 'ABERTA' || o.status === 'AGENDADO' ? <button className="btn btn-block" style={{ marginTop: 10 }} onClick={() => atualizarStatus(o.id, 'EM_ANDAMENTO')}>Iniciar atendimento</button> : null}
          {o.status === 'EM_ANDAMENTO' && <div className="card-split-actions"><button className="btn" onClick={() => atualizarStatus(o.id, 'AGUARDANDO_PECA')}>Aguardar peça</button><button className="btn btn-primary" onClick={() => setModal({ concluir: o })}>Concluir</button></div>}
          {o.status === 'AGUARDANDO_PECA' && <button className="btn btn-block" style={{ marginTop: 10 }} onClick={() => atualizarStatus(o.id, 'EM_ANDAMENTO')}>Retomar atendimento</button>}
          {!['CONCLUIDA', 'CANCELADA'].includes(o.status) && <div className="order-danger-actions"><button onClick={() => excluirAtendimento(o)}>Excluir</button><button onClick={() => cancelarAtendimento(o)}>Cancelar OS</button></div>}

          {o.garantia && (
            <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
              Garantia até {formatData(o.garantia.dataVencimento)}
            </p>
          )}
        </div>
      ))}
      {busca && !ordensFiltradas.length && <p className="empty-state">Nenhuma ordem encontrada para essa busca.</p>}

      <button className="btn btn-primary btn-block fab" onClick={() => setModal('nova-os')}>
        + Registrar atendimento
      </button>

      <p className="section-title">Clientes</p>
      <div className="card">
        {clientes.map((c) => (
          <div className="list-item" key={c.id}>
            <div>
              <p style={{ margin: 0, fontWeight: 600, fontSize: 14 }}>{c.nome}</p>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>{c.telefone}</p>
            </div>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.totalOS} OS</span>
          </div>
        ))}
        {clientes.length === 0 && <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>Nenhum cliente ainda.</p>}
      </div>
      <button className="btn btn-block" style={{ marginTop: 10 }} onClick={() => setModal('novo-cliente')}>
        + Novo cliente
      </button>
      <button className="btn btn-block" style={{ marginTop: 10 }} onClick={() => setModal('pecas')}>
        Gerenciar peças e preços
      </button>

      {modal === 'nova-os' && (
        <NovaOSModal clientes={clientes} pecas={pecas} onClose={() => setModal(null)} onSalvo={() => { recarregar(); setModal(null); }} />
      )}
      {modal === 'novo-cliente' && (
        <NovoClienteModal onClose={() => setModal(null)} onSalvo={() => { recarregar(); setModal(null); }} />
      )}
      {modal === 'pecas' && <PecasModal pecas={pecas} onClose={() => setModal(null)} onSalvo={recarregar} />}
      {modal?.concluir && (
        <ConcluirOSModal
          ordem={modal.concluir}
          onClose={() => setModal(null)}
          onSalvo={() => recarregar()}
        />
      )}
    </div>
  );
}

function abrirWhatsApp(telefone, nome) {
  const numero = telefoneParaWhatsApp(telefone);
  if (!numero) return;
  window.open(`https://wa.me/${numero}?text=${encodeURIComponent(`Olá, ${nome?.split(' ')[0] || ''}!`)}`, '_blank');
}

function ligar(telefone) {
  if (telefone) window.location.href = `tel:${telefone.replace(/\D/g, '')}`;
}

function abrirRota(endereco) {
  if (endereco) window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(endereco)}`, '_blank');
}

function NovaOSModal({ clientes, pecas, onClose, onSalvo }) {
  const [clienteId, setClienteId] = useState(clientes[0]?.id || '');
  const [novoCliente, setNovoCliente] = useState(() => clientes.length === 0);
  const [nomeCliente, setNomeCliente] = useState('');
  const [telefone, setTelefone] = useState('');
  const [endereco, setEndereco] = useState('');
  const [descricao, setDescricao] = useState('');
  const [itens, setItens] = useState([]);
  const [dataAgendada, setDataAgendada] = useState('');
  const [mostrarDetalhes, setMostrarDetalhes] = useState(false);
  const [equipamento, setEquipamento] = useState('');
  const [marca, setMarca] = useState('');
  const [modelo, setModelo] = useState('');
  const [defeito, setDefeito] = useState('');
  const [erro, setErro] = useState('');

  function salvar() {
    if ((!clienteId && !nomeCliente.trim()) || !descricao.trim()) {
      setErro('Informe o cliente e o serviço solicitado.');
      return;
    }
    try {
      const cliente = novoCliente ? db.criarCliente({ nome: nomeCliente, telefone, endereco }) : clientes.find((c) => c.id === clienteId);
      db.criarOrdem({
        clienteId: cliente?.id,
        descricao,
        itens,
        equipamento,
        marca,
        modelo,
        defeito,
        endereco: endereco || cliente?.endereco || '',
        dataAgendada: dataAgendada ? new Date(dataAgendada).toISOString() : null,
        status: dataAgendada ? 'AGENDADO' : 'NOVO',
      });
      onSalvo();
    } catch (err) {
      setErro(err.message);
    }
  }

  return (
    <Modal title="Registrar atendimento" onClose={onClose}>
      <div className="field">
        <label>Cliente</label>
        {!novoCliente ? <select value={clienteId} onChange={(e) => setClienteId(e.target.value)}>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select> : <input autoFocus value={nomeCliente} onChange={(e) => setNomeCliente(e.target.value)} placeholder="Nome do cliente" />}
        {clientes.length > 0 && <button className="text-button" type="button" onClick={() => setNovoCliente((v) => !v)}>{novoCliente ? 'Usar cliente já cadastrado' : '+ Cadastrar novo cliente'}</button>}
      </div>
      {novoCliente && <><div className="field"><label>WhatsApp</label><input value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(61) 99999-0000" /></div><div className="field"><label>Endereço / bairro</label><input value={endereco} onChange={(e) => setEndereco(e.target.value)} placeholder="Ex.: Asa Norte, Brasília" /></div></>}
      <div className="field">
        <label>Serviço solicitado</label>
        <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Ar-condicionado não gela" />
      </div>
      <div className="field">
        <label>Agendar visita</label>
        <input type="datetime-local" value={dataAgendada} onChange={(e) => setDataAgendada(e.target.value)} />
      </div>

      <ItensPecas pecas={pecas} itens={itens} onChange={setItens} />

      {!mostrarDetalhes && (
        <button className="btn" style={{ marginBottom: '0.85rem' }} onClick={() => setMostrarDetalhes(true)}>
          + Detalhes técnicos (opcional)
        </button>
      )}
      {mostrarDetalhes && (
        <>
          <div className="field">
            <label>Equipamento</label>
            <input value={equipamento} onChange={(e) => setEquipamento(e.target.value)} placeholder="Geladeira, ar-condicionado..." />
          </div>
          <div className="field">
            <label>Marca</label>
            <input value={marca} onChange={(e) => setMarca(e.target.value)} placeholder="Electrolux, Consul..." />
          </div>
          <div className="field">
            <label>Modelo</label>
            <input value={modelo} onChange={(e) => setModelo(e.target.value)} placeholder="DC49X" />
          </div>
          <div className="field">
            <label>Defeito/Motivo</label>
            <input value={defeito} onChange={(e) => setDefeito(e.target.value)} placeholder="Carga de gás R-134" />
          </div>
        </>
      )}

      {erro && <p style={{ color: 'var(--danger-text)', fontSize: 13 }}>{erro}</p>}
      <button className="btn btn-primary btn-block" onClick={salvar}>Salvar atendimento</button>
    </Modal>
  );
}

function ItensPecas({ pecas, itens, onChange }) {
  const [pecaId, setPecaId] = useState('');
  const [quantidade, setQuantidade] = useState('1');
  const [valorUnitario, setValorUnitario] = useState('');
  const [atualizarPadrao, setAtualizarPadrao] = useState(false);
  const peca = pecas.find((item) => item.id === pecaId);

  function selecionar(id) {
    const selecionada = pecas.find((item) => item.id === id);
    setPecaId(id);
    setValorUnitario(selecionada ? String(selecionada.precoVenda) : '');
    setAtualizarPadrao(false);
  }

  function adicionar() {
    if (!peca || Number(quantidade) <= 0) return;
    const preco = Number(valorUnitario || 0);
    const item = { id: `${peca.id}-${Date.now()}`, pecaId: peca.id, nome: peca.nome, quantidade: Number(quantidade), custoUnitario: Number(peca.custo || 0), valorUnitario: preco, subtotal: Number(quantidade) * preco };
    if (atualizarPadrao && preco !== Number(peca.precoVenda)) db.atualizarPeca(peca.id, { precoVenda: preco });
    onChange([...itens, item]);
    setPecaId(''); setQuantidade('1'); setValorUnitario(''); setAtualizarPadrao(false);
  }

  const total = itens.reduce((soma, item) => soma + item.subtotal, 0);
  return <section className="parts-editor">
    <p className="parts-title">Peças e materiais <span>opcional</span></p>
    {pecas.length === 0 ? <p className="parts-empty">Cadastre peças no botão “Gerenciar peças e preços”.</p> : <>
      <div className="field"><label>Peça cadastrada</label><select value={pecaId} onChange={(e) => selecionar(e.target.value)}><option value="">Selecionar peça</option>{pecas.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></div>
      {peca && <><div className="parts-grid"><div className="field"><label>Quantidade</label><input type="number" min="1" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} /></div><div className="field"><label>Preço de venda (R$)</label><input type="number" min="0" value={valorUnitario} onChange={(e) => setValorUnitario(e.target.value)} /></div></div>{Number(valorUnitario || 0) !== Number(peca.precoVenda) && <label className="update-default"><input type="checkbox" checked={atualizarPadrao} onChange={(e) => setAtualizarPadrao(e.target.checked)} /> Atualizar preço padrão desta peça</label>}<button className="btn btn-block" type="button" onClick={adicionar}>+ Adicionar peça</button></>}
    </>}
    {itens.length > 0 && <div className="parts-list">{itens.map((item) => <div key={item.id} className="part-row"><span>{item.quantidade}× {item.nome}</span><strong>{formatMoeda(item.subtotal)}</strong><button type="button" onClick={() => onChange(itens.filter((atual) => atual.id !== item.id))}>×</button></div>)}<div className="parts-total"><span>Total de peças</span><strong>{formatMoeda(total)}</strong></div></div>}
  </section>;
}

function NovoClienteModal({ onClose, onSalvo }) {
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [endereco, setEndereco] = useState('');
  const [erro, setErro] = useState('');

  function salvar() {
    if (!nome.trim()) {
      setErro('Informe o nome do cliente.');
      return;
    }
    try {
      db.criarCliente({ nome, telefone, endereco });
      onSalvo();
    } catch (err) {
      setErro(err.message);
    }
  }

  return (
    <Modal title="Novo cliente" onClose={onClose}>
      <div className="field">
        <label>Nome</label>
        <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome do cliente" />
      </div>
      <div className="field">
        <label>Telefone</label>
        <input value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(61) 99999-0000" />
      </div>
      <div className="field">
        <label>Endereço</label>
        <input value={endereco} onChange={(e) => setEndereco(e.target.value)} placeholder="Bairro / cidade" />
      </div>
      {erro && <p style={{ color: 'var(--danger-text)', fontSize: 13 }}>{erro}</p>}
      <button className="btn btn-primary btn-block" onClick={salvar}>Salvar cliente</button>
    </Modal>
  );
}

function PecasModal({ pecas, onClose, onSalvo }) {
  const [nome, setNome] = useState('');
  const [codigo, setCodigo] = useState('');
  const [custo, setCusto] = useState('');
  const [precoVenda, setPrecoVenda] = useState('');
  const [erro, setErro] = useState('');

  function salvar() {
    try {
      db.criarPeca({ nome, codigo, custo, precoVenda });
      setNome(''); setCodigo(''); setCusto(''); setPrecoVenda(''); setErro('');
      onSalvo();
    } catch (err) { setErro(err.message); }
  }

  function excluir(peca) {
    if (!window.confirm(`Excluir “${peca.nome}”?`)) return;
    try { db.excluirPeca(peca.id); onSalvo(); } catch (err) { setErro(err.message); }
  }

  return <Modal title="Peças e preços" onClose={onClose}>
    <p className="modal-copy">Cadastre o custo e o preço cobrado. O lucro será exibido na gestão.</p>
    <div className="field"><label>Nome da peça</label><input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Capacitor 35µF" /></div>
    <div className="field"><label>Código / referência</label><input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Opcional" /></div>
    <div className="parts-grid"><div className="field"><label>Seu custo (R$)</label><input type="number" min="0" value={custo} onChange={(e) => setCusto(e.target.value)} placeholder="0,00" /></div><div className="field"><label>Preço de venda (R$)</label><input type="number" min="0" value={precoVenda} onChange={(e) => setPrecoVenda(e.target.value)} placeholder="0,00" /></div></div>
    {erro && <p className="form-error">{erro}</p>}
    <button className="btn btn-primary btn-block" onClick={salvar}>Cadastrar peça</button>
    <div className="catalog-list">{pecas.map((peca) => <div className="catalog-row" key={peca.id}><div><strong>{peca.nome}</strong><small>Custo {formatMoeda(peca.custo)} · Venda {formatMoeda(peca.precoVenda)}</small></div><button onClick={() => excluir(peca)} aria-label={`Excluir ${peca.nome}`}>×</button></div>)}{pecas.length === 0 && <p className="parts-empty">Nenhuma peça cadastrada.</p>}</div>
  </Modal>;
}

function ConcluirOSModal({ ordem, onClose, onSalvo }) {
  const [comGarantia, setComGarantia] = useState(true);
  const [prazo, setPrazo] = useState('90');
  const [valorServico, setValorServico] = useState(String(ordem.valorServico ?? ''));
  const [statusPagamento, setStatusPagamento] = useState('PENDENTE');
  const [formaPagamento, setFormaPagamento] = useState('PIX');
  const [valorRecebido, setValorRecebido] = useState('');
  const [resultado, setResultado] = useState(null); // { ordem, garantia, cliente } depois de salvar
  const [enviando, setEnviando] = useState(false);
  const [statusEnvio, setStatusEnvio] = useState(null); // 'compartilhado' | 'fallback' | 'cancelado' | 'erro'

  function salvar() {
    const r = db.concluirOrdem(ordem.id, {
      prazoDiasGarantia: comGarantia ? prazo : null,
      valorServico,
      statusPagamento,
      formaPagamento: statusPagamento === 'PENDENTE' ? '' : formaPagamento,
      valorRecebido: statusPagamento === 'PAGO' ? Number(valorServico || 0) + (ordem.itens || []).reduce((soma, item) => soma + Number(item.subtotal || 0), 0) : valorRecebido,
    });
    setResultado(r);
    onSalvo();
  }

  async function enviarPeloWhatsApp() {
    setEnviando(true);
    setStatusEnvio(null);
    try {
      const prestador = db.getPrestador();
      const { file } = gerarDocumentoGarantia({
        prestador,
        cliente: resultado.cliente,
        ordem: { ...ordem, ...resultado.ordem },
        garantia: resultado.garantia,
      });
      const mensagem = montarMensagem(prestador.mensagemFeedback, resultado.cliente);
      const status = baixarEAbrirWhatsApp({
        file,
        mensagem,
        telefone: resultado.cliente?.telefone,
      });
      setStatusEnvio(status);
    } catch (err) {
      console.error(err);
      setStatusEnvio('erro');
    } finally {
      setEnviando(false);
    }
  }

  if (resultado) {
    return (
      <Modal title="OS concluída" onClose={onClose}>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 0 }}>
          {resultado.garantia
            ? `Garantia registrada até ${formatData(resultado.garantia.dataVencimento)}.`
            : 'OS concluída sem garantia.'}
        </p>

        <button className="btn btn-primary btn-block" onClick={enviarPeloWhatsApp} disabled={enviando}>
          {enviando ? 'Preparando...' : 'Baixar documento e abrir WhatsApp'}
        </button>

        {statusEnvio === 'aberto' && (
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 10 }}>
            Documento baixado e conversa aberta com a mensagem pronta — é só anexar o arquivo baixado e enviar.
          </p>
        )}
        {statusEnvio === 'sem-telefone' && (
          <p style={{ fontSize: 13, color: 'var(--warning-text)', marginTop: 10 }}>
            Documento baixado, mas esse cliente não tem telefone cadastrado — o WhatsApp abriu sem conversa definida. Escolha o contato na mão.
          </p>
        )}
        {statusEnvio === 'erro' && (
          <p style={{ fontSize: 13, color: 'var(--danger-text)', marginTop: 10 }}>
            Não consegui gerar o documento agora. Tenta de novo?
          </p>
        )}

        <button className="btn btn-block" style={{ marginTop: 10 }} onClick={onClose}>
          Fechar
        </button>
      </Modal>
    );
  }

  return (
    <Modal title="Concluir ordem de serviço" onClose={onClose}>
      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={comGarantia}
            onChange={(e) => setComGarantia(e.target.checked)}
            style={{ marginRight: 8 }}
          />
          Este serviço tem garantia
        </label>
      </div>
      {comGarantia && (
        <div className="field">
          <label>Prazo de garantia (dias)</label>
          <input type="number" value={prazo} onChange={(e) => setPrazo(e.target.value)} />
        </div>
      )}
      <div className="field"><label>Valor do serviço / mão de obra (R$)</label><input type="number" value={valorServico} onChange={(e) => setValorServico(e.target.value)} placeholder="Definir valor" /></div>
      {(ordem.itens || []).length > 0 && <div className="order-value-summary"><span>Peças e materiais</span><strong>{formatMoeda((ordem.itens || []).reduce((soma, item) => soma + Number(item.subtotal || 0), 0))}</strong><span>Total da OS</span><strong>{formatMoeda(Number(valorServico || 0) + (ordem.itens || []).reduce((soma, item) => soma + Number(item.subtotal || 0), 0))}</strong></div>}
      <div className="field"><label>Pagamento</label><select value={statusPagamento} onChange={(e) => setStatusPagamento(e.target.value)}><option value="PENDENTE">Pendente</option><option value="PARCIAL">Parcial</option><option value="PAGO">Pago</option></select></div>
      {statusPagamento !== 'PENDENTE' && <><div className="field"><label>Forma de pagamento</label><select value={formaPagamento} onChange={(e) => setFormaPagamento(e.target.value)}><option>PIX</option><option>Dinheiro</option><option>Cartão</option></select></div>{statusPagamento === 'PARCIAL' && <div className="field"><label>Valor recebido (R$)</label><input type="number" value={valorRecebido} onChange={(e) => setValorRecebido(e.target.value)} /></div>}</>}
      <button className="btn btn-primary btn-block" onClick={salvar}>Concluir OS</button>
    </Modal>
  );
}
