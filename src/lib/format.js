export function formatMoeda(valor) {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatData(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR');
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
