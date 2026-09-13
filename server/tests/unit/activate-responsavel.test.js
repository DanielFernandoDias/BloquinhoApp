import test from 'node:test';
import assert from 'node:assert/strict';
import { ativarResponsavel } from '../../scripts/activate-responsavel.js';

function poolCom(usuario) {
  const estado = { usuario, queries: [], auditoria: null };
  return {
    estado,
    async connect() {
      return {
        async query(sql, params = []) {
          estado.queries.push({ sql, params });
          if (sql.startsWith('BEGIN') || sql.startsWith('SET TRANSACTION') || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
          if (sql.includes('SELECT u.id')) return { rows: estado.usuario ? [estado.usuario] : [] };
          if (sql.includes('UPDATE usuarios')) { estado.usuario.situacao = 'ATIVO'; estado.usuario.senha_hash = params[0]; return { rows: [] }; }
          if (sql.includes('UPDATE tokens_autenticacao')) return { rows: [] };
          if (sql.includes('INSERT INTO auditoria_admin')) { estado.auditoria = params; return { rows: [] }; }
          return { rows: [] };
        },
        release() {},
      };
    },
  };
}

const responsavel = () => ({ id: 'u1', situacao: 'PENDENTE', administrador_sistema: false, tem_vinculo_ativo: true });
const opcoes = { email: 'responsavel@example.test', senha: 'senha sintética longa', hashSenha: async () => 'argon2id-hash-sintetico' };

test('ativa responsável pendente com vínculo, invalida tokens e audita', async () => {
  const pool = poolCom(responsavel());
  const resultado = await ativarResponsavel({ pool, ...opcoes });
  assert.equal(resultado.usuarioId, 'u1');
  assert.equal(pool.estado.usuario.situacao, 'ATIVO');
  assert.equal(pool.estado.usuario.senha_hash, 'argon2id-hash-sintetico');
  assert.ok(pool.estado.queries.some(({ sql }) => sql.includes('UPDATE tokens_autenticacao')));
  assert.equal(pool.estado.auditoria[1], 'RESPONSAVEL_HOMOLOGACAO_ATIVADO_MANUALMENTE');
  assert.doesNotMatch(JSON.stringify(pool.estado.auditoria), /senha sintética|@example|argon2id-hash/);
});

for (const [descricao, usuario, erro] of [
  ['inexistente', null, 'RESPONSAVEL_INEXISTENTE'],
  ['suspenso', { ...responsavel(), situacao: 'SUSPENSO' }, 'RESPONSAVEL_SUSPENSO'],
  ['ativo', { ...responsavel(), situacao: 'ATIVO' }, 'RESPONSAVEL_JA_ATIVO'],
  ['administrador', { ...responsavel(), administrador_sistema: true }, 'ADMINISTRADOR_NAO_PERMITIDO'],
  ['sem vínculo', { ...responsavel(), tem_vinculo_ativo: false }, 'SEM_VINCULO_EMPRESARIAL'],
]) {
  test(`recusa responsável ${descricao} sem gravar`, async () => {
    const pool = poolCom(usuario);
    await assert.rejects(ativarResponsavel({ pool, ...opcoes }), new RegExp(erro));
    assert.equal(pool.estado.queries.some(({ sql }) => sql.startsWith('UPDATE usuarios')), false);
    assert.equal(pool.estado.auditoria, null);
  });
}
