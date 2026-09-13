import { useEffect, useRef, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom';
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
import bloquinho from './assets/Bloquinho.png';

export default function App() {
  const [sessao, setSessao] = useState(auth.getSessao());
  const [inicializado, setInicializado] = useState(false);
  const [erroInicial, setErroInicial] = useState('');
  const [prestador, setPrestador] = useState(null);
  const [menuAberto, setMenuAberto] = useState(false);
  const menuRef = useRef(null);
  const location = useLocation();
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
      {!telaOnboarding && <div className="topbar">
        <div className="brand"><img src={bloquinho} alt="Bloquinho" className="brand-mark" /><p className="topbar-title">Bloquinho</p></div>
        {autenticado && <>
          <div className="mobile-menu-wrap" ref={menuRef}>
            <button className="mobile-menu-trigger" type="button" aria-expanded={menuAberto} aria-controls="mobile-menu" onClick={() => setMenuAberto((aberto) => !aberto)}><span aria-hidden="true">☰</span> <span>Menu</span></button>
            {menuAberto && <nav id="mobile-menu" className="mobile-menu" aria-label="Menu principal">
              <NavLink to="/app">Campo</NavLink>
              <NavLink to="/dashboard">Gestão</NavLink>
              <NavLink to="/configuracoes">Perfil</NavLink>
            </nav>}
          </div>
          <nav className="nav-toggle" aria-label="Navegação principal">
            <NavLink to="/app" className={({ isActive }) => (isActive ? 'active' : '')}>Campo</NavLink>
            <NavLink to="/dashboard" className={({ isActive }) => (isActive ? 'active' : '')}>Gestão</NavLink>
            {sessao.acessoAdmin && <NavLink to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>Admin</NavLink>}
          </nav>
          <NavLink to="/configuracoes" className={({ isActive }) => `profile-button${isActive ? ' active' : ''}`} aria-label="Abrir perfil e configurações" title="Perfil e configurações"><img src={prestador?.imagemPerfil || bloquinho} alt="" /></NavLink>
        </>}
      </div>}
      <div className="route-transition" key={location.pathname}>
        <Routes>
          <Route path="/" element={<Navigate to={sessao ? '/app' : '/login'} replace />} />
          <Route path="/login" element={<Login />} /><Route path="/cadastro" element={<Cadastro />} /><Route path="/ativar" element={<Ativacao />} /><Route path="/recuperar-senha" element={<Recuperacao />} />
          <Route path="/mfa" element={<ProtectedRoute><Mfa /></ProtectedRoute>} /><Route path="/selecionar-empresa" element={<ProtectedRoute><SelecionarEmpresa /></ProtectedRoute>} />
          <Route path="/admin" element={<ProtectedRoute exigirAdmin><Admin /></ProtectedRoute>} /><Route path="/onboarding" element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />
          <Route path="/app" element={<ProtectedRoute exigirOnboarding><Mobile /></ProtectedRoute>} /><Route path="/dashboard" element={<ProtectedRoute exigirOnboarding><Dashboard /></ProtectedRoute>} />
          <Route path="/configuracoes" element={<ProtectedRoute exigirOnboarding><Configuracoes /></ProtectedRoute>} /><Route path="/planos" element={<ProtectedRoute exigirOnboarding><Planos /></ProtectedRoute>} />
        </Routes>
      </div>
      <InstallApp visivel={autenticado} />
    </div>
  );
}
