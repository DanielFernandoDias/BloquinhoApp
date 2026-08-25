import { Navigate } from 'react-router-dom';
import { auth } from '../lib/auth.js';
import { assinatura } from '../lib/subscription.js';

export default function ProtectedRoute({ children, exigirOnboarding = false }) {
  const sessao = auth.getSessao();
  if (!sessao) return <Navigate to="/login" replace />;
  if (exigirOnboarding && !assinatura.get().onboardingConcluido) return <Navigate to="/onboarding" replace />;
  return children;
}
