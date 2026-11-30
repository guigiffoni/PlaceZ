'use strict';

const { responderErro } = require('../http');
const { iso, criarTratarErro } = require('./comum');
const { buscaUsuario, existeBloqueio, saoAmigos } = require('./usuarios');

const tratarErro = criarTratarErro('chat');

const CAMPOS_CONVERSA = `
  c.id,
  c.tipo,
  c.evento_id,
  c.grupo_id,
  c.criado_em,
  e.titulo    AS evento_titulo,
  g.nome      AS grupo_nome,
  u.id        AS outro_id,
  u.nome      AS outro_nome,
  u.username  AS outro_username,
  um.id       AS ultima_id,
  um.texto    AS ultima_texto,
  um.autor_id AS ultima_autor_id,
  um.criado_em AS ultima_em,
  (SELECT COUNT(*)
     FROM mensagem mn
    WHERE mn.conversa_id = c.id
      AND mn.autor_id <> :eu
      AND mn.id > NVL(
        (SELECT cl.ultima_mensagem_id
           FROM conversa_leitura cl
          WHERE cl.conversa_id = c.id AND cl.usuario_id = :eu),
        0
      )) AS nao_lidas,
  (SELECT COUNT(*)
     FROM bloqueio b
    WHERE (b.bloqueador_id = :eu AND b.bloqueado_id = u.id)
       OR (b.bloqueador_id = u.id AND b.bloqueado_id = :eu)) AS total_bloqueios,
  (SELECT COUNT(*)
     FROM amizade a
    WHERE a.status = 'A'
      AND ((a.solicitante_id = :eu AND a.destinatario_id = u.id)
        OR (a.destinatario_id = :eu AND a.solicitante_id = u.id))) AS total_amizades
`;

const FROM_CONVERSA = `
  FROM conversa c
  LEFT JOIN usuario u
    ON u.id = CASE
                WHEN c.tipo = 'DIRETA' AND c.usuario_a_id = :eu
                  THEN c.usuario_b_id
                WHEN c.tipo = 'DIRETA'
                  THEN c.usuario_a_id
                ELSE NULL
              END
  LEFT JOIN evento e ON e.id = c.evento_id
  LEFT JOIN grupo g ON g.id = c.grupo_id
  LEFT JOIN mensagem um
    ON um.id = (SELECT MAX(m.id)
                  FROM mensagem m
                 WHERE m.conversa_id = c.id)
`;

function conversaDaLinha(linha) {
  const tipo = linha.TIPO;
  const bloqueada =
    tipo === 'DIRETA' && Number(linha.TOTAL_BLOQUEIOS || 0) > 0;
  const amigos =
    tipo === 'DIRETA' && Number(linha.TOTAL_AMIZADES || 0) > 0;
  return {
    id: linha.ID,
    tipo,
    eventoId: linha.EVENTO_ID || null,
    grupoId: linha.GRUPO_ID || null,
    titulo:
      tipo === 'GRUPO'
        ? linha.GRUPO_NOME || null
        : linha.EVENTO_TITULO || null,
    outroUsuario: linha.OUTRO_ID
      ? {
          id: linha.OUTRO_ID,
          nome: linha.OUTRO_NOME,
          username: linha.OUTRO_USERNAME,
        }
      : null,
    ultimaMensagem: linha.ULTIMA_ID
      ? {
          id: linha.ULTIMA_ID,
          texto: linha.ULTIMA_TEXTO,
          autorId: linha.ULTIMA_AUTOR_ID,
          criadoEm: iso(linha.ULTIMA_EM),
        }
      : null,
    criadoEm: iso(linha.CRIADO_EM),
    atualizadoEm: iso(linha.ULTIMA_EM || linha.CRIADO_EM),
    naoLidas: Number(linha.NAO_LIDAS || 0),
    bloqueada,
    podeEnviar: tipo !== 'DIRETA' ? true : !bloqueada && amigos,
  };
}

function mensagemDaLinha(linha) {
  return {
    id: linha.ID,
    conversaId: linha.CONVERSA_ID,
    autor: {
      id: linha.AUTOR_ID,
      nome: linha.AUTOR_NOME,
      username: linha.AUTOR_USERNAME,
    },
    texto: linha.TEXTO,
    criadoEm: iso(linha.CRIADO_EM),
  };
}

async function buscaConversa(conexao, id, eu) {
  const resultado = await conexao.execute(
    `SELECT ${CAMPOS_CONVERSA}
       ${FROM_CONVERSA}
      WHERE c.id = :id
        AND c.tipo = 'DIRETA'
        AND (c.usuario_a_id = :eu OR c.usuario_b_id = :eu)`,
    { id, eu },
  );
  return (resultado.rows || [])[0] || null;
}

async function buscaConversaResumo(conexao, id, eu) {
  const resultado = await conexao.execute(
    `SELECT ${CAMPOS_CONVERSA}
       ${FROM_CONVERSA}
      WHERE c.id = :id`,
    { id, eu },
  );
  return (resultado.rows || [])[0] || null;
}

