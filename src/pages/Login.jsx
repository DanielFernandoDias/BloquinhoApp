import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { auth } from '../lib/auth.js';

export default function Login() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const navigate = useNavigate();

  function entrar(e) {
    e.preventDefault();
    try {
      auth.login({ email, senha });
      navigate('/app');
    } catch (err) {
      setErro(err.message);
    }
  }

  function entrarComoDemo() {
    auth.entrarComoDemo();
    navigate('/app');
  }

  return (
    <div className="auth-page">
      <div className="auth-intro"><span className="eyebrow">GESTÃO SIMPLES PARA PRESTADORES</span><h1>Seu serviço merece uma gestão à altura.</h1><p>Ordens, clientes, garantias e recebimentos em um só lugar.</p></div>
      <div className="auth-card">
      <p className="section-title">Entrar na sua conta</p>
      <form onSubmit={entrar} className="card">
        <div className="field">
          <label>E-mail</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" required />
        </div>
        <div className="field" style={{ marginBottom: 4 }}>
          <label>Senha</label>
          <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
        </div>
        {erro && <p style={{ color: 'var(--danger-text)', fontSize: 13 }}>{erro}</p>}
        <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} type="submit">Entrar</button>
      </form>

      <button className="btn btn-block" style={{ marginTop: 10 }} onClick={entrarComoDemo}>
        Entrar como conta demo
      </button>

      <p className="auth-switch">
        Ainda não tem conta? <Link to="/cadastro">Criar conta</Link>
      </p>
      </div>
    </div>
  );
}
