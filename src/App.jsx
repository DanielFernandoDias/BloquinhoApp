import { useEffect, useRef, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Mobile from './pages/Mobile.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Configuracoes from './pages/Configuracoes.jsx';
import Login from './pages/Login.jsx';
import Cadastro from './pages/Cadastro.jsx';
import Onboarding from './pages/Onboarding.jsx';
import Planos from './pages/Planos.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import InstallApp from './components/InstallApp.jsx';
import { auth } from './lib/auth-api.js';
import { db } from './lib/remote-store.js';
import Ativacao from './pages/Ativacao.jsx';
import Recuperacao from './pages/Recuperacao.jsx';
import Mfa from './pages/Mfa.jsx';
import SelecionarEmpresa from './pages/SelecionarEmpresa.jsx';
import Admin from './pages/Admin.jsx';
import Clientes from './pages/Clientes.jsx';
import PecasMateriais from './pages/PecasMateriais.jsx';
import Cadastros from './pages/Cadastros.jsx';
import Compras from './pages/Compras.jsx';
import Conciliacao from './pages/Conciliacao.jsx';
import MeiosPagamento from './pages/MeiosPagamento.jsx';
import bloquinho from './assets/Bloquinho.png';

export default function App() {
  const [sessao, setSessao] = useState(auth.getSessao());
  const [inicializado, setInicializado] = useState(false);
  const [erroInicial, setErroInicial] = useState('');
  const [prestador, setPrestador] = useState(null);
  const [menuAberto, setMenuAberto] = useState(false);
  const menuRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const telaDeAuth = ['/login', '/cadastro', '/ativar', '/recuperar-senha'].includes(location.pathname);
  const telaOnboarding = location.pathname === '/onboarding';

  useEffect(() => {
    const remover = auth.subscribe(setSessao);
    auth.inicializar().catch((erro) => setErroInicial(erro.message)).finally(() => setInicializado(true));
    return remover;
  }, []);

  useEffect(() => {
    if (!sessao?.empresaAtivaId) { setPrestador(null); return undefined; }
    const carregarPerfil = () => setPrestador(db.getPrestador());
    db.inicializar().then(carregarPerfil).catch((erro) => setErroInicial(erro.message));
    return db.subscribe(carregarPerfil);
  }, [sessao?.empresaAtivaId]);

  useEffect(() => setMenuAberto(false), [location.pathname]);
  useEffect(() => {
    if (menuAberto) menuRef.current?.querySelector('a')?.focus();
  }, [menuAberto]);
  useEffect(() => {
    if (!menuAberto) return undefined;
    const fecharEsc = (event) => { if (event.key === 'Escape') setMenuAberto(false); };
    const fecharFora = (event) => { if (!menuRef.current?.contains(event.target)) setMenuAberto(false); };
    document.addEventListener('keydown', fecharEsc);
    document.addEventListener('pointerdown', fecharFora);
    return () => { document.removeEventListener('keydown', fecharEsc); document.removeEventListener('pointerdown', fecharFora); };
  }, [menuAberto]);

  if (!inicializado) return <div className="content">Carregando sessão segura…</div>;
  if (erroInicial && !sessao) return <div className="content"><p className="form-error">Não foi possível iniciar a sessão.</p><button className="btn" onClick={() => window.location.reload()}>Tentar novamente</button></div>;

  const autenticado = !telaDeAuth && !telaOnboarding && Boolean(sessao);
  return (
    <div className="app-shell">
      {autenticado && <aside className="desktop-sidebar" aria-label="Navegação principal"><div className="sidebar-brand"><img src={bloquinho} alt="" /> <strong>Bloquinho</strong></div><nav><NavLink to="/dashboard">▦ <span>Visão geral</span></NavLink><NavLink to="/app">▣ <span>Atendimentos</span></NavLink><NavLink to="/clientes">♙ <span>Clientes</span></NavLink><NavLink to="/pecas">▤ <span>Peças e materiais</span></NavLink><NavLink to="/compras">▧ <span>Compras e despesas</span></NavLink><NavLink to="/conciliacao">⌁ <span>Conciliação</span></NavLink><NavLink to="/cadastros">☷ <span>Cadastros</span></NavLink>{sessao.acessoAdmin && <NavLink to="/admin">▥ <span>Administração</span></NavLink>}</nav><NavLink to="/configuracoes" className="sidebar-profile">{prestador?.nome || sessao?.nome || 'Perfil'}</NavLink></aside>}
      {!telaOnboarding && <div className="topbar">
        {autenticado && !['/dashboard', '/app'].includes(location.pathname) && <button type="button" className="topbar-back" aria-label="Voltar" onClick={() => { if (window.history.length > 1) navigate(-1); else navigate('/dashboard'); }}>←</button>}
        <div className="brand"><img src={bloquinho} alt="Bloquinho" className="brand-mark" /><p className="topbar-title">Bloquinho</p></div>
        {autenticado && <div className="mobile-greeting"><strong>Olá, {prestador?.nome || sessao?.nome || 'você'}</strong><span>Seu negócio hoje</span></div>}
        {autenticado && <>
          <div className="mobile-menu-wrap" ref={menuRef}>
            <button className="mobile-menu-trigger" type="button" aria-label={menuAberto ? 'Fechar menu' : 'Abrir menu'} aria-expanded={menuAberto} aria-controls="mobile-menu" onClick={() => setMenuAberto((aberto) => !aberto)}><span aria-hidden="true">☰</span></button>
            {menuAberto && <button className="mobile-menu-backdrop" type="button" aria-label="Fechar menu" onClick={() => setMenuAberto(false)} />}
            {menuAberto && <nav id="mobile-menu" className="mobile-menu" aria-label="Menu principal">
              <NavLink to="/dashboard">Visão geral</NavLink>
              <NavLink to="/app">Atendimentos</NavLink>
              <NavLink to="/clientes">Clientes</NavLink>
              <NavLink to="/pecas">Peças e materiais</NavLink>
              <NavLink to="/compras">Compras</NavLink>
              <NavLink to="/conciliacao">Conciliação</NavLink>
              <NavLink to="/cadastros">Cadastros</NavLink><NavLink to="/meios-pagamento">Meios de pagamento</NavLink>
              <NavLink to="/configuracoes" className="mobile-menu-profile"><img src={prestador?.imagemPerfil || bloquinho} alt="" /><span><strong>{prestador?.nome || sessao?.nome || 'Perfil'}</strong><small>Perfil e configurações</small></span></NavLink>
            </nav>}
          </div>
          <NavLink to="/configuracoes" className="profile-button" aria-label="Abrir perfil e configurações"><img src={prestador?.imagemPerfil || bloquinho} alt="" /></NavLink>
        </>}
      </div>}
      <div className="route-transition" key={location.pathname}>
        <Routes>
          <Route path="/" element={<Navigate to={sessao ? '/app' : '/login'} replace />} />
          <Route path="/login" element={<Login />} /><Route path="/cadastro" element={<Cadastro />} /><Route path="/ativar" element={<Ativacao />} /><Route path="/recuperar-senha" element={<Recuperacao />} />
          <Route path="/mfa" element={<ProtectedRoute><Mfa /></ProtectedRoute>} /><Route path="/selecionar-empresa" element={<ProtectedRoute><SelecionarEmpresa /></ProtectedRoute>} />
          <Route path="/admin" element={<ProtectedRoute exigirAdmin><Admin /></ProtectedRoute>} /><Route path="/onboarding" element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />
          <Route path="/app" element={<ProtectedRoute exigirOnboarding><Mobile /></ProtectedRoute>} /><Route path="/dashboard" element={<ProtectedRoute exigirOnboarding><Dashboard /></ProtectedRoute>} />
          <Route path="/clientes" element={<ProtectedRoute exigirOnboarding><Clientes /></ProtectedRoute>} /><Route path="/pecas" element={<ProtectedRoute exigirOnboarding><PecasMateriais /></ProtectedRoute>} />
          <Route path="/cadastros" element={<ProtectedRoute exigirOnboarding><Cadastros /></ProtectedRoute>} />
          <Route path="/compras" element={<ProtectedRoute exigirOnboarding><Compras /></ProtectedRoute>} />
          <Route path="/conciliacao" element={<ProtectedRoute exigirOnboarding><Conciliacao /></ProtectedRoute>} />
          <Route path="/meios-pagamento" element={<ProtectedRoute exigirOnboarding><MeiosPagamento /></ProtectedRoute>} />
          <Route path="/configuracoes" element={<ProtectedRoute exigirOnboarding><Configuracoes /></ProtectedRoute>} />
          <Route path="/configuracoes/backup" element={<ProtectedRoute exigirOnboarding><Configuracoes secaoAtiva="BACKUP" /></ProtectedRoute>} />
          <Route path="/configuracoes/dados" element={<ProtectedRoute exigirOnboarding><Configuracoes secaoAtiva="DADOS" /></ProtectedRoute>} />
          <Route path="/configuracoes/feedback" element={<ProtectedRoute exigirOnboarding><Configuracoes secaoAtiva="FEEDBACK" /></ProtectedRoute>} />
          <Route path="/configuracoes/garantia" element={<ProtectedRoute exigirOnboarding><Configuracoes secaoAtiva="GARANTIA" /></ProtectedRoute>} />
          <Route path="/planos" element={<ProtectedRoute exigirOnboarding><Planos /></ProtectedRoute>} />
        </Routes>
      </div>
      {autenticado && <nav className="mobile-bottom-nav" aria-label="Navegação rápida"><NavLink to="/dashboard">▦<span>Início</span></NavLink><NavLink to="/app">▣<span>Atendimentos</span></NavLink><NavLink to="/app" className="new-attendance" aria-label="Registrar atendimento">+</NavLink><NavLink to="/configuracoes">⚙<span>Perfil</span></NavLink></nav>}
      <InstallApp visivel={autenticado} />
    </div>
  );
}
