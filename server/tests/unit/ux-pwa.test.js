import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync('src/App.jsx', 'utf8');
const dashboard = fs.readFileSync('src/pages/Dashboard.jsx', 'utf8');
const install = fs.readFileSync('src/components/InstallApp.jsx', 'utf8');
const vite = fs.readFileSync('vite.config.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');

test('navegação móvel tem Menu único, páginas e fechamento acessível', () => {
  assert.match(app, /mobile-menu-trigger/);
  assert.match(app, /aria-expanded=\{menuAberto\}/);
  assert.match(app, /to="\/app"[^>]*>Campo/);
  assert.match(app, /to="\/dashboard"[^>]*>Gestão/);
  assert.match(app, /to="\/configuracoes"[^>]*>Perfil/);
  assert.match(app, /event\.key === 'Escape'/);
  assert.match(app, /pointerdown/);
  assert.doesNotMatch(app, /mobile-nav/);
  assert.doesNotMatch(app, /role="menu"|role="menuitem"/);
  assert.match(app, /querySelector\('a'\)\?\.focus/);
});

test('Gestão separa visão geral e extrato e preserva semântica financeira', () => {
  for (const termo of ['Visão geral', 'Extrato', 'Filtros', 'Aplicar', 'Limpar', 'Serviços concluídos', 'Recebido', 'Situação atual', 'role="alert"', 'role="status"']) assert.match(dashboard, new RegExp(termo));
  assert.match(dashboard, /db\.resumoFinanceiro\(\{ inicio: inicioAplicado, fim: fimAplicado \}\)/);
  assert.match(dashboard, /inicio > fim/);
  assert.match(dashboard, /Somente o período é suportado pela API/);
  assert.match(dashboard, /extract-list/);
});

test('cartões móveis do extrato preservam metadados dos lançamentos', () => {
  const trecho = dashboard.slice(dashboard.indexOf('className="extract-list"'), dashboard.indexOf('</section>}', dashboard.indexOf('className="extract-list"')));
  assert.match(trecho, /Data e hora:/);
  assert.match(trecho, /Categoria:/);
  assert.match(trecho, /Forma:/);
  assert.match(trecho, /OS:/);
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
