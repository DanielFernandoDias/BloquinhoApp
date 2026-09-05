import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('workflow de homologação instala devDependencies antes de usar NODE_ENV de produção', () => {
  const workflow = fs.readFileSync('.github/workflows/migrate-homologacao.yml', 'utf8');
  assert.match(workflow, /run:\s*npm ci --include=dev/);
  assert.match(workflow, /run: node scripts\/migrate-homologacao\.js[\s\S]*?env:\s*\n\s+NODE_ENV: production/);
  assert.doesNotMatch(workflow, /environment: homologacao\s+env:\s*\n\s+NODE_ENV: production/);
});
