import test from 'node:test';
import assert from 'node:assert/strict';

test('respostas atrasadas não restauram dados após logout ou troca de empresa', async t => {
  globalThis.window = new EventTarget();
  const { db } = await import('../../../src/lib/remote-store.js');
  const { definirCsrf } = await import('../../../src/lib/api.js');
  for (const evento of ['bloquinho:logout', 'bloquinho:empresa-alterada', 'bloquinho:sessao-expirada']) {
    definirCsrf('csrf-sintetico');
    let liberar;
    t.mock.method(globalThis, 'fetch', () => new Promise(resolve => { liberar = resolve; }));
    const pendente = db.criarCliente({ nome: 'Empresa anterior' });
    window.dispatchEvent(new Event(evento));
    liberar(new Response(JSON.stringify({ id: 'anterior', nome: 'Empresa anterior' }), { status: 201 }));
    await assert.rejects(pendente, { codigo: 'CONTEXTO_ALTERADO' });
    assert.deepEqual(db.listClientes(), []);
    t.mock.restoreAll();
  }
  delete globalThis.window;
});
