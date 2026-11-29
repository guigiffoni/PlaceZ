'use strict';

const express = require('express');
const db = require('../db');
const { autenticar } = require('../middleware/auth');
const { responderErro, bancoIndisponivel, validacao } = require('../http');

const router = express.Router();

router.use(['/conversas', '/grupos'], autenticar);


const {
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
} = require('../services/chat');

// GET /conversas
router.get('/conversas', async (req, res) => {
  const eu = req.usuario.ID;

  try {
    const resultado = await db.executar(
      `SELECT ${CAMPOS_CONVERSA}
         ${FROM_CONVERSA}
        WHERE (
          (c.tipo = 'DIRETA'
            AND (c.usuario_a_id = :eu OR c.usuario_b_id = :eu))
          OR
          (c.tipo = 'EVENTO'
            AND EXISTS (
              SELECT 1
                FROM evento e2
               WHERE e2.id = c.evento_id
                 AND (e2.criador_id = :eu
                   OR EXISTS (
                     SELECT 1
                       FROM convidado_evento ce
                      WHERE ce.evento_id = e2.id
                        AND ce.usuario_id = :eu
                   ))
            ))
          OR
          (c.tipo = 'GRUPO'
            AND EXISTS (
              SELECT 1
                FROM grupo_membro gm
               WHERE gm.grupo_id = c.grupo_id
                 AND gm.usuario_id = :eu
            ))
        )
          AND NOT EXISTS (
            SELECT 1
              FROM conversa_oculta co
             WHERE co.conversa_id = c.id
               AND co.usuario_id = :eu
               AND co.ocultada_ate_mensagem_id >= NVL(um.id, 0)
          )
        ORDER BY NVL(um.criado_em, c.criado_em) DESC, c.id DESC`,
      { eu },
    );

    const conversas = (resultado.rows || []).map(conversaDaLinha);
    return res.status(200).json({ conversas });
  } catch (erro) {
    return tratarErro(res, erro, 'lista de conversas');
  }
});

// DELETE /conversas/:id  (apagar para mim)
router.delete('/conversas/:id', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'CONVERSA_NAO_ENCONTRADA');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const conversa = await conversaAcessivel(conexao, id, eu);
      if (!conversa) {
        return { erro: { status: 404, codigo: 'CONVERSA_NAO_ENCONTRADA' } };
      }

      const maxRes = await conexao.execute(
        `SELECT NVL(MAX(id), 0) AS ultima
           FROM mensagem
          WHERE conversa_id = :id`,
        { id },
      );
      const ultima = Number((maxRes.rows || [])[0]?.ULTIMA || 0);

      const existente = await conexao.execute(
        `SELECT 1 AS existe
           FROM conversa_oculta
          WHERE conversa_id = :id AND usuario_id = :eu`,
        { id, eu },
      );

      if ((existente.rows || []).length > 0) {
        await conexao.execute(
          `UPDATE conversa_oculta
              SET ocultada_ate_mensagem_id = :ultima,
                  criado_em = SYS_EXTRACT_UTC(SYSTIMESTAMP)
            WHERE conversa_id = :id AND usuario_id = :eu`,
          { id, eu, ultima },
        );
      } else {
        await conexao.execute(
          `INSERT INTO conversa_oculta
             (conversa_id, usuario_id, ocultada_ate_mensagem_id)
           VALUES (:id, :eu, :ultima)`,
          { id, eu, ultima },
        );
      }

      await conexao.commit();
      return {};
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(204).send();
  } catch (erro) {
    return tratarErro(res, erro, 'remoção de conversa');
  }
});

