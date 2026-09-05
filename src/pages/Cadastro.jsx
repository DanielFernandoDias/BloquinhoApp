import { Link } from 'react-router-dom';

export default function Cadastro() {
  return (
    <div className="auth-page">
      <div className="auth-intro"><span className="eyebrow">COMECE AGORA</span><h1>Organize sua operação em poucos minutos.</h1><p>Teste o Bloquinho por 14 dias. Sem cartão e sem compromisso.</p></div>
      <div className="auth-card">
      <p className="section-title">Cadastro por convite</p>
      <div className="card"><p>O piloto não possui cadastro público. O administrador cria a empresa e envia um convite ao responsável por e-mail.</p><Link className="btn btn-primary btn-block" to="/ativar">Já tenho um convite</Link></div>

      <p className="auth-switch">
        Já tem conta? <Link to="/login">Entrar</Link>
      </p>
      </div>
    </div>
  );
}