async function conversaAcessivel(conexao, id, eu) {
  const resultado = await conexao.execute(
    `SELECT id, tipo, usuario_a_id, usuario_b_id, evento_id, grupo_id
       FROM conversa
      WHERE id = :id`,
    { id },
  );
  const linha = (resultado.rows || [])[0];
  if (!linha) return null;

  if (linha.TIPO === 'DIRETA') {
    if (linha.USUARIO_A_ID !== eu && linha.USUARIO_B_ID !== eu) return null;
    return linha;
  }

  if (linha.TIPO === 'EVENTO') {
    const evento = await conexao.execute(
      `SELECT 1 AS ok
         FROM evento e
        WHERE e.id = :eventoId
          AND (e.criador_id = :eu
            OR EXISTS (
              SELECT 1
                FROM convidado_evento ce
               WHERE ce.evento_id = e.id AND ce.usuario_id = :eu
            ))`,
      { eventoId: linha.EVENTO_ID, eu },
    );
    return (evento.rows || []).length > 0 ? linha : null;
  }

  if (linha.TIPO === 'GRUPO') {
    const membro = await conexao.execute(
      `SELECT 1 AS ok
         FROM grupo_membro
        WHERE grupo_id = :grupoId AND usuario_id = :eu`,
      { grupoId: linha.GRUPO_ID, eu },
    );
    return (membro.rows || []).length > 0 ? linha : null;
  }

  return null;
}
function responderPorCodigo(res, status, codigo) {
  const mensagens = {
    CONVERSA_NAO_ENCONTRADA: 'Conversa não encontrada.',
    CONVERSA_BLOQUEADA:
      'Não é possível enviar mensagens enquanto houver bloqueio.',
    CONVERSA_NAO_PERMITIDA: 'Vocês precisam ser amigos para conversar.',
    USUARIO_NAO_ENCONTRADO: 'Usuário não encontrado.',
    NAO_PODE_SI_MESMO: 'Você não pode conversar consigo mesmo.',
    BLOQUEADO: 'Há um bloqueio entre vocês.',
    EVENTO_NAO_ENCONTRADO: 'Evento não encontrado.',
    CHAT_NAO_ENCONTRADO: 'Este evento ainda não tem chat.',
    GRUPO_NAO_ENCONTRADO: 'Grupo não encontrado.',
    SEM_PERMISSAO: 'Você não tem permissão para esta ação.',
    EVENTO_CANCELADO: 'Este evento foi cancelado.',
  };
  return responderErro(
    res,
    status,
    codigo,
    mensagens[codigo] || 'Não foi possível concluir a operação.',
  );
}
function lerIdsGrupo(valor, erros) {
  if (!Array.isArray(valor) || valor.length === 0) {
    erros.push({
      campo: 'usuarioIds',
      mensagem: 'Selecione ao menos um amigo.',
    });
    return [];
  }

  const ids = [];
  for (const item of valor) {
    const id = Number(item);
    if (!Number.isInteger(id) || id <= 0) {
      erros.push({
        campo: 'usuarioIds',
        mensagem: 'A lista de membros contém um usuário inválido.',
      });
      continue;
    }
    if (!ids.includes(id)) ids.push(id);
  }
  if (ids.length > 50) {
    erros.push({
      campo: 'usuarioIds',
      mensagem: 'Adicione no máximo 50 membros por vez.',
    });
  }
  return ids;
}

async function validaNovosMembros(conexao, eu, ids) {
  const validos = [];
  const erros = [];

  for (const id of ids) {
    if (id === eu) {
      erros.push({
        campo: 'usuarioIds',
        mensagem: 'Você já participa do grupo.',
      });
      continue;
    }
    if (!(await buscaUsuario(conexao, id))) {
      erros.push({
        campo: 'usuarioIds',
        mensagem: `Usuário ${id} não encontrado.`,
      });
      continue;
    }
    if (await existeBloqueio(conexao, eu, id)) {
      erros.push({
        campo: 'usuarioIds',
        mensagem: 'Há um bloqueio entre você e um dos usuários.',
      });
      continue;
    }
    if (!(await saoAmigos(conexao, eu, id))) {
      erros.push({
        campo: 'usuarioIds',
        mensagem: 'Só é possível adicionar amigos confirmados.',
      });
      continue;
    }
    validos.push(id);
  }

  return { validos, erros };
}

async function grupoJson(conexao, grupoId) {
  const grupoRes = await conexao.execute(
    `SELECT g.id, g.nome, g.criador_id, g.membros_podem_adicionar,
            g.criado_em, c.id AS conversa_id
       FROM grupo g
       JOIN conversa c ON c.grupo_id = g.id
      WHERE g.id = :grupoId`,
    { grupoId },
  );
  const grupo = (grupoRes.rows || [])[0];
  if (!grupo) return null;

  const membrosRes = await conexao.execute(
    `SELECT gm.usuario_id, gm.papel, gm.criado_em,
            u.nome, u.username
       FROM grupo_membro gm
       JOIN usuario u ON u.id = gm.usuario_id
      WHERE gm.grupo_id = :grupoId
      ORDER BY CASE gm.papel WHEN 'CRIADOR' THEN 0 ELSE 1 END,
               gm.criado_em, u.nome`,
    { grupoId },
  );

  return {
    id: grupo.ID,
    nome: grupo.NOME,
    criadorId: grupo.CRIADOR_ID,
    conversaId: grupo.CONVERSA_ID,
    membrosPodemAdicionar: grupo.MEMBROS_PODEM_ADICIONAR === 'S',
    criadoEm: iso(grupo.CRIADO_EM),
    membros: (membrosRes.rows || []).map((linha) => ({
      usuario: {
        id: linha.USUARIO_ID,
        nome: linha.NOME,
        username: linha.USERNAME,
      },
      papel: linha.PAPEL,
      criadoEm: iso(linha.CRIADO_EM),
    })),
  };
}


module.exports = {
  CAMPOS_CONVERSA,
  FROM_CONVERSA,
  conversaDaLinha,
  mensagemDaLinha,
  buscaConversa,
  buscaConversaResumo,
  conversaAcessivel,
  responderPorCodigo,
  lerIdsGrupo,
  validaNovosMembros,
  grupoJson,
  buscaUsuario,
  existeBloqueio,
  saoAmigos,
  tratarErro,
  iso,
};
