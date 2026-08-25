import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import Mobile from './pages/Mobile.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Configuracoes from './pages/Configuracoes.jsx';
import Login from './pages/Login.jsx';
import Cadastro from './pages/Cadastro.jsx';
import Onboarding from './pages/Onboarding.jsx';
import Planos from './pages/Planos.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import InstallApp from './components/InstallApp.jsx';
import { auth } from './lib/auth.js';
import { assinatura } from './lib/subscription.js';
import bloquinho from './assets/bloquinho.png';


export default function App() {
  const sessao = auth.getSessao();
  const navigate = useNavigate();
  const location = useLocation();
  const telaDeAuth = location.pathname === '/login' || location.pathname === '/cadastro';
  const telaOnboarding = location.pathname === '/onboarding';
  const situacao = sessao ? assinatura.situacao() : null;

  function sair() {
    auth.logout();
    navigate('/login');
  }

  return (
    
    <div className="app-shell">
      {!telaOnboarding && <div className="topbar">
        <div className="brand">
          <img src={bloquinho} alt="Bloquinho" className="brand-mark" />
          <p className="topbar-title">Bloquinho</p>
        </div>

        {!telaDeAuth && sessao && (
          <>
            <nav className="nav-toggle">
              <NavLink to="/app" className={({ isActive }) => (isActive ? 'active' : '')}>
                Campo
              </NavLink>
              <NavLink to="/dashboard" className={({ isActive }) => (isActive ? 'active' : '')}>
                Gestão
              </NavLink>
              <NavLink to="/configuracoes" className={({ isActive }) => (isActive ? 'active' : '')}>
                Config
              </NavLink>
            </nav>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <NavLink to="/planos" className="trial-pill">{situacao?.plano === 'trial' ? `${situacao.diasRestantes} dias grátis` : 'Profissional'}</NavLink>
              <span className="user-name">{sessao.nome}</span>
              <button className="btn" style={{ padding: '6px 10px', fontSize: 13 }} onClick={sair}>
                Sair
              </button>
            </div>
          </>
        )}
      </div>}

      <div className="route-transition" key={location.pathname}>
        <Routes>
          <Route path="/" element={<Navigate to={sessao ? '/app' : '/login'} replace />} />
          <Route path="/login" element={<Login />} />
          <Route path="/cadastro" element={<Cadastro />} />
          <Route path="/onboarding" element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />
          <Route path="/app" element={<ProtectedRoute exigirOnboarding><Mobile /></ProtectedRoute>} />
          <Route path="/dashboard" element={<ProtectedRoute exigirOnboarding><Dashboard /></ProtectedRoute>} />
          <Route path="/configuracoes" element={<ProtectedRoute exigirOnboarding><Configuracoes /></ProtectedRoute>} />
          <Route path="/planos" element={<ProtectedRoute exigirOnboarding><Planos /></ProtectedRoute>} />
        </Routes>
      </div>

      {!telaDeAuth && !telaOnboarding && sessao && <InstallApp />}

      {!telaDeAuth && !telaOnboarding && sessao && (
        <nav className="mobile-nav" aria-label="Navegação principal">
          <NavLink to="/app" className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="mobile-nav-icon" aria-hidden="true">⌂</span>
            <span>Campo</span>
          </NavLink>
          <NavLink to="/dashboard" className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="mobile-nav-icon" aria-hidden="true">▥</span>
            <span>Gestão</span>
          </NavLink>
          <NavLink to="/planos" className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="mobile-nav-icon" aria-hidden="true">◇</span>
            <span>Plano</span>
          </NavLink>
          <NavLink to="/configuracoes" className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="mobile-nav-icon" aria-hidden="true">⚙</span>
            <span>Config</span>
          </NavLink>
        </nav>
      )}
    </div>
  );
}
