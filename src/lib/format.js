export function formatMoeda(valor) {
  return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatData(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

export function formatDataHora(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
  });
}

export function agoraInputSaoPaulo() {
  const partes = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (tipo) => partes.find((p) => p.type === tipo)?.value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

// O Brasil não adota horário de verão desde 2019. Os campos datetime-local
// representam explicitamente a hora operacional de São Paulo (UTC-03:00).
export function inputSaoPauloParaISO(valor) {
  if (!valor) return null;
  return new Date(`${valor}:00-03:00`).toISOString();
}

export function isoParaInputSaoPaulo(iso) {
  if (!iso) return '';
  const partes = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (tipo) => partes.find((p) => p.type === tipo)?.value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export function statusOSLabel(status) {
  return { NOVO: 'Novo', ABERTA: 'Novo', AGENDADO: 'Agendado', EM_ANDAMENTO: 'Em atendimento', AGUARDANDO_PECA: 'Aguardando peça', CONCLUIDA: 'Concluída', CANCELADA: 'Cancelada' }[status] || status;
}

export function statusOSBadgeClass(status) {
  return {
    NOVO: 'badge-accent',
    ABERTA: 'badge-accent',
    AGENDADO: 'badge-accent',
    EM_ANDAMENTO: 'badge-warning',
    AGUARDANDO_PECA: 'badge-warning',
    CONCLUIDA: 'badge-success',
    CANCELADA: 'badge-danger',
  }[status];
}

export function garantiaUrgenciaClass(diasRestantes) {
  if (diasRestantes <= 3) return 'badge-danger';
  if (diasRestantes <= 7) return 'badge-warning';
  return 'badge-accent';
}

export function statusPagamentoLabel(status) {
  return { PENDENTE: 'Pendente', PARCIAL: 'Parcial', PAGO: 'Pago' }[status] || status;
}

export function unidadeLabel(unidade) {
  return { UNIDADE: 'un.', METRO: 'm', QUILOGRAMA: 'kg' }[unidade] || unidade;
}
