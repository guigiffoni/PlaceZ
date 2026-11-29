'use strict';

async function buscaUsuario(conexao, usuarioId) {
  const resultado = await conexao.execute(
    'SELECT id, nome, username FROM usuario WHERE id = :usuarioId',
    { usuarioId },
  );
  return (resultado.rows || [])[0] || null;
}

async function existeBloqueio(conexao, a, b) {
  const resultado = await conexao.execute(
    `SELECT 1 AS existe
       FROM bloqueio
      WHERE (bloqueador_id = :a AND bloqueado_id = :b)
         OR (bloqueador_id = :b AND bloqueado_id = :a)`,
    { a, b },
  );
  return (resultado.rows || []).length > 0;
}

async function saoAmigos(conexao, a, b) {
  const resultado = await conexao.execute(
    `SELECT 1 AS existe
       FROM amizade
      WHERE status = 'A'
        AND ((solicitante_id = :a AND destinatario_id = :b)
          OR (destinatario_id = :a AND solicitante_id = :b))`,
    { a, b },
  );
  return (resultado.rows || []).length > 0;
}

module.exports = { buscaUsuario, existeBloqueio, saoAmigos };
