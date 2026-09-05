import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';

function consulta(caminho, busca, situacao) {
  const params = new URLSearchParams();
  if (busca.trim()) params.set('busca', busca.trim());
  if (situacao) params.set('situacao', situacao);
  const query = params.toString();
  return api(`${caminho}${query ? `?${query}` : ''}`);
}

export default function Admin() {
  const [usuarios, setUsuarios] = useState([]);
  const [empresas, setEmpresas] = useState([]);
  const [auditoria, setAuditoria] = useState([]);
  const [empresa, setEmpresa] = useState({ nome: '', documento: '' });
  const [convite, setConvite] = useState({ empresaId: '', nome: '', email: '' });
  const [filtroUsuario, setFiltroUsuario] = useState({ busca: '', situacao: '' });
  const [filtroEmpresa, setFiltroEmpresa] = useState({ busca: '', situacao: '' });
  const [aviso, setAviso] = useState('');
  const [carregando, setCarregando] = useState(true);

  async function carregar() {
    setCarregando(true);
    try {
      const [u, e, a] = await Promise.all([
        consulta('/admin/usuarios', filtroUsuario.busca, filtroUsuario.situacao),
        consulta('/admin/empresas', filtroEmpresa.busca, filtroEmpresa.situacao),
        api('/admin/auditoria'),
      ]);
      setUsuarios(u);
      setEmpresas(e);
      setAuditoria(a);
      setConvite((atual) => ({ ...atual, empresaId: e.some((item) => item.id === atual.empresaId) ? atual.empresaId : (e[0]?.id || '') }));
      setAviso('');
    } catch (erro) {
      setAviso(erro.message);
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function executar(operacao) {
    try {
      await operacao();
      await carregar();
      setAviso('Operação concluída.');
    } catch (erro) {
      setAviso(erro.message);
    }
  }

  return <main className="content">
    <div className="page-heading"><div><span className="eyebrow">ADMINISTRAÇÃO GLOBAL</span><h1>Usuários e empresas</h1></div></div>
    {aviso && <p className="notice">{aviso}</p>}

    <section className="card"><h2>Criar empresa</h2><div className="form-grid"><Campo label="Nome" value={empresa.nome} onChange={(nome) => setEmpresa({ ...empresa, nome })} /><Campo label="Documento" value={empresa.documento} onChange={(documento) => setEmpresa({ ...empresa, documento })} /></div><button className="btn btn-primary" onClick={() => executar(async () => { await api('/admin/empresas', { method: 'POST', body: empresa }); setEmpresa({ nome: '', documento: '' }); })}>Criar empresa</button></section>

    <section className="card"><h2>Convidar responsável</h2><div className="form-grid"><div className="field"><label>Empresa</label><select value={convite.empresaId} onChange={(evento) => setConvite({ ...convite, empresaId: evento.target.value })}>{empresas.map((item) => <option value={item.id} key={item.id}>{item.nome}</option>)}</select></div><Campo label="Nome" value={convite.nome} onChange={(nome) => setConvite({ ...convite, nome })} /><Campo label="E-mail" type="email" value={convite.email} onChange={(email) => setConvite({ ...convite, email })} /></div><button className="btn btn-primary" disabled={!convite.empresaId} onClick={() => executar(() => api(`/admin/empresas/${convite.empresaId}/convites`, { method: 'POST', body: { nome: convite.nome, email: convite.email } }))}>Enviar convite</button></section>

    <p className="section-title">Empresas</p>
    <section className="card period-filter"><div className="filter-fields"><Campo label="Pesquisar" value={filtroEmpresa.busca} onChange={(busca) => setFiltroEmpresa({ ...filtroEmpresa, busca })} /><div className="field"><label>Situação</label><select value={filtroEmpresa.situacao} onChange={(evento) => setFiltroEmpresa({ ...filtroEmpresa, situacao: evento.target.value })}><option value="">Todas</option><option value="ATIVA">Ativa</option><option value="SUSPENSA">Suspensa</option></select></div></div><button className="btn" disabled={carregando} onClick={carregar}>Aplicar filtros</button></section>
    <div className="card table-card"><table><thead><tr><th>Nome</th><th>Situação</th><th>Cadastro</th><th>Usuários</th><th></th></tr></thead><tbody>{empresas.map((item) => <tr key={item.id}><td>{item.nome}</td><td>{item.situacao}</td><td>{new Date(item.criado_em).toLocaleString('pt-BR')}</td><td>{item.total_usuarios}</td><td><button className="btn" onClick={() => executar(() => api(`/admin/empresas/${item.id}/situacao`, { method: 'PATCH', body: { situacao: item.situacao === 'ATIVA' ? 'SUSPENSA' : 'ATIVA' } }))}>{item.situacao === 'ATIVA' ? 'Suspender' : 'Reativar'}</button></td></tr>)}{!empresas.length && <tr><td colSpan="5" className="empty-cell">Nenhuma empresa encontrada.</td></tr>}</tbody></table></div>

    <p className="section-title">Usuários</p>
    <section className="card period-filter"><div className="filter-fields"><Campo label="Pesquisar nome ou e-mail" value={filtroUsuario.busca} onChange={(busca) => setFiltroUsuario({ ...filtroUsuario, busca })} /><div className="field"><label>Situação</label><select value={filtroUsuario.situacao} onChange={(evento) => setFiltroUsuario({ ...filtroUsuario, situacao: evento.target.value })}><option value="">Todas</option><option value="PENDENTE">Pendente</option><option value="ATIVO">Ativo</option><option value="SUSPENSO">Suspenso</option></select></div></div><button className="btn" disabled={carregando} onClick={carregar}>Aplicar filtros</button></section>
    <div className="card table-card"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Situação</th><th>Cadastro</th><th>Empresas</th><th></th></tr></thead><tbody>{usuarios.map((item) => <tr key={item.id}><td>{item.nome}</td><td>{item.email}</td><td>{item.situacao}</td><td>{new Date(item.criado_em).toLocaleString('pt-BR')}</td><td>{item.empresas.map((vinculo) => `${vinculo.nome} (${vinculo.papel})`).join(', ') || '—'}</td><td>{item.situacao !== 'PENDENTE' && <button className="btn" onClick={() => executar(() => api(`/admin/usuarios/${item.id}/situacao`, { method: 'PATCH', body: { situacao: item.situacao === 'ATIVO' ? 'SUSPENSO' : 'ATIVO' } }))}>{item.situacao === 'ATIVO' ? 'Suspender' : 'Reativar'}</button>}</td></tr>)}{!usuarios.length && <tr><td colSpan="6" className="empty-cell">Nenhum usuário encontrado.</td></tr>}</tbody></table></div>

    <p className="section-title">Histórico administrativo</p>
    <div className="card table-card"><table><thead><tr><th>Data</th><th>Ator</th><th>Ação</th><th>Alvo</th></tr></thead><tbody>{auditoria.map((item) => <tr key={item.id}><td>{new Date(item.criado_em).toLocaleString('pt-BR')}</td><td>{item.ator.nome}</td><td>{item.acao}</td><td>{item.alvo_tipo} · {item.alvo_id}</td></tr>)}</tbody></table></div>
  </main>;
}

function Campo({ label, value, onChange, type = 'text' }) {
  return <div className="field"><label>{label}</label><input type={type} value={value} onChange={(evento) => onChange(evento.target.value)} /></div>;
}