// POST /conversas/diretas
router.post('/conversas/diretas', async (req, res) => {
  const eu = req.usuario.ID;
  const outro = Number((req.body || {}).usuarioId);

  if (!Number.isInteger(outro) || outro <= 0) {
    return validacao(res, [
      { campo: 'usuarioId', mensagem: 'Informe um usuário válido.' },
    ]);
  }
  if (outro === eu) {
    return responderPorCodigo(res, 400, 'NAO_PODE_SI_MESMO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const alvo = await buscaUsuario(conexao, outro);
      if (!alvo) {
        return { erro: { status: 404, codigo: 'USUARIO_NAO_ENCONTRADO' } };
      }
      if (await existeBloqueio(conexao, eu, outro)) {
        return { erro: { status: 409, codigo: 'BLOQUEADO' } };
      }
      if (!(await saoAmigos(conexao, eu, outro))) {
        return { erro: { status: 409, codigo: 'CONVERSA_NAO_PERMITIDA' } };
      }

      const usuarioA = Math.min(eu, outro);
      const usuarioB = Math.max(eu, outro);
      const existente = await conexao.execute(
        `SELECT id
           FROM conversa
          WHERE tipo = 'DIRETA'
            AND usuario_a_id = :usuarioA
            AND usuario_b_id = :usuarioB`,
        { usuarioA, usuarioB },
      );
      let conversaId = (existente.rows || [])[0]?.ID;

      if (!conversaId) {
        const oracledb = db.getOracle();
        if (!oracledb) throw new db.BancoIndisponivelError();
        const criada = await conexao.execute(
          `INSERT INTO conversa (tipo, usuario_a_id, usuario_b_id)
           VALUES ('DIRETA', :usuarioA, :usuarioB)
           RETURNING id INTO :id`,
          {
            usuarioA,
            usuarioB,
            id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          },
        );
        conversaId = criada.outBinds.id[0];
      }

      const linha = await buscaConversa(conexao, conversaId, eu);
      await conexao.commit();
      return { conversa: conversaDaLinha(linha), criada: !existente.rows?.length };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res
      .status(resposta.criada ? 201 : 200)
      .json({ conversa: resposta.conversa });
  } catch (erro) {
    return tratarErro(res, erro, 'abertura de conversa direta');
  }
});

// POST /conversas/:id/lido
router.post('/conversas/:id/lido', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const bruto = (req.body || {}).ultimaMensagemId;
  const ultimaBruta =
    bruto === undefined || bruto === null || bruto === ''
      ? null
      : Number(bruto);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'CONVERSA_NAO_ENCONTRADA');
  }
  if (
    ultimaBruta !== null &&
    (!Number.isInteger(ultimaBruta) || ultimaBruta < 0)
  ) {
    return validacao(res, [
      {
        campo: 'ultimaMensagemId',
        mensagem: 'Informe uma mensagem válida.',
      },
    ]);
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const conversa = await conversaAcessivel(conexao, id, eu);
      if (!conversa) {
        return { erro: { status: 404, codigo: 'CONVERSA_NAO_ENCONTRADA' } };
      }

      const maxRes = await conexao.execute(
        `SELECT NVL(MAX(id), 0) AS ultima
           FROM mensagem
          WHERE conversa_id = :id`,
        { id },
      );
      const maxId = Number((maxRes.rows || [])[0]?.ULTIMA || 0);
      const alvo = Math.min(
        ultimaBruta === null ? maxId : ultimaBruta,
        maxId,
      );

      const existente = await conexao.execute(
        `SELECT 1 AS existe
           FROM conversa_leitura
          WHERE conversa_id = :id AND usuario_id = :eu`,
        { id, eu },
      );

      if ((existente.rows || []).length > 0) {
        await conexao.execute(
          `UPDATE conversa_leitura
              SET ultima_mensagem_id = GREATEST(ultima_mensagem_id, :alvo),
                  atualizado_em = SYS_EXTRACT_UTC(SYSTIMESTAMP)
            WHERE conversa_id = :id AND usuario_id = :eu`,
          { alvo, id, eu },
        );
      } else {
        await conexao.execute(
          `INSERT INTO conversa_leitura
             (conversa_id, usuario_id, ultima_mensagem_id)
           VALUES (:id, :eu, :alvo)`,
          { id, eu, alvo },
        );
      }

      await conexao.commit();
      return {};
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(204).send();
  } catch (erro) {
    return tratarErro(res, erro, 'marcação de conversa como lida');
  }
});

