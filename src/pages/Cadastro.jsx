import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { auth } from '../lib/auth.js';
import { db } from '../lib/store.js';

export default function Cadastro() {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const navigate = useNavigate();

  function cadastrar(e) {
    e.preventDefault();
    if (!nome.trim() || !email.trim() || senha.length < 4) {
      setErro('Preencha nome, e-mail e uma senha com pelo menos 4 caracteres.');
      return;
    }
    try {
      auth.cadastrar({ nome, email, senha });
      db.salvarPrestador({ nome }); // pré-preenche o nome na tela de Configurações
      navigate('/onboarding');
    } catch (err) {
      setErro(err.message);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-intro"><span className="eyebrow">COMECE AGORA</span><h1>Organize sua operação em poucos minutos.</h1><p>Teste o Bloquinho por 14 dias. Sem cartão e sem compromisso.</p></div>
      <div className="auth-card">
      <p className="section-title">Criar sua conta</p>
      <form onSubmit={cadastrar} className="card">
        <div className="field">
          <label>Nome</label>
          <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Seu nome" required />
        </div>
        <div className="field">
          <label>E-mail</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" required />
        </div>
        <div className="field" style={{ marginBottom: 4 }}>
          <label>Senha</label>
          <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
        </div>
        {erro && <p style={{ color: 'var(--danger-text)', fontSize: 13 }}>{erro}</p>}
        <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} type="submit">Criar conta</button>
      </form>

      <p className="auth-switch">
        Já tem conta? <Link to="/login">Entrar</Link>
      </p>
      </div>
    </div>
  );
}
