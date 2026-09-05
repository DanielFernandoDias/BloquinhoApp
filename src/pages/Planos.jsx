export default function Planos() {
  return <main className="content planos-page">
    <section className="plan-hero"><span className="eyebrow">MEU PLANO</span><h1>Piloto operacional</h1><p>O Bloquinho está configurado para validação do MVP com a empresa convidada.</p></section>
    <section className="plans-grid">
      <article className="plan-card featured selected"><span className="plan-tag">PLANO ATUAL</span><h2>Piloto operacional</h2><p>Disponível para a empresa ativada por convite durante a validação local.</p><ul><li>Ordens de serviço e clientes</li><li>Recebimentos, despesas e garantias</li><li>Documentos para WhatsApp</li><li>Dados isolados por empresa</li></ul></article>
    </section>
    <p className="billing-disclaimer">Cobrança, checkout e gestão comercial de assinaturas não foram implementados neste marco. Esta tela não contrata, altera nem cancela planos.</p>
  </main>;
}