// GET /conversas/:id/mensagens?afterId=
router.get('/conversas/:id/mensagens', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const afterIdBruto = req.query.afterId;
  const afterId =
    afterIdBruto === undefined || afterIdBruto === ''
      ? null
      : Number(afterIdBruto);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'CONVERSA_NAO_ENCONTRADA');
  }
  if (afterId !== null && (!Number.isInteger(afterId) || afterId < 0)) {
    return validacao(res, [
      {
        campo: 'afterId',
        mensagem: 'Informe um identificador de mensagem válido.',
      },
    ]);
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const conversa = await conversaAcessivel(conexao, id, eu);
      if (!conversa) {
        return { erro: { status: 404, codigo: 'CONVERSA_NAO_ENCONTRADA' } };
      }

      const resultado = await conexao.execute(
        `SELECT *
           FROM (
             SELECT m.id,
                    m.conversa_id,
                    m.autor_id,
                    m.texto,
                    m.criado_em,
                    u.nome AS autor_nome,
                    u.username AS autor_username
               FROM mensagem m
               JOIN usuario u ON u.id = m.autor_id
              WHERE m.conversa_id = :id
                AND (:afterId IS NULL OR m.id > :afterId)
              ORDER BY m.id DESC
           )
          WHERE ROWNUM <= 200
          ORDER BY id ASC`,
        { id, afterId },
      );

      const mensagens = (resultado.rows || []).map(mensagemDaLinha);
      return { mensagens };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(200).json({
      mensagens: resposta.mensagens,
      ultimaId: resposta.mensagens.length
        ? resposta.mensagens[resposta.mensagens.length - 1].id
        : afterId || 0,
    });
  } catch (erro) {
    return tratarErro(res, erro, 'lista de mensagens');
  }
});

// POST /conversas/:id/mensagens
router.post('/conversas/:id/mensagens', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const texto = String((req.body || {}).texto || '').trim();

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'CONVERSA_NAO_ENCONTRADA');
  }
  if (!texto || texto.length > 2000) {
    return validacao(res, [
      {
        campo: 'texto',
        mensagem: 'Informe uma mensagem entre 1 e 2000 caracteres.',
      },
    ]);
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const oracledb = db.getOracle();
      if (!oracledb) throw new db.BancoIndisponivelError();

      const linha = await conversaAcessivel(conexao, id, eu);
      if (!linha) {
        return { erro: { status: 404, codigo: 'CONVERSA_NAO_ENCONTRADA' } };
      }

      if (linha.TIPO === 'DIRETA') {
        const outro =
          linha.USUARIO_A_ID === eu
            ? linha.USUARIO_B_ID
            : linha.USUARIO_A_ID;
        if (await existeBloqueio(conexao, eu, outro)) {
          return { erro: { status: 409, codigo: 'CONVERSA_BLOQUEADA' } };
        }
        if (!(await saoAmigos(conexao, eu, outro))) {
          return { erro: { status: 409, codigo: 'CONVERSA_NAO_PERMITIDA' } };
        }
      }

      const criada = await conexao.execute(
        `INSERT INTO mensagem (conversa_id, autor_id, texto)
         VALUES (:id, :eu, :texto)
         RETURNING id INTO :mensagemId`,
        {
          id,
          eu,
          texto,
          mensagemId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      );
      const mensagemId = criada.outBinds.mensagemId[0];

      const mensagem = await conexao.execute(
        `SELECT m.id,
                m.conversa_id,
                m.autor_id,
                m.texto,
                m.criado_em,
                u.nome AS autor_nome,
                u.username AS autor_username
           FROM mensagem m
           JOIN usuario u ON u.id = m.autor_id
          WHERE m.id = :mensagemId`,
        { mensagemId },
      );

      await conexao.commit();
      return { mensagem: mensagemDaLinha((mensagem.rows || [])[0]) };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(201).json({ mensagem: resposta.mensagem });
  } catch (erro) {
    return tratarErro(res, erro, 'envio de mensagem');
  }
});

