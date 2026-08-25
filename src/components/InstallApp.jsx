import { useEffect, useState } from 'react';

function estaNoIOS() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

function jaInstalado() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export default function InstallApp() {
  const [eventoInstalacao, setEventoInstalacao] = useState(null);
  const [instalado, setInstalado] = useState(() => jaInstalado());
  const [fechado, setFechado] = useState(() => sessionStorage.getItem('bloquinho-install-dismissed') === 'true');

  useEffect(() => {
    function prontoParaInstalar(evento) {
      evento.preventDefault();
      setEventoInstalacao(evento);
    }
    function instaladoComSucesso() {
      setInstalado(true);
      setEventoInstalacao(null);
    }
    window.addEventListener('beforeinstallprompt', prontoParaInstalar);
    window.addEventListener('appinstalled', instaladoComSucesso);
    return () => {
      window.removeEventListener('beforeinstallprompt', prontoParaInstalar);
      window.removeEventListener('appinstalled', instaladoComSucesso);
    };
  }, []);

  async function instalar() {
    if (!eventoInstalacao) return;
    await eventoInstalacao.prompt();
    const escolha = await eventoInstalacao.userChoice;
    if (escolha.outcome === 'accepted') setInstalado(true);
    setEventoInstalacao(null);
  }

  function fechar() {
    sessionStorage.setItem('bloquinho-install-dismissed', 'true');
    setFechado(true);
  }

  if (instalado || fechado) return null;

  const texto = eventoInstalacao
    ? 'Acesse mais rápido direto pela tela inicial.'
    : estaNoIOS()
      ? 'No Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”.'
      : 'No menu do navegador, escolha “Instalar aplicativo” ou “Adicionar à tela inicial”.';

  return (
    <aside className="install-prompt" aria-label="Instalar aplicativo">
      <div className="install-prompt-icon">B</div>
      <div>
        <strong>Instale o Bloquinho</strong>
        <p>{texto}</p>
      </div>
      {eventoInstalacao && <button className="btn btn-primary" onClick={instalar}>Instalar</button>}
      <button className="install-close" onClick={fechar} aria-label="Fechar aviso">×</button>
    </aside>
  );
}
