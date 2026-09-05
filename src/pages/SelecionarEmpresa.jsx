import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../lib/auth-api.js';
import { db } from '../lib/remote-store.js';

export default function SelecionarEmpresa(){const sessao=auth.getSessao();const navigate=useNavigate();const[erro,setErro]=useState('');async function escolher(id){try{await auth.selecionarEmpresa(id);await db.inicializar();navigate('/app');}catch(e){setErro(e.message);}}return <main className="content"><section className="card"><h1>Escolha a empresa</h1><p>Você verá somente os dados da empresa selecionada.</p>{sessao.empresas?.map(e=><button key={e.id} className="btn btn-block spaced-button" onClick={()=>escolher(e.id)}>{e.nome} · {e.papel}</button>)}{!sessao.empresas?.length&&<p>Nenhuma empresa ativa está vinculada a esta conta.</p>}{sessao.administradorSistema&&<button className="btn btn-primary btn-block spaced-button" onClick={()=>navigate('/admin')}>Abrir administração</button>}{erro&&<p className="form-error">{erro}</p>}</section></main>;}
