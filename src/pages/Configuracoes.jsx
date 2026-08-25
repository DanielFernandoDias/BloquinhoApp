import { useState, useEffect } from 'react';
import { db } from '../lib/store.js';
import { Link } from 'react-router-dom';
import { assinatura } from '../lib/subscription.js';

export default function Configuracoes() {
  const [dados, setDados] = useState(db.getPrestador());
  const [salvo, setSalvo] = useState(false);

  useEffect(() => {
    if (!salvo) return;
    const t = setTimeout(() => setSalvo(false), 2000);
    return () => clearTimeout(t);
  }, [salvo]);

  function campo(key, valor) {
    setDados((d) => ({ ...d, [key]: valor }));
  }

  function salvar() {
    db.salvarPrestador(dados);
    setSalvo(true);
  }

  return (
    <div className="content">
      <p className="section-title" style={{ marginTop: 0 }}>Seus dados</p>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: -6 }}>
        Aparecem no cabeçalho do documento de garantia enviado ao cliente.
      </p>

      <div className="card">
        <div className="field">
          <label>Nome / Razão social</label>
          <input value={dados.nome} onChange={(e) => campo('nome', e.target.value)} placeholder="Seu nome ou o da empresa" />
        </div>
        <div className="field">
          <label>CPF ou CNPJ</label>
          <input value={dados.documento} onChange={(e) => campo('documento', e.target.value)} placeholder="000.000.000-00" />
        </div>
        <div className="field">
          <label>Endereço</label>
          <input value={dados.endereco} onChange={(e) => campo('endereco', e.target.value)} placeholder="Bairro / cidade / UF" />
        </div>
        <div className="field">
          <label>Telefone / WhatsApp</label>
          <input value={dados.telefone} onChange={(e) => campo('telefone', e.target.value)} placeholder="(61) 99999-0000" />
        </div>
        <div className="field">
          <label>Chave PIX</label>
          <input value={dados.chavePix} onChange={(e) => campo('chavePix', e.target.value)} placeholder="Telefone, e-mail ou chave aleatória" />
        </div>
      </div>

      <p className="section-title">Mensagem de feedback</p>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: -6 }}>
        Enviada junto com o documento ao concluir uma OS com garantia. Use <code>{'{cliente}'}</code> para o primeiro nome dele entrar automaticamente.
      </p>
      <div className="card">
        <div className="field" style={{ marginBottom: 0 }}>
          <textarea
            rows={4}
            style={{ width: '100%', padding: 10, borderRadius: 'var(--radius)', border: '0.5px solid var(--border)' }}
            value={dados.mensagemFeedback}
            onChange={(e) => campo('mensagemFeedback', e.target.value)}
          />
        </div>
      </div>

      <p className="section-title">Termo de garantia</p>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: -6 }}>
        Texto impresso no documento, abaixo dos dados da garantia.
      </p>
      <div className="card">
        <div className="field" style={{ marginBottom: 0 }}>
          <textarea
            rows={6}
            style={{ width: '100%', padding: 10, borderRadius: 'var(--radius)', border: '0.5px solid var(--border)' }}
            value={dados.termoGarantia}
            onChange={(e) => campo('termoGarantia', e.target.value)}
          />
        </div>
      </div>

      <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} onClick={salvar}>
        {salvo ? 'Salvo ✓' : 'Salvar'}
      </button>

      <section className="subscription-card">
        <div><span className="eyebrow">SEU PLANO</span><h3>{assinatura.situacao().planoInfo.nome}</h3><p>{assinatura.situacao().plano === 'trial' ? `${assinatura.situacao().diasRestantes} dias de teste restantes` : 'Assinatura ativa'}</p></div>
        <Link className="btn" to="/planos">Gerenciar</Link>
      </section>
    </div>
  );
}