// POST /grupos
router.post('/grupos', async (req, res) => {
  const eu = req.usuario.ID;
  const corpo = req.body || {};
  const nome = String(corpo.nome || '').trim();
  const erros = [];
  const ids = lerIdsGrupo(corpo.usuarioIds, erros);

  if (!nome || nome.length > 120) {
    erros.push({
      campo: 'nome',
      mensagem: 'Informe um nome entre 1 e 120 caracteres.',
    });
  }
  if (erros.length) return validacao(res, erros);

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const oracledb = db.getOracle();
      if (!oracledb) throw new db.BancoIndisponivelError();

      const validacaoMembros = await validaNovosMembros(conexao, eu, ids);
      if (validacaoMembros.erros.length) {
        return { validacao: validacaoMembros.erros };
      }
      if (validacaoMembros.validos.length === 0) {
        return {
          validacao: [
            {
              campo: 'usuarioIds',
              mensagem: 'Selecione ao menos um amigo para o grupo.',
            },
          ],
        };
      }

      const grupoCriado = await conexao.execute(
        `INSERT INTO grupo (nome, criador_id)
         VALUES (:nome, :eu)
         RETURNING id INTO :grupoId`,
        {
          nome,
          eu,
          grupoId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      );
      const grupoId = grupoCriado.outBinds.grupoId[0];

      await conexao.execute(
        `INSERT INTO grupo_membro (grupo_id, usuario_id, papel)
         VALUES (:grupoId, :eu, 'CRIADOR')`,
        { grupoId, eu },
      );

      for (const usuarioId of validacaoMembros.validos) {
        await conexao.execute(
          `INSERT INTO grupo_membro (grupo_id, usuario_id, papel)
           VALUES (:grupoId, :usuarioId, 'MEMBRO')`,
          { grupoId, usuarioId },
        );
      }

      const conversaCriada = await conexao.execute(
        `INSERT INTO conversa (tipo, grupo_id)
         VALUES ('GRUPO', :grupoId)
         RETURNING id INTO :conversaId`,
        {
          grupoId,
          conversaId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      );
      const conversaId = conversaCriada.outBinds.conversaId[0];

      const linha = await buscaConversaResumo(conexao, conversaId, eu);
      const grupo = await grupoJson(conexao, grupoId);
      await conexao.commit();
      return { grupo, conversa: conversaDaLinha(linha) };
    });

    if (resposta.validacao) return validacao(res, resposta.validacao);
    return res.status(201).json(resposta);
  } catch (erro) {
    return tratarErro(res, erro, 'criação de grupo');
  }
});

// GET /grupos/:id
router.get('/grupos/:id', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'GRUPO_NAO_ENCONTRADO');
  }

  try {
    const membro = await db.executar(
      `SELECT 1 AS existe
         FROM grupo_membro
        WHERE grupo_id = :id AND usuario_id = :eu`,
      { id, eu },
    );
    if ((membro.rows || []).length === 0) {
      return responderPorCodigo(res, 404, 'GRUPO_NAO_ENCONTRADO');
    }

    const grupo = await db.comConexao((conexao) => grupoJson(conexao, id));
    if (!grupo) return responderPorCodigo(res, 404, 'GRUPO_NAO_ENCONTRADO');
    return res.status(200).json({ grupo });
  } catch (erro) {
    return tratarErro(res, erro, 'consulta de grupo');
  }
});

