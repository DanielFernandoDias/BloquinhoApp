import { useEffect, useMemo, useState } from 'react';
import { db } from '../lib/remote-store.js';
import Modal from '../components/Modal.jsx';

export default function Clientes() {
  const [clientes, setClientes] = useState(db.listClientes()); const [ordens, setOrdens] = useState(db.listOrdens());
  const [busca, setBusca] = useState('');
  const [modal, setModal] = useState(undefined);
  useEffect(() => { const atualizar = () => { setClientes(db.listClientes()); setOrdens(db.listOrdens()); }; return db.subscribe(atualizar); }, []);
  const filtrados = useMemo(() => clientes.filter((c) => `${c.nome} ${c.telefone || ''}`.toLowerCase().includes(busca.toLowerCase().trim())), [clientes, busca]);
  const ultima = (id) => ordens.filter((o) => o.clienteId === id).sort((a, b) => new Date(b.dataAbertura || 0) - new Date(a.dataAbertura || 0))[0];
  return <main className="content entity-page"><header className="page-heading"><div><span className="eyebrow">CADASTRO</span><h1>Clientes</h1><p>Consulte os clientes da empresa ativa e o histórico de atendimento.</p></div><button className="btn btn-primary" onClick={() => setModal(null)}>+ Novo cliente</button></header><div className="card entity-toolbar"><label>Pesquisar cliente<input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou telefone" /></label></div><section className="entity-list" aria-live="polite">{filtrados.map((cliente) => { const os = ultima(cliente.id); return <article className="card entity-row" key={cliente.id}><div><h2>{cliente.nome}</h2><p>{cliente.telefone || 'Sem telefone'} · {cliente.totalOS || 0} OS</p><small>{os ? `Última OS: ${os.numero || 'OS'} · ${os.descricao || 'sem descrição'}` : 'Nenhuma OS registrada'}</small></div><button className="btn" onClick={() => setModal(cliente)}>Editar</button></article>; })}{!filtrados.length && <p className="empty-state">Nenhum cliente encontrado.</p>}</section>{modal !== undefined && <ClienteForm cliente={modal} onClose={() => setModal(undefined)} onSaved={() => setModal(undefined)} />}</main>;
}

function ClienteForm({ cliente, onClose, onSaved }) {
  const [dados, setDados] = useState({ nome: cliente?.nome || '', telefone: cliente?.telefone || '', endereco: cliente?.endereco || '' }); const [erro, setErro] = useState('');
  async function salvar(e) { e.preventDefault(); if (!dados.nome.trim()) { setErro('Informe o nome do cliente.'); return; } try { if (cliente) await db.atualizarCliente(cliente.id, dados); else await db.criarCliente(dados); onSaved(); } catch (err) { setErro(err.message); } }
  return <Modal title={cliente ? 'Editar cliente' : 'Novo cliente'} onClose={onClose}><form onSubmit={salvar}><div className="field"><label>Nome</label><input autoFocus required value={dados.nome} onChange={(e) => setDados({ ...dados, nome: e.target.value })} /></div><div className="field"><label>Telefone / WhatsApp</label><input value={dados.telefone} onChange={(e) => setDados({ ...dados, telefone: e.target.value })} /></div><div className="field"><label>Endereço</label><input value={dados.endereco} onChange={(e) => setDados({ ...dados, endereco: e.target.value })} /></div>{erro && <p className="form-error" role="alert">{erro}</p>}<button className="btn btn-primary btn-block" type="submit">Salvar cliente</button></form></Modal>;
}
