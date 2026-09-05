import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../lib/remote-store.js';
import bloquinho from '../assets/Bloquinho.png';

export default function Onboarding() {
  const [dados, setDados] = useState(() => db.getPrestador());
  const [etapa, setEtapa] = useState(1);
  const navigate = useNavigate();
  useEffect(()=>{db.inicializar().then(()=>setDados(db.getPrestador())).catch(e=>window.alert(e.message));},[]);
  const campo = (key, value) => setDados((atual) => ({ ...atual, [key]: value }));

  async function finalizar() {
    try { await db.salvarPrestador(dados); navigate('/app'); }
    catch (erro) { window.alert(erro.message); }
  }

  return (
    <main className="onboarding-page">
    
<div className="brand-lockup"> <img src={bloquinho} alt="Mestre" className="brand-mark" /> <strong>Bloquinho</strong> </div>

      <div className="onboarding-progress"><span className={etapa >= 1 ? 'done' : ''} /><span className={etapa >= 2 ? 'done' : ''} /></div>
      <section className="onboarding-card">
        {etapa === 1 ? <>
          <span className="eyebrow">BOAS-VINDAS</span>
          <h1>Vamos deixar sua operação pronta.</h1>
          <p>Esses dados aparecem na sua garantia e nas mensagens para clientes.</p>
          <div className="field"><label>Nome do negócio</label><input autoFocus value={dados.nome} onChange={(e) => campo('nome', e.target.value)} placeholder="Ex.: Clima Certo Refrigeração" /></div>
          <div className="field"><label>WhatsApp</label><input value={dados.telefone} onChange={(e) => campo('telefone', e.target.value)} placeholder="(11) 99999-9999" /></div>
          <button className="btn btn-primary btn-block" disabled={!dados.nome.trim()} onClick={() => setEtapa(2)}>Continuar</button>
        </> : <>
          <span className="eyebrow">QUASE LÁ</span>
          <h1>Defina sua forma de receber.</h1>
          <p>Você poderá editar tudo depois nas configurações.</p>
          <div className="field"><label>CPF ou CNPJ</label><input value={dados.documento} onChange={(e) => campo('documento', e.target.value)} placeholder="Opcional" /></div>
          <div className="field"><label>Chave PIX</label><input value={dados.chavePix} onChange={(e) => campo('chavePix', e.target.value)} placeholder="Opcional" /></div>
          <button className="btn btn-primary btn-block" onClick={finalizar}>Começar teste grátis</button>
          <button className="text-button" onClick={() => setEtapa(1)}>Voltar</button>
        </>}
      </section>
      <p className="onboarding-note">14 dias grátis · sem cartão de crédito</p>
    </main>
  );
}
