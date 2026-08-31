export function montarMensagem(template, cliente, ordem) {
  return (template || '')
    .replaceAll('{cliente}', cliente?.nome?.split(' ')[0] || 'cliente')
    .replaceAll('{os}', ordem?.numero || 'da sua ordem de serviço')
    .replaceAll('{servico}', ordem?.descricao || 'realizado');
}

export function telefoneParaWhatsApp(telefone) {
  const digitos = (telefone || '').replace(/\D/g, '');
  let nacional;

  // Com 10 ou 11 dígitos, os dois primeiros sempre são o DDD. Isso evita
  // interpretar um telefone do DDD 55 como se o 55 fosse o código do país.
  if (digitos.length === 10 || digitos.length === 11) nacional = digitos;
  else if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) nacional = digitos.slice(2);
  else return null;

  const ddd = Number(nacional.slice(0, 2));
  const numero = nacional.slice(2);
  if (ddd < 11 || ddd > 99 || !/^[2-9]\d{7,8}$/.test(numero)) return null;
  return `55${nacional}`;
}

export function baixarArquivo(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function abrirWhatsApp({ mensagem, telefone }) {
  const link = criarLinkWhatsApp({ mensagem, telefone });
  if (!link) return 'sem-telefone';
  const janela = window.open(link, '_blank');
  return janela ? 'aberto' : 'bloqueado';
}

export function criarLinkWhatsApp({ mensagem, telefone }) {
  const numero = telefoneParaWhatsApp(telefone);
  if (!numero) return null;
  const parametros = new URLSearchParams();
  parametros.set('text', String(mensagem || '').normalize('NFC'));
  return `https://wa.me/${numero}?${parametros.toString()}`;
}

// Baixa o PDF e abre o WhatsApp já na conversa do cliente, com a mensagem pronta.
// O anexo do PDF na conversa é manual — o link wa.me não permite anexar arquivo
// automaticamente, é uma limitação do próprio WhatsApp (não do app).
// Retorna 'aberto' | 'sem-telefone' (documento foi baixado, mas não há telefone
// cadastrado pra esse cliente, então o WhatsApp abre sem contato definido).
export function baixarEAbrirWhatsApp({ file, mensagem, telefone }) {
  baixarArquivo(file);
  return abrirWhatsApp({ mensagem, telefone });
}
