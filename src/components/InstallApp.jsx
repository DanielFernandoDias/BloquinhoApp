import { useEffect, useState } from 'react';

function estaNoIOS() { return /iphone|ipad|ipod/i.test(window.navigator.userAgent); }
function estaNoAndroid() { return /android/i.test(window.navigator.userAgent); }
function jaInstalado() { return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true; }

// O evento pode chegar enquanto a sessão ainda é inicializada. Mantemos apenas
// o objeto do navegador em memória até o componente visual poder utilizá-lo.
let eventoInstalacaoPendente = null;
if (typeof window !== 'undefined' && !window.__bloquinhoInstallListener) {
  window.__bloquinhoInstallListener = true;
  window.addEventListener('beforeinstallprompt', (evento) => { evento.preventDefault(); eventoInstalacaoPendente = evento; });
}

export default function InstallApp({ visivel = true }) {
  const [eventoInstalacao, setEventoInstalacao] = useState(() => eventoInstalacaoPendente);
  const [instalado, setInstalado] = useState(() => jaInstalado());
  const [fechado, setFechado] = useState(() => window.sessionStorage?.getItem('bloquinho-install-dismissed') === 'true');

  useEffect(() => {
    const prontoParaInstalar = (evento) => { evento.preventDefault(); eventoInstalacaoPendente = evento; setEventoInstalacao(evento); };
    const instaladoComSucesso = () => { setInstalado(true); setEventoInstalacao(null); };
    window.addEventListener('beforeinstallprompt', prontoParaInstalar);
    window.addEventListener('appinstalled', instaladoComSucesso);
    return () => { window.removeEventListener('beforeinstallprompt', prontoParaInstalar); window.removeEventListener('appinstalled', instaladoComSucesso); };
  }, []);

  async function instalar() {
    if (!eventoInstalacao) return;
    await eventoInstalacao.prompt();
    const escolha = await eventoInstalacao.userChoice;
    if (escolha.outcome === 'accepted') setInstalado(true);
    setEventoInstalacao(null);
  }
  function fechar() { window.sessionStorage?.setItem('bloquinho-install-dismissed', 'true'); setFechado(true); }
  if (!visivel || instalado || fechado) return null;

  const texto = eventoInstalacao
    ? 'Acesse o Bloquinho rapidamente pela tela inicial.'
    : estaNoIOS()
      ? 'No Safari: toque em Compartilhar e depois em “Adicionar à Tela de Início”.'
      : estaNoAndroid()
        ? 'No Chrome: abra o menu ⋮ e escolha “Instalar aplicativo” ou “Adicionar à tela inicial”.'
        : 'Use o menu do navegador para instalar o aplicativo quando essa opção estiver disponível.';

  return <aside className="install-prompt" aria-label="Instalar aplicativo" aria-live="polite">
    <div className="install-prompt-icon">B</div>
    <div><strong>Instale o Bloquinho</strong><p>{texto}</p><small>Os dados continuam dependendo de conexão; o app não promete uso offline.</small></div>
    {eventoInstalacao && <button className="btn btn-primary" onClick={instalar}>Instalar</button>}
    <button className="install-close" onClick={fechar} aria-label="Fechar aviso">×</button>
  </aside>;
}
