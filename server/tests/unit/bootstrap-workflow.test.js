import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('workflow de bootstrap é manual, confirmado e não expõe segredos', () => {
  const workflow = fs.readFileSync('.github/workflows/bootstrap-admin-homologacao.yml', 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s+(push|pull_request):/m);
  assert.match(workflow, /environment: homologacao/);
  assert.match(workflow, /CRIAR-ADMIN-HOMOLOGACAO/);
  assert.match(workflow, /npm ci --include=dev/);
  assert.match(workflow, /npm run admin:bootstrap/);
  assert.match(workflow, /run: npm run admin:bootstrap\s*$/m);
  assert.doesNotMatch(workflow, /--nome|--email/);
  assert.doesNotMatch(workflow, /migrate-homologacao|npm run migrate/);
  for (const secret of ['APP_ORIGIN', 'DATABASE_URL', 'DATABASE_APP_ROLE', 'SESSION_SECRET', 'TOKEN_PEPPER', 'MFA_ENCRYPTION_KEY', 'RESEND_API_KEY', 'SMTP_FROM']) {
    assert.match(workflow, new RegExp(`secrets\\.${secret}`));
  }
  assert.doesNotMatch(workflow, /echo\s+.*(DATABASE_URL|SESSION_SECRET|TOKEN_PEPPER|RESEND_API_KEY|MFA_ENCRYPTION_KEY)/i);
  assert.doesNotMatch(workflow, /https?:\/\/[^\s$]+:[^\s$]+@/i);
  assert.match(workflow, /ADMIN_NOME: \$\{\{ inputs\.nome \}\}/);
  assert.match(workflow, /ADMIN_EMAIL: \$\{\{ inputs\.email \}\}/);
});

test('workflow de ativação do responsável é manual e não expõe identidade', () => {
  const workflow = fs.readFileSync('.github/workflows/activate-responsavel-homologacao.yml', 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s+(push|pull_request):/m);
  assert.match(workflow, /environment: homologacao/);
  assert.match(workflow, /ATIVAR-RESPONSAVEL-HOMOLOGACAO/);
  assert.doesNotMatch(workflow, /inputs\.(nome|email|senha)/);
  assert.match(workflow, /TEST_RESPONSAVEL_EMAIL: \$\{\{ secrets\.TEST_RESPONSAVEL_EMAIL \}\}/);
  assert.match(workflow, /TEST_RESPONSAVEL_PASSWORD: \$\{\{ secrets\.TEST_RESPONSAVEL_PASSWORD \}\}/);
  assert.match(workflow, /npm ci --include=dev/);
  assert.match(workflow, /run: npm run responsavel:ativar\s*$/m);
  assert.doesNotMatch(workflow, /migrat|bootstrap|echo\s+.*(EMAIL|PASSWORD|DATABASE|TOKEN|SECRET)/i);
  assert.doesNotMatch(workflow, /https?:\/\/[^\s$]+:[^\s$]+@/i);
});
