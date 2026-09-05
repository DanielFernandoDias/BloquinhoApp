export async function auditar(cliente, { ator, acao, alvoTipo, alvoId, detalhes = {}, ipHash = null }) {
  await cliente.query(`
    INSERT INTO auditoria_admin (ator_usuario_id, acao, alvo_tipo, alvo_id, detalhes, ip_hash)
    VALUES ($1, $2, $3, $4, $5::jsonb, $6)
  `, [ator, acao, alvoTipo, String(alvoId), JSON.stringify(detalhes), ipHash]);
}
