import { jsPDF } from 'jspdf';
import { formatMoeda, formatData } from './format.js';
import { arredondarMoeda, calcularTotalItens } from './store.js';

// Gera o PDF do documento de garantia para uma OS concluída.
// Retorna { doc, blob, file, fileName } — `doc` só é útil se quiser doc.save() direto.
export function gerarDocumentoGarantia({ prestador, cliente, ordem, garantia }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margem = 15;
  let y = 18;
  const larguraUtil = 210 - margem * 2;

  function linha(alturaExtra = 6) {
    y += alturaExtra;
  }

  function tituloSecao(texto) {
    linha(4);
    doc.setFillColor(230, 230, 230);
    doc.rect(margem, y - 4.5, larguraUtil, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(texto, margem + 2, y);
    linha(6);
    doc.setFont('helvetica', 'normal');
  }

  function campo(label, valor) {
    if (!valor) return;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(`${label}:`, margem, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(valor), margem + 32, y);
    linha();
  }

  // Cabeçalho — dados do prestador
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(prestador.nome || 'Prestador de serviço', margem, y);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  const infoPrestador = [prestador.documento && `CPF/CNPJ: ${prestador.documento}`, prestador.endereco, prestador.telefone]
    .filter(Boolean)
    .join(' | ');
  if (infoPrestador) {
    linha(5);
    doc.text(infoPrestador, margem, y);
  }
  linha(8);
  doc.setDrawColor(200);
  doc.line(margem, y, margem + larguraUtil, y);
  linha(6);

  campo('Ordem de serviço', ordem.numero);
  campo('Data da conclusão', formatData(ordem.dataConclusao || ordem.dataAbertura));

  tituloSecao('Dados do Cliente');
  campo('Nome', cliente?.nome);
  campo('Endereço', ordem.endereco || cliente?.endereco);
  campo('Telefone', cliente?.telefone);

  if (ordem.equipamento || ordem.marca || ordem.modelo || ordem.numeroSerie || ordem.capacidade) {
    tituloSecao('Equipamento');
    campo('Equipamento', ordem.equipamento);
    campo('Marca', ordem.marca);
    campo('Modelo', ordem.modelo);
    campo('Número de série', ordem.numeroSerie);
    campo('Capacidade / BTU', ordem.capacidade);
  }

  if (ordem.defeitoRelatado || ordem.defeito) {
    tituloSecao('Problema Relatado pelo Cliente');
    doc.setFontSize(9.5);
    doc.text(doc.splitTextToSize(ordem.defeitoRelatado || ordem.defeito, larguraUtil), margem, y);
    linha();
  }

  if (ordem.diagnostico) {
    tituloSecao('Diagnóstico Técnico');
    doc.setFontSize(9.5);
    const diagnostico = doc.splitTextToSize(ordem.diagnostico, larguraUtil);
    doc.text(diagnostico, margem, y);
    linha(diagnostico.length * 4.5 + 2);
  }

  tituloSecao('Serviço Realizado');
  doc.setFontSize(9.5);
  const descricaoServico = ordem.servicoExecutado || ordem.descricao;
  const descLinhas = doc.splitTextToSize(descricaoServico, larguraUtil - 30);
  doc.text(descLinhas, margem, y);
  const valorServico = Number(ordem.valorServico ?? ordem.valor ?? 0);
  doc.text(formatMoeda(valorServico), margem + larguraUtil - 25, y);
  linha(descLinhas.length * 4.5 + 2);

  const itens = Array.isArray(ordem.itens) ? ordem.itens : [];
  const totalPecas = calcularTotalItens(itens);
  const totalPersistido = Number(ordem.valor);
  const valorTotal = Number.isFinite(totalPersistido) ? arredondarMoeda(totalPersistido) : arredondarMoeda(valorServico + totalPecas);
  if (itens.length) {
    tituloSecao('Peças e Materiais');
    doc.setFontSize(9);
    itens.forEach((item) => {
      const descricaoItem = `${item.quantidade} ${item.unidade === 'METRO' ? 'm' : item.unidade === 'QUILOGRAMA' ? 'kg' : 'un.'} × ${item.nome}`;
      doc.text(doc.splitTextToSize(descricaoItem, larguraUtil - 38), margem, y);
      doc.text(formatMoeda(arredondarMoeda(Number(item.quantidade || 0) * Number(item.valorUnitario || 0))), margem + larguraUtil - 30, y, { align: 'right' });
      linha(5);
    });
  }

  doc.setFont('helvetica', 'bold');
  campo('Mão de obra', formatMoeda(valorServico));
  if (itens.length) campo('Peças e materiais', formatMoeda(totalPecas));
  campo('Valor Total', formatMoeda(valorTotal));
  doc.setFont('helvetica', 'normal');

  if (ordem.observacoesMateriais || ordem.observacao) {
    tituloSecao('Observações');
    const observacoes = doc.splitTextToSize([ordem.observacoesMateriais, ordem.observacao].filter(Boolean).join('\n'), larguraUtil);
    doc.setFontSize(9);
    doc.text(observacoes, margem, y);
    linha(observacoes.length * 4.2 + 2);
  }

  if (garantia) {
    tituloSecao('Termo de Garantia');
    campo('Prazo', `${garantia.prazoDias} dias`);
    campo('Início', formatData(garantia.dataInicio));
    campo('Válida até', formatData(garantia.dataVencimento));
    linha(2);

    doc.setFontSize(8.5);
    const termoLinhas = doc.splitTextToSize(prestador.termoGarantia || '', larguraUtil);
    doc.text(termoLinhas, margem, y);
    linha(termoLinhas.length * 4);
  }

  linha(14);
  doc.setFontSize(9.5);
  doc.line(margem, y, margem + 70, y);
  doc.line(margem + larguraUtil - 70, y, margem + larguraUtil, y);
  linha(5);
  doc.text(prestador.nome || 'Prestador', margem, y);
  doc.text(cliente?.nome || 'Cliente', margem + larguraUtil - 70, y);

  const blob = doc.output('blob');
  const fileName = `${ordem.numero || 'ordem-servico'}-${(cliente?.nome || 'cliente').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}.pdf`;
  const file = new File([blob], fileName, { type: 'application/pdf' });

  return { doc, blob, file, fileName };
}
