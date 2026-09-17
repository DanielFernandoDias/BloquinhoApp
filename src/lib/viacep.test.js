import test from 'node:test';
import assert from 'node:assert/strict';
import { aplicarCepSemSobrescrever, cepNumerico, consultarCep, limparCacheCep } from './viacep.js';

test('ViaCEP consulta somente CEP válido e trata inexistente e falha de rede', async () => {
  limparCacheCep(); assert.equal(cepNumerico('01001-000'), '01001000');
  await assert.rejects(consultarCep('01001'), /oito dígitos/);
  const endereco=await consultarCep('01001000',{fetchImpl:async()=>({ok:true,json:async()=>({logradouro:'Praça da Sé',bairro:'Sé',localidade:'São Paulo',uf:'SP'})})});
  assert.deepEqual(endereco,{cep:'01001000',logradouro:'Praça da Sé',complemento:'',bairro:'Sé',cidade:'São Paulo',uf:'SP'});
  limparCacheCep(); await assert.rejects(consultarCep('99999999',{fetchImpl:async()=>({ok:true,json:async()=>({erro:true})})}),/não encontrado/);
  await assert.rejects(consultarCep('01001000',{fetchImpl:async()=>{throw new Error('offline');}}),/Não foi possível/);
  await assert.rejects(consultarCep('01001000',{timeoutMs:5,fetchImpl:async(_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('abortado'))))}),/Não foi possível/);
  assert.deepEqual(aplicarCepSemSobrescrever({cep:'01001000',logradouro:'Rua editada',cidade:'',uf:''},{cep:'01001000',logradouro:'',cidade:'',uf:''},{cep:'01001000',logradouro:'Praça da Sé',complemento:'',bairro:'Sé',cidade:'São Paulo',uf:'SP'}),{cep:'01001000',logradouro:'Rua editada',complemento:'',bairro:'Sé',cidade:'São Paulo',uf:'SP'});
});
