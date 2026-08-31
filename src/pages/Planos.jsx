import { assinatura } from '../lib/subscription.js';
import { useState } from 'react';

export default function Planos() {
  const [situacao, setSituacao] = useState(() => assinatura.situacao());
  const [aviso, setAviso] = useState('');
  function escolher(plano) {
    if (plano === 'profissional' && !window.confirm('Esta versão ainda não possui cobrança nem validação de assinatura. Selecionar “Profissional” apenas remove os limites simulados neste navegador. Confirmar essa configuração local?')) return;
    assinatura.escolherPlano(plano);
    setSituacao(assinatura.situacao());
    setAviso(plano === 'profissional' ? 'Plano Profissional selecionado. Conecte o checkout para concluir a cobrança.' : 'Você voltou para o teste grátis.');
  }
  return <main className="content planos-page">
    <section className="plan-hero"><span className="eyebrow">ASSINATURA</span><h1>Seu negócio não para. Sua gestão também não.</h1><p>{situacao.plano === 'trial' ? `Você tem ${situacao.diasRestantes} dias de teste grátis restantes.` : 'Você está no plano Profissional.'}</p></section>
    {aviso && <p className="notice">{aviso}</p>}
    <section className="plans-grid">
      <article className={`plan-card ${situacao.plano === 'trial' ? 'selected' : ''}`}><h2>Teste grátis</h2><p className="plan-price">R$ 0 <small>por 14 dias</small></p><p>Para conhecer o Bloquinho sem compromisso.</p><ul><li>Até 30 OS</li><li>Até 50 clientes</li><li>Garantias e documentos</li></ul><button className="btn btn-block" onClick={() => escolher('trial')}>{situacao.plano === 'trial' ? 'Plano atual' : 'Usar teste'}</button></article>
      <article className={`plan-card featured ${situacao.plano === 'profissional' ? 'selected' : ''}`}><span className="plan-tag">MAIS ESCOLHIDO</span><h2>Profissional</h2><p className="plan-price">R$ 79,9 <small>/ mês</small></p><p>Para quem quer organizar e crescer.</p><ul><li>OS e clientes ilimitados</li><li>Dashboard e garantias</li><li>Documentos para WhatsApp</li><li>Suporte prioritário</li></ul><button className="btn btn-primary btn-block" onClick={() => escolher('profissional')}>{situacao.plano === 'profissional' ? 'Plano atual' : 'Escolher Profissional'}</button></article>
    </section>
    <p className="billing-disclaimer">A configuração é local e simulada: não contrata nem cobra um plano. O modo Profissional apenas remove os limites neste navegador. A configuração definitiva do piloto e qualquer cobrança dependem de aprovação e de um backend real.</p>
  </main>;
}
