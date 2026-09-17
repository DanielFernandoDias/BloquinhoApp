const cache=new Map();
export function cepNumerico(valor=''){return String(valor).replace(/\D/g,'').slice(0,8);}
export async function consultarCep(cep,{fetchImpl=fetch,signal,timeoutMs=6000}={}){
  const limpo=cepNumerico(cep); if(limpo.length!==8) throw new Error('Informe os oito dígitos do CEP.');
  if(cache.has(limpo)) return cache.get(limpo);
  const controlador=new AbortController(); const timeout=setTimeout(()=>controlador.abort(),timeoutMs);
  if(signal) signal.addEventListener('abort',()=>controlador.abort(),{once:true});
  let resposta;
  try { resposta=await fetchImpl(`https://viacep.com.br/ws/${limpo}/json/`,{signal:controlador.signal}); } catch { throw new Error('Não foi possível consultar o CEP. Preencha o endereço manualmente.'); } finally { clearTimeout(timeout); }
  if(!resposta.ok) throw new Error('Não foi possível consultar o CEP. Preencha o endereço manualmente.');
  const dados=await resposta.json(); if(dados.erro) throw new Error('CEP não encontrado. Preencha o endereço manualmente.');
  const endereco={cep:limpo,logradouro:dados.logradouro||'',complemento:dados.complemento||'',bairro:dados.bairro||'',cidade:dados.localidade||'',uf:dados.uf||''}; cache.set(limpo,endereco); return endereco;
}
export function aplicarCepSemSobrescrever(atual,inicio,retorno){const preenchido={...atual,cep:retorno.cep};for(const campo of ['logradouro','complemento','bairro','cidade','uf'])if(!atual[campo]||atual[campo]===inicio[campo])preenchido[campo]=retorno[campo];return preenchido;}
export function limparCacheCep(){cache.clear();}
