# mei-web — MVP do frontend (PWA)

React + Vite, mobile-first, com uma segunda rota desktop para gestão.

## Como rodar

```
npm install
npm run dev
```

Abre em `http://localhost:5173`.

- `/app` — tela de campo (mobile): abrir OS, concluir OS já definindo garantia, cadastrar cliente
- `/dashboard` — tela de gestão (desktop): métricas do mês, garantias vencendo, OS recentes

Alterne entre as duas pelo seletor no topo — em produção, o ideal é o usuário cair direto em `/app` no celular e em `/dashboard` no desktop, mas por ora as duas ficam acessíveis pra você testar os dois lados.

## Como este MVP funciona

Os dados ficam salvos no `localStorage` do navegador (arquivo `src/lib/store.js`), com o **mesmo formato** dos modelos do backend (`Cliente`, `OrdemServico`, `Garantia`) que já está no projeto `mei-app`. Isso deixa o app 100% funcional e demonstrável sem precisar do backend rodando — dá pra usar com seu amigo da refrigeração hoje mesmo, num celular, sem servidor nenhum no ar.

Ele já vem com 3 clientes e algumas OS de exemplo na primeira vez que abre, pra não começar vazio.

## Como conectar no backend real depois

Quando o backend (`mei-app`, Fastify + Postgres) estiver rodando, a troca é localizada: `src/lib/store.js` tem exatamente as funções que as telas usam (`listOrdens`, `criarOrdem`, `concluirOrdem`, `garantiasVencendo` etc.) — é só reescrever cada uma para fazer `fetch()` nas rotas equivalentes da API em vez de ler do `localStorage`. As telas (`Mobile.jsx`, `Dashboard.jsx`) não precisam mudar nada.

## O que falta pra virar produto de verdade

- Trocar `store.js` local por chamadas reais à API (ver acima)
- Autenticação — hoje há um único "prestador demo" fixo
- Ícones do PWA (`icon-192.png`, `icon-512.png`) — o manifest já referencia, faltam os arquivos de imagem
- Upload de foto antes/depois na OS
- Lembrete automático de garantia vencendo (push ou WhatsApp)