// POST /grupos/:id/membros
router.post('/grupos/:id/membros', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const erros = [];
  const ids = lerIdsGrupo((req.body || {}).usuarioIds, erros);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'GRUPO_NAO_ENCONTRADO');
  }
  if (erros.length) return validacao(res, erros);

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const grupoRes = await conexao.execute(
        `SELECT id, criador_id, membros_podem_adicionar
           FROM grupo
          WHERE id = :id`,
        { id },
      );
      const grupo = (grupoRes.rows || [])[0];
      if (!grupo) {
        return { erro: { status: 404, codigo: 'GRUPO_NAO_ENCONTRADO' } };
      }

      const membroRes = await conexao.execute(
        `SELECT 1 AS existe
           FROM grupo_membro
          WHERE grupo_id = :id AND usuario_id = :eu`,
        { id, eu },
      );
      if ((membroRes.rows || []).length === 0) {
        return { erro: { status: 404, codigo: 'GRUPO_NAO_ENCONTRADO' } };
      }

      const ehAdmin = grupo.CRIADOR_ID === eu;
      if (!ehAdmin && grupo.MEMBROS_PODEM_ADICIONAR !== 'S') {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      const validacaoMembros = await validaNovosMembros(conexao, eu, ids);
      if (validacaoMembros.erros.length) {
        return { validacao: validacaoMembros.erros };
      }

      const atuais = await conexao.execute(
        `SELECT usuario_id FROM grupo_membro WHERE grupo_id = :id`,
        { id },
      );
      const existentes = new Set(
        (atuais.rows || []).map((linha) => linha.USUARIO_ID),
      );
      const novos = validacaoMembros.validos.filter(
        (usuarioId) => !existentes.has(usuarioId),
      );
      if (novos.length === 0) {
        return {
          validacao: [
            {
              campo: 'usuarioIds',
              mensagem: 'Nenhum membro novo para adicionar.',
            },
          ],
        };
      }

      for (const usuarioId of novos) {
        await conexao.execute(
          `INSERT INTO grupo_membro (grupo_id, usuario_id, papel)
           VALUES (:id, :usuarioId, 'MEMBRO')`,
          { id, usuarioId },
        );
      }

      const grupoAtualizado = await grupoJson(conexao, id);
      await conexao.commit();
      return { grupo: grupoAtualizado };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    if (resposta.validacao) return validacao(res, resposta.validacao);
    return res.status(200).json(resposta);
  } catch (erro) {
    return tratarErro(res, erro, 'adição de membros ao grupo');
  }
});

// PATCH /grupos/:id  (configurações do grupo)
router.patch('/grupos/:id', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const corpo = req.body || {};

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'GRUPO_NAO_ENCONTRADO');
  }
  if (typeof corpo.membrosPodemAdicionar !== 'boolean') {
    return validacao(res, [
      {
        campo: 'membrosPodemAdicionar',
        mensagem: 'Informe true ou false para a permissão de convite.',
      },
    ]);
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const grupoRes = await conexao.execute(
        `SELECT id, criador_id FROM grupo WHERE id = :id FOR UPDATE`,
        { id },
      );
      const grupo = (grupoRes.rows || [])[0];
      if (!grupo) {
        return { erro: { status: 404, codigo: 'GRUPO_NAO_ENCONTRADO' } };
      }
      if (grupo.CRIADOR_ID !== eu) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      await conexao.execute(
        `UPDATE grupo
            SET membros_podem_adicionar = :flag
          WHERE id = :id`,
        { id, flag: corpo.membrosPodemAdicionar ? 'S' : 'N' },
      );
      const atualizado = await grupoJson(conexao, id);
      await conexao.commit();
      return { grupo: atualizado };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(200).json(resposta);
  } catch (erro) {
    return tratarErro(res, erro, 'atualização das configurações do grupo');
  }
});

