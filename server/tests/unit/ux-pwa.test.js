import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync('src/App.jsx', 'utf8');
const dashboard = fs.readFileSync('src/pages/Dashboard.jsx', 'utf8');
const dashboardHome = fs.readFileSync('src/components/DashboardHome.jsx', 'utf8');
const install = fs.readFileSync('src/components/InstallApp.jsx', 'utf8');
const vite = fs.readFileSync('vite.config.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const mobile = fs.readFileSync('src/pages/Mobile.jsx', 'utf8');
const vendas = fs.readFileSync('src/components/VendasOperacionais.jsx', 'utf8');
const conciliacao = fs.readFileSync('src/pages/Conciliacao.jsx', 'utf8');

test('navegação móvel tem Menu único, páginas e fechamento acessível', () => {
  assert.match(app, /mobile-menu-trigger/);
  assert.match(app, /aria-expanded=\{menuAberto\}/);
  assert.match(app, /to="\/clientes"[^>]*>Clientes/);
  assert.match(app, /to="\/pecas"[^>]*>Peças e materiais/);
  assert.doesNotMatch(app, /to="\/app"[^>]*>Campo/);
  assert.doesNotMatch(app, /to="\/dashboard"[^>]*>Gestão/);
  assert.match(app, /to="\/configuracoes"[^>]*>.*Perfil/);
  assert.match(app, /event\.key === 'Escape'/);
  assert.match(app, /pointerdown/);
  assert.doesNotMatch(app, /mobile-nav/);
  assert.doesNotMatch(app, /role="menu"|role="menuitem"/);
  assert.match(app, /querySelector\('a'\)\?\.focus/);
});

test('atendimentos separam o início de venda do fluxo de serviço', () => {
  assert.match(mobile, /EscolherAtendimentoModal/);
  assert.match(mobile, /Prestação de serviço/);
  assert.match(mobile, /VendasOperacionais/);
  assert.match(vendas, /db\.criarVenda/);
  assert.match(vendas, /db\.concluirVenda/);
  assert.match(vendas, /db\.cancelarVenda/);
  assert.match(vendas, /db\.registrarRecebimento/);
  assert.match(vendas, /estoque reservado/);
  assert.match(vendas, /Venda concluída não pode ser cancelada/);
});

test('venda mostra disponibilidade e prepara unidade por rota própria', () => {
  assert.match(vendas, /disponível/);
  assert.match(vendas, /identificacaoInterna/);
  assert.match(vendas, /db\.prepararUnidadeRevenda/);
  assert.match(vendas, /db\.listarPreparacoesUnidade/);
  assert.match(vendas, /Custo pendente/);
  assert.match(vendas, /chaveIdempotencia/);
});

test('conciliação CSV exige mapeamento revisado e invalida prévia ao alterá-lo', () => {
  assert.match(conciliacao, /CsvMapping/);
  assert.match(conciliacao, /PreviewCsv/);
  assert.match(conciliacao, /Revisei as colunas e confirmo esta interpretação/);
  assert.match(conciliacao, /!mapeamentoRevisado && prever/);
  assert.match(conciliacao, /setPreview\(null\); setMapeamentoRevisado\(false\);/);
  assert.match(conciliacao, /Crédito e débito/);
});

test('Gestão segue a hierarquia visual aprovada', () => {
  for (const termo of ['Gestão', 'Visão geral', 'Extrato', 'Situação atual', 'Movimentação no período', 'Produção no período', 'Filtros', 'Aplicar', 'Limpar', 'Recebido', 'Serviços concluídos', 'role="alert"', 'role="status"']) assert.match(dashboard, new RegExp(termo));
  assert.match(dashboard, /db\.resumoFinanceiro\(\{ inicio: inicioAplicado, fim: fimAplicado \}\)/);
  assert.match(dashboard, /inicio > fim/);
  assert.match(dashboard, /metric-grid-three/);
  assert.match(dashboard, /production-summary/);
  assert.doesNotMatch(dashboard, /dashboard-hero|hero-orb/);
});

test('Extrato preserva hierarquia de lançamentos e metadados', () => {
  assert.match(dashboard, /extract-ledger/);
  assert.match(dashboard, /extract-entry/);
  assert.match(dashboard, /formatDataHora\(m\.dataHora\)/);
  assert.match(dashboard, /Categoria|Despesa ·/);
  assert.match(dashboard, /Forma|formaPagamento/);
  assert.match(dashboard, /OS vinculada/);
});

test('falha de atualização não mantém resumo antigo como se estivesse atualizado', () => {
  assert.match(dashboard, /carregarResumo\('atualizar'\)/);
  assert.match(dashboard, /setResumo\(null\)/);
  assert.match(dashboard, /A atualização da gestão falhou/);
  assert.doesNotMatch(dashboard, /\.catch\(\(\) => \{\}\)/);
});

test('PWA declara PNGs, captura instalação antes do login e evita manifesto duplicado', () => {
  for (const icon of ['icon-192.png', 'icon-512.png', 'icon-512-maskable.png']) assert.match(vite, new RegExp(icon));
  assert.match(vite, /purpose: 'maskable'/);
  assert.match(vite, /start_url: '\/app'/);
  assert.match(install, /beforeinstallprompt/);
  assert.match(install, /eventoInstalacaoPendente/);
  assert.match(install, /window\.addEventListener\('beforeinstallprompt'/);
  assert.match(app, /<InstallApp visivel=\{autenticado\} \/>/);
  assert.match(install, /estaNoIOS/);
  assert.match(install, /estaNoAndroid/);
  assert.match(install, /não promete uso offline/);
  assert.doesNotMatch(html, /rel="manifest"/);
});

test('ícones PWA têm dimensões exigidas', () => {
  for (const [arquivo, dimensao] of [['public/icon-192.png', 192], ['public/icon-512.png', 512], ['public/icon-512-maskable.png', 512]]) {
    const bytes = fs.readFileSync(arquivo);
    assert.equal(bytes.readUInt32BE(16), dimensao);
    assert.equal(bytes.readUInt32BE(20), dimensao);
  }
});

test('textos visíveis alterados não contêm mojibake', () => {
  for (const arquivo of ['src/pages/Dashboard.jsx', 'src/App.jsx', 'src/components/InstallApp.jsx']) {
    assert.doesNotMatch(fs.readFileSync(arquivo, 'utf8'), /Ã¡|Ã£|Ã§|Ãª|Â·|Ãº|Ãµ/);
  }
});
