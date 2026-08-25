// Monta o texto da mensagem de feedback, trocando {cliente} pelo nome real
export function montarMensagem(template, cliente) {
  return (template || '').replace('{cliente}', cliente?.nome?.split(' ')[0] || 'cliente');
}

// Limpa o telefone e garante o formato esperado pelo wa.me (código do país + DDD + número)
export function telefoneParaWhatsApp(telefone) {
  const digitos = (telefone || '').replace(/\D/g, '');
  if (!digitos) return null;
  // Se não vier com código do país, assume Brasil (55)
  return digitos.startsWith('55') ? digitos : `55${digitos}`;
}

function baixarArquivo(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Baixa o PDF e abre o WhatsApp já na conversa do cliente, com a mensagem pronta.
// O anexo do PDF na conversa é manual — o link wa.me não permite anexar arquivo
// automaticamente, é uma limitação do próprio WhatsApp (não do app).
// Retorna 'aberto' | 'sem-telefone' (documento foi baixado, mas não há telefone
// cadastrado pra esse cliente, então o WhatsApp abre sem contato definido).
export function baixarEAbrirWhatsApp({ file, mensagem, telefone }) {
  baixarArquivo(file);

  const numero = telefoneParaWhatsApp(telefone);
  const base = numero ? `https://wa.me/${numero}` : 'https://wa.me/';
  window.open(`${base}?text=${encodeURIComponent(mensagem)}`, '_blank');

  return numero ? 'aberto' : 'sem-telefone';
}