// PATCH /grupos/:id/admin  (transferência de administração)
router.patch('/grupos/:id/admin', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const novoAdminId = Number((req.body || {}).usuarioId);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'GRUPO_NAO_ENCONTRADO');
  }
  if (!Number.isInteger(novoAdminId) || novoAdminId <= 0) {
    return validacao(res, [
      { campo: 'usuarioId', mensagem: 'Informe um membro válido.' },
    ]);
  }
  if (novoAdminId === eu) {
    return validacao(res, [
      {
        campo: 'usuarioId',
        mensagem: 'Escolha outro membro para receber a administração.',
      },
    ]);
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const grupoRes = await conexao.execute(
        `SELECT id, criador_id FROM grupo WHERE id = :id FOR UPDATE`,
        { id },
      );
      const grupo = (grupoRes.rows || [])[0];
      if (!grupo) {
        return { erro: { status: 404, codigo: 'GRUPO_NAO_ENCONTRADO' } };
      }
      if (grupo.CRIADOR_ID !== eu) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      const membroRes = await conexao.execute(
        `SELECT 1 AS existe
           FROM grupo_membro
          WHERE grupo_id = :id AND usuario_id = :novoAdminId`,
        { id, novoAdminId },
      );
      if ((membroRes.rows || []).length === 0) {
        return {
          erro: { status: 404, codigo: 'MEMBRO_NAO_ENCONTRADO' },
        };
      }

      await conexao.execute(
        `UPDATE grupo SET criador_id = :novoAdminId WHERE id = :id`,
        { id, novoAdminId },
      );
      await conexao.execute(
        `UPDATE grupo_membro
            SET papel = 'MEMBRO'
          WHERE grupo_id = :id AND usuario_id = :eu`,
        { id, eu },
      );
      await conexao.execute(
        `UPDATE grupo_membro
            SET papel = 'CRIADOR'
          WHERE grupo_id = :id AND usuario_id = :novoAdminId`,
        { id, novoAdminId },
      );

      const atualizado = await grupoJson(conexao, id);
      await conexao.commit();
      return { grupo: atualizado };
    });

    if (resposta.erro) {
      const mensagens = {
        GRUPO_NAO_ENCONTRADO: 'Grupo não encontrado.',
        MEMBRO_NAO_ENCONTRADO: 'O membro escolhido não está no grupo.',
        SEM_PERMISSAO: 'Apenas o administrador pode transferir a administração.',
      };
      return responderErro(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
        mensagens[resposta.erro.codigo] || 'Não foi possível transferir.',
      );
    }
    return res.status(200).json(resposta);
  } catch (erro) {
    return tratarErro(res, erro, 'transferência de administração');
  }
});

// DELETE /grupos/:id/membros/:usuarioId
router.delete('/grupos/:id/membros/:usuarioId', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const usuarioId = Number(req.params.usuarioId);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'GRUPO_NAO_ENCONTRADO');
  }
  if (!Number.isInteger(usuarioId) || usuarioId <= 0) {
    return validacao(res, [
      { campo: 'usuarioId', mensagem: 'Informe um membro válido.' },
    ]);
  }
  if (usuarioId === eu) {
    return validacao(res, [
      {
        campo: 'usuarioId',
        mensagem: 'Use "Sair do grupo" para remover a si mesmo.',
      },
    ]);
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const grupoRes = await conexao.execute(
        `SELECT id, criador_id FROM grupo WHERE id = :id FOR UPDATE`,
        { id },
      );
      const grupo = (grupoRes.rows || [])[0];
      if (!grupo) {
        return { erro: { status: 404, codigo: 'GRUPO_NAO_ENCONTRADO' } };
      }
      if (grupo.CRIADOR_ID !== eu) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      const removidos = await conexao.execute(
        `DELETE FROM grupo_membro
          WHERE grupo_id = :id AND usuario_id = :usuarioId`,
        { id, usuarioId },
      );
      if (!removidos.rowsAffected) {
        return {
          erro: { status: 404, codigo: 'MEMBRO_NAO_ENCONTRADO' },
        };
      }

      const atualizado = await grupoJson(conexao, id);
      await conexao.commit();
      return { grupo: atualizado };
    });

    if (resposta.erro) {
      return responderErro(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
        resposta.erro.codigo === 'SEM_PERMISSAO'
          ? 'Apenas o administrador pode remover membros.'
          : 'Membro não encontrado.',
      );
    }
    return res.status(200).json(resposta);
  } catch (erro) {
    return tratarErro(res, erro, 'remoção de membro do grupo');
  }
});

