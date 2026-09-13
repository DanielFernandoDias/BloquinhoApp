import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { auth } from '../lib/auth-api.js';

export default function Login() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const navigate = useNavigate();

  async function entrar(e) {
    e.preventDefault();
    setEnviando(true);
    try {
      const sessao=await auth.login({ email, senha });
      navigate(sessao.mfaPendente?'/mfa':sessao.empresaAtivaId?'/app':sessao.administradorSistema?'/admin':'/selecionar-empresa');
    } catch (err) {
      setErro(err.message);
    } finally { setEnviando(false); }
  }

  return (
    <div className="auth-page auth-redesign">
      <div className="auth-intro"><div className="login-brand"><span>B</span> Bloquinho</div><span className="eyebrow">GESTÃO PARA QUEM FAZ ACONTECER</span><h1>Seu trabalho organizado. Seu caixa sob controle.</h1><p>Ordens, clientes, garantias e recebimentos em um só lugar.</p><div className="login-preview"><span>Saldo do dia</span><strong>Gestão simples, do campo ao caixa.</strong><i /></div></div>
      <div className="auth-card login-card">
      <p className="section-title">Bem-vindo de volta</p><p className="login-copy">Entre para acompanhar seus serviços e recebimentos.</p>
      <form onSubmit={entrar} className="card">
        <div className="field">
          <label htmlFor="login-email">E-mail</label>
          <input id="login-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" required />
        </div>
        <div className="field" style={{ marginBottom: 4 }}>
          <label htmlFor="login-senha">Senha</label>
          <input id="login-senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
        </div>
        {erro && <p style={{ color: 'var(--danger-text)', fontSize: 13 }}>{erro}</p>}
        <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} type="submit" disabled={enviando}>{enviando?'Entrando…':'Entrar'}</button>
      </form>
      <p className="auth-switch">
        Esqueceu a senha? <Link to="/recuperar-senha">Recuperar acesso</Link>
      </p><p className="auth-switch">
        Recebeu um convite? <Link to="/ativar">Ativar conta</Link>
      </p>
      </div>
    </div>
  );
}
