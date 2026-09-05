import { Navigate, useLocation } from 'react-router-dom';
import { auth } from '../lib/auth-api.js';

export default function ProtectedRoute({ children, exigirOnboarding = false, exigirAdmin = false }) {
  const sessao = auth.getSessao();
  const location = useLocation();
  if (!sessao) return <Navigate to="/login" replace />;
  if (sessao.mfaPendente && !location.pathname.startsWith('/mfa')) return <Navigate to="/mfa" replace />;
  if (exigirAdmin && !sessao.acessoAdmin) return <Navigate to="/mfa" replace />;
  if (exigirOnboarding && !sessao.empresaAtivaId) return <Navigate to="/selecionar-empresa" replace />;
  return children;
}