// POST /grupos/:id/sair
router.post('/grupos/:id/sair', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'GRUPO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const grupoRes = await conexao.execute(
        `SELECT id, criador_id FROM grupo WHERE id = :id`,
        { id },
      );
      const grupo = (grupoRes.rows || [])[0];
      if (!grupo) {
        return { erro: { status: 404, codigo: 'GRUPO_NAO_ENCONTRADO' } };
      }

      const membroRes = await conexao.execute(
        `SELECT papel FROM grupo_membro
          WHERE grupo_id = :id AND usuario_id = :eu`,
        { id, eu },
      );
      if ((membroRes.rows || []).length === 0) {
        return { erro: { status: 404, codigo: 'GRUPO_NAO_ENCONTRADO' } };
      }

      if (grupo.CRIADOR_ID === eu) {
        const proximoRes = await conexao.execute(
          `SELECT usuario_id
             FROM grupo_membro
            WHERE grupo_id = :id AND usuario_id <> :eu
            ORDER BY criado_em, usuario_id
            FETCH FIRST 1 ROWS ONLY`,
          { id, eu },
        );
        const proximo = (proximoRes.rows || [])[0];

        if (!proximo) {
          await conexao.execute(`DELETE FROM grupo WHERE id = :id`, { id });
          await conexao.commit();
          return { removido: true };
        }

        await conexao.execute(
          `UPDATE grupo SET criador_id = :proximo WHERE id = :id`,
          { id, proximo: proximo.USUARIO_ID },
        );
        await conexao.execute(
          `UPDATE grupo_membro SET papel = 'CRIADOR'
            WHERE grupo_id = :id AND usuario_id = :proximo`,
          { id, proximo: proximo.USUARIO_ID },
        );
      }

      await conexao.execute(
        `DELETE FROM grupo_membro
          WHERE grupo_id = :id AND usuario_id = :eu`,
        { id, eu },
      );
      await conexao.commit();
      return {};
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(204).send();
  } catch (erro) {
    return tratarErro(res, erro, 'saída de grupo');
  }
});

// POST /eventos/:id/chat
router.post('/eventos/:id/chat', autenticar, async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const oracledb = db.getOracle();
      if (!oracledb) throw new db.BancoIndisponivelError();

      const eventoRes = await conexao.execute(
        `SELECT id, titulo, criador_id, status
           FROM evento
          WHERE id = :id`,
        { id },
      );
      const evento = (eventoRes.rows || [])[0];
      if (!evento) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (evento.CRIADOR_ID !== eu) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }
      if (evento.STATUS === 'CANCELADO') {
        return { erro: { status: 409, codigo: 'EVENTO_CANCELADO' } };
      }

      const existente = await conexao.execute(
        `SELECT id FROM conversa WHERE evento_id = :id`,
        { id },
      );
      let conversaId = (existente.rows || [])[0]?.ID;
      let criada = false;

      if (!conversaId) {
        const nova = await conexao.execute(
          `INSERT INTO conversa (tipo, evento_id)
           VALUES ('EVENTO', :id)
           RETURNING id INTO :conversaId`,
          {
            id,
            conversaId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
          },
        );
        conversaId = nova.outBinds.conversaId[0];
        criada = true;
      }

      const linha = await buscaConversaResumo(conexao, conversaId, eu);
      await conexao.commit();
      return { conversa: conversaDaLinha(linha), criada };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res
      .status(resposta.criada ? 201 : 200)
      .json({ conversa: resposta.conversa });
  } catch (erro) {
    return tratarErro(res, erro, 'criação de chat de evento');
  }
});

// GET /eventos/:id/chat
router.get('/eventos/:id/chat', autenticar, async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const eventoRes = await conexao.execute(
        `SELECT e.id
           FROM evento e
          WHERE e.id = :id
            AND (e.criador_id = :eu
              OR EXISTS (
                SELECT 1
                  FROM convidado_evento ce
                 WHERE ce.evento_id = e.id AND ce.usuario_id = :eu
              ))`,
        { id, eu },
      );
      if ((eventoRes.rows || []).length === 0) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }

      const conversaRes = await conexao.execute(
        `SELECT id FROM conversa WHERE evento_id = :id`,
        { id },
      );
      const conversaId = (conversaRes.rows || [])[0]?.ID;
      if (!conversaId) {
        return { erro: { status: 404, codigo: 'CHAT_NAO_ENCONTRADO' } };
      }

      const linha = await buscaConversaResumo(conexao, conversaId, eu);
      return { conversa: conversaDaLinha(linha) };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(200).json({ conversa: resposta.conversa });
  } catch (erro) {
    return tratarErro(res, erro, 'consulta de chat de evento');
  }
});

module.exports = router;
