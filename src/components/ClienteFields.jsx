import { useRef, useState } from 'react';
import { aplicarCepSemSobrescrever, cepNumerico, consultarCep } from '../lib/viacep.js';

export const clienteVazio={nome:'',telefone:'',tipoPessoa:'FISICA',documento:'',cep:'',logradouro:'',numero:'',complemento:'',bairro:'',cidade:'',uf:'',endereco:''};

export function enderecoCliente(cliente={}) { return [cliente.logradouro,cliente.numero,cliente.complemento,cliente.bairro,cliente.cidade,cliente.uf,cliente.cep].filter(Boolean).join(', ') || cliente.endereco || ''; }

export default function ClienteFields({ dados, onChange, autoFocus=false }) {
  const [mensagemCep,setMensagemCep]=useState(''); const consultaAtual=useRef(0); const dadosAtuais=useRef(dados); dadosAtuais.current=dados;
  const campo=(nome,valor)=>onChange({...dados,[nome]:valor});
  async function buscarCep(){
    const cep=cepNumerico(dados.cep); campo('cep',cep); if(cep.length!==8){setMensagemCep('Informe os oito dígitos do CEP.');return;}
    const id=++consultaAtual.current; const inicio={...dados}; setMensagemCep('Consultando CEP…');
    try { const retorno=await consultarCep(cep); if(id!==consultaAtual.current)return; onChange(aplicarCepSemSobrescrever(dadosAtuais.current,inicio,retorno));setMensagemCep('Endereço preenchido. Você pode editar os campos.'); }
    catch(erro){if(id===consultaAtual.current)setMensagemCep(erro.message);}
  }
  return <>
    <div className="field"><label>Nome / razão social</label><input autoFocus={autoFocus} required value={dados.nome} onChange={e=>campo('nome',e.target.value)} /></div>
    <div className="form-grid"><div className="field"><label>Tipo de pessoa</label><select value={dados.tipoPessoa || ''} onChange={e=>campo('tipoPessoa',e.target.value || null)}><option value="">Não informado</option><option value="FISICA">Pessoa física</option><option value="JURIDICA">Pessoa jurídica</option></select></div><div className="field"><label>{dados.tipoPessoa==='JURIDICA'?'CNPJ':'CPF'} <span>opcional</span></label><input value={dados.documento} onChange={e=>campo('documento',e.target.value)} /></div></div>
    <div className="field"><label>Telefone / WhatsApp</label><input value={dados.telefone} onChange={e=>campo('telefone',e.target.value)} /></div>
    <div className="form-grid"><div className="field"><label>CEP</label><input inputMode="numeric" value={dados.cep} onChange={e=>campo('cep',e.target.value)} onBlur={buscarCep} placeholder="00000-000" /></div><div className="field"><label>UF <span>obrigatório</span></label><input required maxLength="2" value={dados.uf} onChange={e=>campo('uf',e.target.value.toUpperCase())} /></div></div>
    {mensagemCep&&<p className="form-help" role="status">{mensagemCep}</p>}
    <div className="field"><label>Logradouro</label><input value={dados.logradouro} onChange={e=>campo('logradouro',e.target.value)} /></div>
    <div className="form-grid"><div className="field"><label>Número</label><input value={dados.numero} onChange={e=>campo('numero',e.target.value)} /></div><div className="field"><label>Complemento</label><input value={dados.complemento} onChange={e=>campo('complemento',e.target.value)} /></div></div>
    <div className="form-grid"><div className="field"><label>Bairro</label><input value={dados.bairro} onChange={e=>campo('bairro',e.target.value)} /></div><div className="field"><label>Cidade <span>obrigatório</span></label><input required value={dados.cidade} onChange={e=>campo('cidade',e.target.value)} /></div></div>
  </>;
}
