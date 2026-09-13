import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/remote-store.js';
import { formatDataHora } from '../lib/format.js';
import { auth } from '../lib/auth-api.js';
import bloquinho from '../assets/Bloquinho.png';

function carregarImagem(url) {
  return new Promise((resolve, reject) => {
    const imagem = new Image();
    imagem.onload = () => resolve(imagem);
    imagem.onerror = () => reject(new Error('Não foi possível ler esta imagem.'));
    imagem.src = url;
  });
}

async function prepararImagemPerfil(arquivo) {
  if (!arquivo.type.startsWith('image/')) throw new Error('Selecione um arquivo de imagem válido.');
  if (arquivo.size > 5 * 1024 * 1024) throw new Error('A imagem deve ter no máximo 5 MB.');
  const url = URL.createObjectURL(arquivo);
  try {
    const imagem = await carregarImagem(url);
    const limite = 512;
    const escala = Math.min(1, limite / Math.max(imagem.naturalWidth, imagem.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(imagem.naturalWidth * escala));
    canvas.height = Math.max(1, Math.round(imagem.naturalHeight * escala));
    canvas.getContext('2d').drawImage(imagem, 0, 0, canvas.width, canvas.height);
    const resultado = canvas.toDataURL('image/webp', 0.84);
    if (resultado.length > 750000) throw new Error('A imagem ficou muito grande. Escolha uma imagem mais simples ou menor.');
    return resultado;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const secoes = {
  BACKUP: { titulo: 'Backup e recuperação', rota: '/configuracoes/backup' },
  DADOS: { titulo: 'Atualizar seus dados', rota: '/configuracoes/dados' },
  FEEDBACK: { titulo: 'Mensagem de feedback', rota: '/configuracoes/feedback' },
  GARANTIA: { titulo: 'Termo de garantia', rota: '/configuracoes/garantia' },
};

export default function Configuracoes({ secaoAtiva = null }) {
  const [dados, setDados] = useState(db.getPrestador());
  const [aviso, setAviso] = useState('');
  const [backupPendente, setBackupPendente] = useState(null);
  const inputArquivo = useRef(null);
  const inputImagem = useRef(null);
  const navigate = useNavigate();
  const diagnostico = db.diagnosticoPersistencia();

  useEffect(() => {
    if (!aviso) return undefined;
    const timer = setTimeout(() => setAviso(''), 5000);
    return () => clearTimeout(timer);
  }, [aviso]);

  useEffect(()=>{db.inicializar().then(()=>setDados(db.getPrestador())).catch(e=>setAviso(e.message));return db.subscribe(()=>setDados(db.getPrestador()));},[]);

  function campo(key, valor) { setDados((d) => ({ ...d, [key]: valor })); }
  async function salvar(secaoSalva) { try{await db.salvarPrestador(dados);setAviso(`${secaoSalva} salvo.`);}catch(err){setAviso(err.message);} }
  async function exportar() {
    try {
      const conteudo = await db.exportarBackup();
      const blob = new Blob([conteudo], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `bloquinho-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      setAviso('Backup baixado. Guarde o arquivo fora deste aparelho.');
    } catch (err) { setAviso(err.message); }
  }
  async function escolherArquivo(event) {
    const arquivo = event.target.files?.[0];
    if (!arquivo) return;
    try {
      const conteudo = await arquivo.text();
      const preview = await db.inspecionarBackup(conteudo);
      setBackupPendente({ preview, resumo:preview.resumo, nome: arquivo.name }); setAviso('');
    } catch (err) { setBackupPendente(null); setAviso(err.message); }
    event.target.value = '';
  }
  async function restaurar() {
    if (!backupPendente) return;
    const r = backupPendente.resumo;
    const detalhes = `${r.clientes} cliente(s), ${r.ordens} OS, ${r.pecas} peça(s), ${r.recebimentos} recebimento(s) e ${r.despesas} despesa(s)`;
    if(r.inconsistencias?.length){setAviso('A importação possui conflitos que precisam ser resolvidos.');return;}
    const empresaId=auth.getSessao()?.empresaAtivaId;
    if (!window.confirm(`Importar “${backupPendente.nome}” (${detalhes}) para ${r.destino.nome}? Os dados existentes não serão apagados.`)) return;
    try {
      await db.restaurarBackup(backupPendente.preview,empresaId); setDados(db.getPrestador()); setBackupPendente(null); setAviso('Backup importado e validado com sucesso.');
    } catch (err) { setAviso(err.message); }
  }
  async function escolherImagem(event) {
    const arquivo = event.target.files?.[0];
    if (!arquivo) return;
    try {
      const imagemPerfil = await prepararImagemPerfil(arquivo);
      await db.salvarPrestador({ imagemPerfil });
      setDados((atual) => ({ ...atual, imagemPerfil }));
      setAviso('Imagem do perfil atualizada.');
    } catch (err) { setAviso(err.message); }
    event.target.value = '';
  }
  async function removerImagem() {
    try { await db.salvarPrestador({ imagemPerfil: '' });setDados((atual) => ({ ...atual, imagemPerfil: '' }));setAviso('Imagem do perfil removida.'); }
    catch(err){setAviso(err.message);}
  }
  async function sair() {
    try { await auth.logout(); } finally { navigate('/login'); }
  }

  return (
    <div className="content settings-page">
      <div className="page-heading"><div><span className="eyebrow">PERFIL</span><h1>{secaoAtiva ? secoes[secaoAtiva].titulo : 'Perfil e configurações'}</h1></div></div>
      {!secaoAtiva && <nav className="settings-menu" aria-label="Seções de perfil">{Object.entries(secoes).map(([id, secao]) => <button key={id} type="button" onClick={() => navigate(secao.rota)}>{secao.titulo}</button>)}</nav>}
      {secaoAtiva && <button type="button" className="settings-back" onClick={() => navigate('/configuracoes')}>← Voltar para Perfil e configurações</button>}

      {secaoAtiva === 'DADOS' && <>
      <section className="card profile-editor">
        <img className="profile-preview" src={dados.imagemPerfil || bloquinho} alt={dados.nome ? `Imagem de ${dados.nome}` : 'Imagem do perfil'} />
        <div><h2>Imagem da empresa</h2><p>Esta imagem aparece no botão de perfil. Ela é reduzida antes de ser salva para ocupar menos espaço.</p><div className="profile-actions"><button className="btn btn-primary" onClick={() => inputImagem.current?.click()}>{dados.imagemPerfil ? 'Trocar imagem' : 'Adicionar imagem'}</button>{dados.imagemPerfil && <button className="btn" onClick={removerImagem}>Remover</button>}</div></div>
        <input ref={inputImagem} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={escolherImagem} />
      </section>
      </>}

      {secaoAtiva === 'BACKUP' && <>
      <section className="security-warning">
        <strong>Modo online com sessão protegida</strong>
        <p>Os dados operacionais ficam no PostgreSQL e são isolados pela empresa ativa. Continue mantendo backups verificáveis fora do servidor.</p>
        <ul><li>Compartilhamento entre dispositivos: {diagnostico.compartilhadoEntreDispositivos ? 'ativo' : 'não disponível'}</li><li>Autenticação real e isolamento seguro: {diagnostico.autenticacaoReal ? 'ativos' : 'não disponíveis'}</li></ul>
      </section>

      <p className="section-title">Backup e recuperação</p>
      <div className="card backup-card">
        <p>O arquivo inclui clientes, OS, catálogo, garantias, recebimentos, despesas e configurações do prestador. Senhas e sessões não são exportadas.</p>
        <div className="backup-actions"><button className="btn btn-primary" onClick={exportar}>Baixar backup agora</button><button className="btn" onClick={() => inputArquivo.current?.click()}>Selecionar backup para importar</button></div>
        <input ref={inputArquivo} type="file" accept="application/json,.json" hidden onChange={escolherArquivo} />
        {backupPendente && <div className="restore-review"><strong>{backupPendente.nome}</strong><p>{backupPendente.resumo.exportadoEm ? `Exportado em ${formatDataHora(backupPendente.resumo.exportadoEm)}. ` : ''}{backupPendente.resumo.clientes} clientes, {backupPendente.resumo.ordens} OS, {backupPendente.resumo.pecas} peças, {backupPendente.resumo.recebimentos} recebimentos e {backupPendente.resumo.despesas} despesas. Destino: {backupPendente.resumo.destino.nome}.</p>{backupPendente.resumo.inconsistencias?.map((item,i)=><p className="form-error" key={i}>{item.mensagem}</p>)}<button className="btn btn-primary" disabled={backupPendente.resumo.inconsistencias?.length>0} onClick={restaurar}>Confirmar importação</button><button className="btn" onClick={() => setBackupPendente(null)}>Cancelar</button></div>}
      </div>
      </>}

      {secaoAtiva === 'DADOS' && <><p className="section-title">Seus dados</p>
      <p className="section-help">Aparecem no cabeçalho do documento de serviço e garantia.</p>
      <div className="card"><div className="form-grid"><Campo label="Nome / Razão social" valor={dados.nome} onChange={(v) => campo('nome', v)} placeholder="Seu nome ou o da empresa" /><Campo label="CPF ou CNPJ" valor={dados.documento} onChange={(v) => campo('documento', v)} placeholder="000.000.000-00" /><Campo label="Endereço" valor={dados.endereco} onChange={(v) => campo('endereco', v)} placeholder="Bairro / cidade / UF" /><Campo label="Telefone / WhatsApp" valor={dados.telefone} onChange={(v) => campo('telefone', v)} placeholder="(61) 99999-0000" /><Campo label="Chave PIX" valor={dados.chavePix} onChange={(v) => campo('chavePix', v)} placeholder="Telefone, e-mail ou chave aleatória" /></div></div>
      <button className="btn btn-primary btn-block spaced-button" onClick={() => salvar('Seus dados')}>Salvar seus dados</button></>}

      {secaoAtiva === 'FEEDBACK' && <><p className="section-title">Mensagem de feedback</p><p className="section-help">Use <code>{'{cliente}'}</code>, <code>{'{os}'}</code> e <code>{'{servico}'}</code>. O aplicativo abre a conversa; você confirma o envio no WhatsApp.</p><div className="card"><div className="field no-margin"><textarea rows="5" value={dados.mensagemFeedback} onChange={(e) => campo('mensagemFeedback', e.target.value)} /></div></div><button className="btn btn-primary btn-block spaced-button" onClick={() => salvar('Mensagem de feedback')}>Salvar mensagem</button></>}

      {secaoAtiva === 'GARANTIA' && <>
      <p className="section-title">Termo de garantia</p>
      <p className="section-help">Texto existente preservado para sua revisão. Alterações jurídicas são de sua responsabilidade.</p>
      <div className="card"><div className="field no-margin"><textarea rows="7" value={dados.termoGarantia} onChange={(e) => campo('termoGarantia', e.target.value)} /></div></div><button className="btn btn-primary btn-block spaced-button" onClick={() => salvar('Termo de garantia')}>Salvar termo</button></>}
      {aviso && <p className="notice">{aviso}</p>}

      {!secaoAtiva && <section className="subscription-card"><div><span className="eyebrow">MEU PLANO</span><h3>Piloto operacional</h3><p>A cobrança de assinaturas não faz parte deste marco e não limita os cadastros da empresa.</p></div><Link className="btn" to="/planos">Meu Plano</Link></section>}

      {!secaoAtiva && <section className="logout-section"><button className="btn btn-danger btn-block" onClick={sair}>Sair da conta</button></section>}
    </div>
  );
}

function Campo({ label, valor, onChange, placeholder }) {
  return <div className="field"><label>{label}</label><input value={valor} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} /></div>;
}
