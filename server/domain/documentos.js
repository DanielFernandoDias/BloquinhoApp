import { validacao } from '../errors.js';

export function normalizarDocumento(valor) { return String(valor ?? '').toUpperCase().replace(/[^0-9A-Z]/g, ''); }

export function validarCpf(valor) {
  const cpf=normalizarDocumento(valor);
  if(!/^\d{11}$/.test(cpf)||/^(\d)\1{10}$/.test(cpf)) return false;
  const digito=(base,pesos)=>{const resto=base.split('').reduce((s,c,i)=>s+Number(c)*pesos[i],0)%11;return resto<2?0:11-resto;};
  return Number(cpf[9])===digito(cpf.slice(0,9),[10,9,8,7,6,5,4,3,2])&&Number(cpf[10])===digito(cpf.slice(0,10),[11,10,9,8,7,6,5,4,3,2]);
}

function valorCnpj(caractere) { return caractere.charCodeAt(0)-48; }
function dvCnpj(base,pesos) { const resto=base.split('').reduce((s,c,i)=>s+valorCnpj(c)*pesos[i],0)%11; return resto<2?0:11-resto; }
export function validarCnpj(valor) {
  const cnpj=normalizarDocumento(valor);
  if(!/^[0-9A-Z]{12}\d{2}$/.test(cnpj)||/^(.)\1{13}$/.test(cnpj)) return false;
  const primeiro=dvCnpj(cnpj.slice(0,12),[5,4,3,2,9,8,7,6,5,4,3,2]);
  const segundo=dvCnpj(`${cnpj.slice(0,12)}${primeiro}`,[6,5,4,3,2,9,8,7,6,5,4,3,2]);
  return Number(cnpj[12])===primeiro&&Number(cnpj[13])===segundo;
}

export function validarDocumentoCliente(tipoPessoa, documento) {
  const normalizado=normalizarDocumento(documento);
  if(!normalizado) return '';
  if(tipoPessoa==='FISICA'&&!validarCpf(normalizado)) throw validacao('Informe um CPF válido.');
  if(tipoPessoa==='JURIDICA'&&!validarCnpj(normalizado)) throw validacao('Informe um CNPJ válido.');
  if(!tipoPessoa) throw validacao('Informe o tipo de pessoa para usar documento.');
  return normalizado;
}
