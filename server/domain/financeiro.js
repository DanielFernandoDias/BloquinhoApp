import { validacao } from '../errors.js';

function decimalTexto(valor, campo, casas) {
  if (valor === null || valor === undefined || valor === '') throw validacao(`Informe ${campo}.`);
  const texto = String(valor).trim().replace(',', '.');
  const expressao = casas === 2 ? /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/ : /^(0|[1-9]\d*)(?:\.(\d{1,3}))?$/;
  const correspondencia = texto.match(expressao);
  if (!correspondencia) throw validacao(`${campo} deve ser um número não negativo com até ${casas} casas decimais.`);
  return [texto.split('.')[0], correspondencia[2] || ''];
}

export function paraCentavos(valor, campo = 'o valor', { positivo = false } = {}) {
  const [inteiro, fracao] = decimalTexto(valor, campo, 2);
  const centavos = BigInt(inteiro) * 100n + BigInt(fracao.padEnd(2, '0'));
  if (positivo && centavos === 0n) throw validacao(`${campo} deve ser maior que zero.`);
  if (centavos > BigInt(Number.MAX_SAFE_INTEGER)) throw validacao(`${campo} é maior que o limite permitido.`);
  return centavos;
}

export function paraMilesimos(valor, campo = 'a quantidade') {
  const [inteiro, fracao] = decimalTexto(valor, campo, 3);
  const milesimos = BigInt(inteiro) * 1000n + BigInt(fracao.padEnd(3, '0'));
  if (milesimos <= 0n) throw validacao(`${campo} deve ser maior que zero.`);
  return milesimos;
}

export function subtotalCentavos(quantidadeMilesimos, valorUnitarioCentavos) {
  return (quantidadeMilesimos * valorUnitarioCentavos + 500n) / 1000n;
}

export function deCentavos(valor) {
  return Number(BigInt(valor)) / 100;
}

export function deMilesimos(valor) {
  return Number(valor);
}

export function milesimosParaDecimal(valor) {
  const milesimos = BigInt(valor);
  const inteiro = milesimos / 1000n;
  const fracao = String(milesimos % 1000n).padStart(3, '0');
  return `${inteiro}.${fracao}`;
}

export function somarCentavos(valores) {
  return valores.reduce((soma, valor) => soma + BigInt(valor), 0n);
}
