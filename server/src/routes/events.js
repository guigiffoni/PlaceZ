'use strict';

const express = require('express');
const db = require('../db');
const { autenticar } = require('../middleware/auth');
const { responderErro, bancoIndisponivel, validacao } = require('../http');

const router = express.Router();

// Só os prefixos de eventos exigem token; rotas desconhecidas continuam
// caindo no 404 global.
router.use('/eventos', autenticar);


const {
  MIMES_IMAGEM_EVENTO,
  LIMITE_IMAGEM_EVENTO,
  mimeDaImagem,
  CAMPOS_EVENTO,
  VISIBILIDADE,
  VISIBILIDADE_PARTICIPANTE,
  temCampo,
  textoObrigatorio,
  textoOpcional,
  lerData,
  lerBooleano,
  lerLocal,
  numeroOuNulo,
  lerConvidados,
  lerPessoas,
  lerDia,
  lerHora,
  lerDiasSemana,
  lerOffsetFuso,
  diaSemanaIso,
  formataDia,
  diasDoIntervalo,
  lerVotos,
  melhorOpcao,
  carregaEnquete,
  localDaLinha,
  eventoDaLinha,
  insereLocal,
  contextoEvento,
  convidadosDoEvento,
  eventoVisivel,
  carregaEventoDetalhado,
  adicionarConvidados,
  amigosDoUsuario,
  responderPorCodigo,
  tratarErro,
  iso,
} = require('../services/eventos');

router.get('/eventos', async (req, res) => {
  const eu = req.usuario.ID;
  const erros = [];
  const de = lerData(req.query.de, 'de', erros);
  const ate = lerData(req.query.ate, 'ate', erros);
  const pessoas = lerPessoas(req.query.pessoas, erros);

  if (de && ate && de > ate) {
    erros.push({ campo: 'ate', mensagem: 'A data final deve ser após a inicial.' });
  }
  if (erros.length) return validacao(res, erros);

  try {
    const binds = { eu };
    let filtros = '';
    if (de) {
      filtros += ' AND e.inicio_em >= :de';
      binds.de = de;
    }
    if (ate) {
      filtros += ' AND e.inicio_em <= :ate';
      binds.ate = ate;
    }
    if (pessoas.length > 0) {
      const marcadores = pessoas.map((_, indice) => `:pessoa${indice}`);
      filtros += ` AND EXISTS (
        SELECT 1 FROM convidado_evento cp
         WHERE cp.evento_id = e.id
           AND cp.usuario_id IN (${marcadores.join(', ')})
      )`;
      pessoas.forEach((id, indice) => {
        binds[`pessoa${indice}`] = id;
      });
    }

    const resultado = await db.executar(
      `SELECT ${CAMPOS_EVENTO}
         FROM evento e
         JOIN usuario u ON u.id = e.criador_id
         LEFT JOIN local l ON l.id = e.local_id
        WHERE ${VISIBILIDADE}
          AND e.status = 'CONFIRMADO'
          ${filtros}
        ORDER BY e.inicio_em ASC NULLS LAST, e.id ASC`,
      binds,
    );

    const eventos = (resultado.rows || []).map((linha) =>
      eventoDaLinha(linha, eu),
    );
    return res.status(200).json({ eventos });
  } catch (erro) {
    return tratarErro(res, erro, 'lista de eventos');
  }
});

// GET /calendario/pessoas-frequentes
router.get('/calendario/pessoas-frequentes', autenticar, async (req, res) => {
  const eu = req.usuario.ID;

  try {
    const resultado = await db.executar(
      `SELECT u.id AS usuario_id,
              u.nome,
              COUNT(DISTINCT c.evento_id) AS contagem
         FROM convidado_evento c
         JOIN evento e ON e.id = c.evento_id
         JOIN usuario u ON u.id = c.usuario_id
         JOIN amizade a
           ON a.status = 'A'
          AND ((a.solicitante_id = :eu AND a.destinatario_id = c.usuario_id)
            OR (a.destinatario_id = :eu AND a.solicitante_id = c.usuario_id))
        WHERE c.convidado_por = :eu
          AND c.papel = 'CONVIDADO'
          AND c.usuario_id <> :eu
          AND e.status <> 'CANCELADO'
          AND c.criado_em >= SYS_EXTRACT_UTC(SYSTIMESTAMP) - INTERVAL '30' DAY
        GROUP BY u.id, u.nome
        ORDER BY contagem DESC, u.nome ASC`,
      { eu },
    );

    const pessoas = (resultado.rows || []).map((linha) => ({
      usuarioId: linha.USUARIO_ID,
      nome: linha.NOME,
      contagem: Number(linha.CONTAGEM),
    }));

    return res.status(200).json({ pessoas });
  } catch (erro) {
    return tratarErro(res, erro, 'ranking de pessoas do calendário');
  }
});

// GET /eventos/rascunhos
router.get('/eventos/rascunhos', async (req, res) => {
  const eu = req.usuario.ID;

  try {
    const resultado = await db.executar(
      `SELECT ${CAMPOS_EVENTO}
         FROM evento e
         JOIN usuario u ON u.id = e.criador_id
         LEFT JOIN local l ON l.id = e.local_id
        WHERE ${VISIBILIDADE_PARTICIPANTE}
          AND e.status = 'RASCUNHO'
        ORDER BY e.criado_em DESC, e.id DESC`,
      { eu },
    );

    const eventos = (resultado.rows || []).map((linha) =>
      eventoDaLinha(linha, eu),
    );
    return res.status(200).json({ eventos });
  } catch (erro) {
    return tratarErro(res, erro, 'lista de rascunhos');
  }
});

// POST /eventos
router.post('/eventos', async (req, res) => {
  const eu = req.usuario.ID;
  const corpo = req.body || {};
  const erros = [];

  const titulo = textoObrigatorio(corpo.titulo, 'titulo', 160, erros);
  const descricao = textoOpcional(corpo.descricao, 'descricao', 2000, erros);
  let inicioEm = lerData(corpo.inicioEm, 'inicioEm', erros) ?? null;
  let fimEm = lerData(corpo.fimEm, 'fimEm', erros) ?? null;
  const local = lerLocal(corpo.local, erros) ?? null;
  const privado = lerBooleano(corpo.privado, 'privado', true, erros);
  const permitirMembrosConvidar = lerBooleano(
    corpo.permitirMembrosConvidar,
    'permitirMembrosConvidar',
    false,
    erros,
  );
  const rascunho = lerBooleano(corpo.rascunho, 'rascunho', false, erros);
  const convidadoIds = lerConvidados(corpo.convidadoIds, erros);

  if (rascunho) {
    inicioEm = null;
    fimEm = null;
  } else if (!inicioEm) {
    erros.push({
      campo: 'inicioEm',
      mensagem: 'Informe a data de início do evento.',
    });
  }

  if (inicioEm && fimEm && fimEm < inicioEm) {
    erros.push({
      campo: 'fimEm',
      mensagem: 'O fim deve ser posterior ao início.',
    });
  }
  if (erros.length) return validacao(res, erros);

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const oracledb = db.getOracle();
      if (!oracledb) throw new db.BancoIndisponivelError();

      const localId = local ? await insereLocal(conexao, local) : null;

      const criado = await conexao.execute(
        `INSERT INTO evento
           (titulo, descricao, inicio_em, fim_em, local_id, criador_id,
            privado, permitir_membros_convidar, status)
         VALUES
           (:titulo, :descricao, :inicioEm, :fimEm, :localId, :eu,
            :privado, :permitir, :status)
         RETURNING id INTO :id`,
        {
          titulo,
          descricao,
          inicioEm,
          fimEm,
          localId,
          eu,
          privado: privado ? 'S' : 'N',
          permitir: permitirMembrosConvidar ? 'S' : 'N',
          status: rascunho ? 'RASCUNHO' : 'CONFIRMADO',
          id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      );
      const id = criado.outBinds.id[0];

      await conexao.execute(
        `INSERT INTO convidado_evento
           (evento_id, usuario_id, convidado_por, papel, rsvp, respondido_em)
         VALUES (:id, :eu, :eu, 'CRIADOR', 'VOU', SYS_EXTRACT_UTC(SYSTIMESTAMP))`,
        { id, eu },
      );

      let adicionados = [];
      let ignorados = [];
      if (convidadoIds.length > 0) {
        const convite = await adicionarConvidados(
          conexao,
          { id, criadorId: eu },
          eu,
          convidadoIds,
        );
        adicionados = convite.adicionados;
        ignorados = convite.ignorados;
      }

      const evento = await carregaEventoDetalhado(conexao, id, eu);
      await conexao.commit();
      return {
        evento,
        convidadosAdicionados: adicionados,
        convidadosIgnorados: ignorados,
      };
    });

    return res.status(201).json(resposta);
  } catch (erro) {
    return tratarErro(res, erro, 'criação de evento');
  }
});

// GET /eventos/gerenciaveis  (eventos em que o usuário pode trocar o local)
router.get('/eventos/gerenciaveis', async (req, res) => {
  const eu = req.usuario.ID;

  try {
    const resultado = await db.executar(
      `SELECT e.id, e.titulo, e.inicio_em, e.status,
              l.nome AS local_nome
         FROM evento e
         LEFT JOIN local l ON l.id = e.local_id
        WHERE e.criador_id = :eu
          AND e.status <> 'CANCELADO'
        ORDER BY e.atualizado_em DESC, e.id DESC
        FETCH FIRST 5 ROWS ONLY`,
      { eu },
    );

    const eventos = (resultado.rows || []).map((linha) => ({
      id: linha.ID,
      titulo: linha.TITULO,
      inicioEm: iso(linha.INICIO_EM),
      status: linha.STATUS,
      localNome: linha.LOCAL_NOME || null,
    }));

    return res.status(200).json({ eventos });
  } catch (erro) {
    return tratarErro(res, erro, 'eventos gerenciáveis');
  }
});

// GET /eventos/:id
router.get('/eventos/:id', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const evento = await db.comConexao((conexao) =>
      carregaEventoDetalhado(conexao, id, eu),
    );
    if (!evento) {
      return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
    }
    return res.status(200).json({ evento });
  } catch (erro) {
    return tratarErro(res, erro, 'detalhe de evento');
  }
});

// GET /eventos/:id/imagem
router.get('/eventos/:id/imagem', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const visivel = await eventoVisivel(conexao, id, eu);
      if (!visivel) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }

      const resultado = await conexao.execute(
        `SELECT imagem, imagem_mime, imagem_atualizada_em
           FROM evento
          WHERE id = :id`,
        { id },
      );
      const linha = (resultado.rows || [])[0];
      let imagem = linha ? linha.IMAGEM : null;
      if (imagem && typeof imagem.getData === 'function') {
        imagem = await imagem.getData();
      }
      if (!imagem || imagem.length === 0) {
        return { erro: { status: 404, codigo: 'IMAGEM_NAO_ENCONTRADA' } };
      }

      return {
        imagem,
        mime: linha.IMAGEM_MIME || 'image/jpeg',
        atualizadaEm: linha.IMAGEM_ATUALIZADA_EM,
      };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }

    res.set('Content-Type', resposta.mime);
    res.set('Content-Length', String(resposta.imagem.length));
    res.set('Cache-Control', 'private, max-age=300');
    if (resposta.atualizadaEm) {
      res.set(
        'ETag',
        `"${new Date(resposta.atualizadaEm).getTime()}"`,
      );
    }
    return res.status(200).send(resposta.imagem);
  } catch (erro) {
    return tratarErro(res, erro, 'leitura da imagem do evento');
  }
});

// PUT /eventos/:id/imagem
router.put('/eventos/:id/imagem', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const corpo = req.body || {};
  const imagem = String(corpo.imagemBase64 || '').trim();
  let mime = String(corpo.mime || 'image/jpeg').trim().toLowerCase();

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }
  if (!imagem) {
    return validacao(res, [
      { campo: 'imagemBase64', mensagem: 'Envie uma imagem.' },
    ]);
  }
  if (!MIMES_IMAGEM_EVENTO.has(mime)) {
    return validacao(res, [
      { campo: 'mime', mensagem: 'Use image/jpeg, image/png ou image/webp.' },
    ]);
  }

  const buffer = Buffer.from(imagem, 'base64');
  if (buffer.length === 0 || buffer.length > LIMITE_IMAGEM_EVENTO) {
    return validacao(res, [
      {
        campo: 'imagemBase64',
        mensagem: 'A imagem deve ter no máximo 600 KB.',
      },
    ]);
  }

  const mimeDetectado = mimeDaImagem(buffer);
  if (!mimeDetectado) {
    return validacao(res, [
      {
        campo: 'imagemBase64',
        mensagem: 'Envie uma imagem JPEG, PNG ou WebP válida.',
      },
    ]);
  }
  mime = mimeDetectado;

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu, {
        bloquear: true,
      });
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (!contexto.souCriador) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      await conexao.execute(
        `UPDATE evento
            SET imagem = :imagem,
                imagem_mime = :mime,
                imagem_atualizada_em = SYS_EXTRACT_UTC(SYSTIMESTAMP)
          WHERE id = :id`,
        { id, imagem: buffer, mime },
      );
      const atualizado = await conexao.execute(
        `SELECT imagem_atualizada_em
           FROM evento
          WHERE id = :id`,
        { id },
      );
      await conexao.commit();

      return {
        temImagem: true,
        atualizadaEm: iso(
          (atualizado.rows || [])[0]?.IMAGEM_ATUALIZADA_EM,
        ),
      };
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
    return tratarErro(res, erro, 'gravação da imagem do evento');
  }
});

// DELETE /eventos/:id/imagem
router.delete('/eventos/:id/imagem', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu, {
        bloquear: true,
      });
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (!contexto.souCriador) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      await conexao.execute(
        `UPDATE evento
            SET imagem = NULL,
                imagem_mime = NULL,
                imagem_atualizada_em = NULL
          WHERE id = :id`,
        { id },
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
    return tratarErro(res, erro, 'remoção da imagem do evento');
  }
});

// PATCH /eventos/:id
router.patch('/eventos/:id', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  const corpo = req.body || {};
  const erros = [];

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu, {
        bloquear: true,
      });
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (!contexto.souCriador) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      const atual = contexto.linha;
      let titulo = atual.TITULO;
      if (temCampo(corpo, 'titulo')) {
        titulo = textoObrigatorio(corpo.titulo, 'titulo', 160, erros);
      }

      let descricao = atual.DESCRICAO;
      if (temCampo(corpo, 'descricao')) {
        descricao = textoOpcional(corpo.descricao, 'descricao', 2000, erros);
      }

      let inicioEm = atual.INICIO_EM;
      if (temCampo(corpo, 'inicioEm')) {
        const lida = lerData(corpo.inicioEm, 'inicioEm', erros);
        inicioEm = lida === undefined ? atual.INICIO_EM : lida;
      }

      let fimEm = atual.FIM_EM;
      if (temCampo(corpo, 'fimEm')) {
        const lida = lerData(corpo.fimEm, 'fimEm', erros);
        fimEm = lida === undefined ? atual.FIM_EM : lida;
      }

      let localId = atual.LOCAL_ID;
      if (temCampo(corpo, 'local')) {
        const local = lerLocal(corpo.local, erros);
        if (local === null || local === undefined) {
          localId = null;
        } else {
          localId = await insereLocal(conexao, local);
        }
      }

      if (inicioEm && fimEm && fimEm < inicioEm) {
        erros.push({
          campo: 'fimEm',
          mensagem: 'O fim deve ser posterior ao início.',
        });
      }
      if (erros.length) return { validacao: erros };

      await conexao.execute(
        `UPDATE evento
            SET titulo = :titulo,
                descricao = :descricao,
                inicio_em = :inicioEm,
                fim_em = :fimEm,
                local_id = :localId,
                atualizado_em = SYS_EXTRACT_UTC(SYSTIMESTAMP)
          WHERE id = :id`,
        { titulo, descricao, inicioEm, fimEm, localId, id },
      );

      const evento = await carregaEventoDetalhado(conexao, id, eu);
      await conexao.commit();
      return { evento };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    if (resposta.validacao) return validacao(res, resposta.validacao);
    return res.status(200).json({ evento: resposta.evento });
  } catch (erro) {
    return tratarErro(res, erro, 'edição de evento');
  }
});

// DELETE /eventos/:id  (cancelamento pelo criador)
router.delete('/eventos/:id', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu, {
        bloquear: true,
      });
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (!contexto.souCriador) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      if (contexto.linha.STATUS !== 'CANCELADO') {
        await conexao.execute(
          `UPDATE evento
              SET status = 'CANCELADO',
                  atualizado_em = SYS_EXTRACT_UTC(SYSTIMESTAMP)
            WHERE id = :id`,
          { id },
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
    return tratarErro(res, erro, 'cancelamento de evento');
  }
});

// PATCH /eventos/:id/config
router.patch('/eventos/:id/config', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const corpo = req.body || {};

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  const erros = [];
  const temPrivado = temCampo(corpo, 'privado');
  const temPermissao = temCampo(corpo, 'permitirMembrosConvidar');

  if (!temPrivado && !temPermissao) {
    erros.push({
      campo: 'config',
      mensagem: 'Informe privacidade ou permissão de convite.',
    });
  }
  const privado = temPrivado
    ? lerBooleano(corpo.privado, 'privado', true, erros)
    : null;
  const permitir = temPermissao
    ? lerBooleano(
        corpo.permitirMembrosConvidar,
        'permitirMembrosConvidar',
        false,
        erros,
      )
    : null;

  if (erros.length) return validacao(res, erros);

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu, {
        bloquear: true,
      });
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (!contexto.souCriador) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      await conexao.execute(
        `UPDATE evento
            SET privado = :privado,
                permitir_membros_convidar = :permitir,
                atualizado_em = SYS_EXTRACT_UTC(SYSTIMESTAMP)
          WHERE id = :id`,
        {
          id,
          privado:
            privado == null
              ? contexto.linha.PRIVADO
              : privado
                ? 'S'
                : 'N',
          permitir:
            permitir == null
              ? contexto.linha.PERMITIR_MEMBROS_CONVIDAR
              : permitir
                ? 'S'
                : 'N',
        },
      );

      const evento = await carregaEventoDetalhado(conexao, id, eu);
      await conexao.commit();
      return { evento };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(200).json({ evento: resposta.evento });
  } catch (erro) {
    return tratarErro(res, erro, 'configuração de evento');
  }
});

// POST /eventos/:id/convidados
router.post('/eventos/:id/convidados', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const erros = [];
  const convidadoIds = lerConvidados(
    (req.body || {}).usuarioIds ?? (req.body || {}).convidadoIds,
    erros,
  );

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }
  if (convidadoIds.length === 0 && erros.length === 0) {
    erros.push({
      campo: 'usuarioIds',
      mensagem: 'Selecione ao menos um amigo para convidar.',
    });
  }
  if (erros.length) return validacao(res, erros);

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu);
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (contexto.linha.STATUS === 'CANCELADO') {
        return { erro: { status: 409, codigo: 'EVENTO_CANCELADO' } };
      }
      if (!contexto.podeConvidar) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      const convite = await adicionarConvidados(
        conexao,
        { id, criadorId: contexto.linha.CRIADOR_ID },
        eu,
        convidadoIds,
      );
      const evento = await carregaEventoDetalhado(conexao, id, eu);
      await conexao.commit();
      return { evento, ...convite };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(200).json({
      evento: resposta.evento,
      adicionados: resposta.adicionados,
      ignorados: resposta.ignorados,
    });
  } catch (erro) {
    return tratarErro(res, erro, 'convite de participantes');
  }
});

// POST /eventos/:id/convidados/todos
router.post('/eventos/:id/convidados/todos', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu);
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (contexto.linha.STATUS === 'CANCELADO') {
        return { erro: { status: 409, codigo: 'EVENTO_CANCELADO' } };
      }
      if (!contexto.podeConvidar) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      const amigos = await amigosDoUsuario(conexao, eu);
      const convite = await adicionarConvidados(
        conexao,
        { id, criadorId: contexto.linha.CRIADOR_ID },
        eu,
        amigos,
      );
      const evento = await carregaEventoDetalhado(conexao, id, eu);
      await conexao.commit();
      return { evento, ...convite };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(200).json({
      evento: resposta.evento,
      adicionados: resposta.adicionados,
      ignorados: resposta.ignorados,
    });
  } catch (erro) {
    return tratarErro(res, erro, 'convite em massa');
  }
});

// DELETE /eventos/:id/convidados/:usuarioId
router.delete('/eventos/:id/convidados/:usuarioId', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const usuarioId = Number(req.params.usuarioId);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }
  if (!Number.isInteger(usuarioId) || usuarioId <= 0) {
    return responderPorCodigo(res, 404, 'CONVIDADO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu);
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (contexto.linha.STATUS === 'CANCELADO') {
        return { erro: { status: 409, codigo: 'EVENTO_CANCELADO' } };
      }
      if (usuarioId === contexto.linha.CRIADOR_ID) {
        return { erro: { status: 400, codigo: 'NAO_REMOVER_CRIADOR' } };
      }
      if (!contexto.souCriador && usuarioId !== eu) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }

      const removido = await conexao.execute(
        `DELETE FROM convidado_evento
          WHERE evento_id = :id AND usuario_id = :usuarioId`,
        { id, usuarioId },
      );
      if (removido.rowsAffected === 0) {
        return { erro: { status: 404, codigo: 'CONVIDADO_NAO_ENCONTRADO' } };
      }

      const evento = await carregaEventoDetalhado(conexao, id, eu);
      await conexao.commit();
      return { evento };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    if (!resposta.evento) return res.status(204).send();
    return res.status(200).json({ evento: resposta.evento });
  } catch (erro) {
    return tratarErro(res, erro, 'remoção de convidado');
  }
});

// PATCH /eventos/:id/rsvp
router.patch('/eventos/:id/rsvp', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);
  const rsvp = String((req.body || {}).rsvp || '').trim().toUpperCase();

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }
  if (rsvp !== 'VOU' && rsvp !== 'TALVEZ') {
    return validacao(res, [
      {
        campo: 'rsvp',
        mensagem: 'Informe VOU ou TALVEZ.',
      },
    ]);
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu, {
        bloquear: true,
      });
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (contexto.linha.STATUS === 'RASCUNHO') {
        return { erro: { status: 409, codigo: 'EVENTO_NAO_CONFIRMADO' } };
      }
      if (contexto.linha.STATUS !== 'CONFIRMADO') {
        return { erro: { status: 409, codigo: 'EVENTO_CANCELADO' } };
      }
      if (contexto.souCriador && rsvp !== 'VOU') {
        return { erro: { status: 400, codigo: 'CRIADOR_RSVP_FIXO' } };
      }

      await conexao.execute(
        `UPDATE convidado_evento
            SET rsvp = :rsvp,
                respondido_em = SYS_EXTRACT_UTC(SYSTIMESTAMP)
          WHERE evento_id = :id AND usuario_id = :eu`,
        { rsvp, id, eu },
      );

      const evento = await carregaEventoDetalhado(conexao, id, eu);
      await conexao.commit();
      return { evento };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(200).json({ evento: resposta.evento });
  } catch (erro) {
    return tratarErro(res, erro, 'resposta de RSVP');
  }
});

// POST /eventos/:id/enquete
router.post('/eventos/:id/enquete', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  const corpo = req.body || {};
  const regenerar = corpo.regerar === true;
  const erros = [];
  const dataInicio = lerDia(corpo.dataInicio, 'dataInicio', erros);
  const dataFim = lerDia(corpo.dataFim, 'dataFim', erros);
  const diasSemana = lerDiasSemana(corpo.diasSemana, erros);
  const horaInicio = lerHora(corpo.horaInicio, 'horaInicio', erros);
  const horaFim = lerHora(corpo.horaFim, 'horaFim', erros);
  const fusoOffsetMinutos = lerOffsetFuso(corpo.fusoOffsetMinutos, erros);

  if (dataInicio && dataFim && dataFim < dataInicio) {
    erros.push({
      campo: 'dataFim',
      mensagem: 'A data final deve ser igual ou posterior à inicial.',
    });
  }
  if (horaInicio && horaFim && horaFim <= horaInicio) {
    erros.push({
      campo: 'horaFim',
      mensagem: 'O horário final deve ser posterior ao inicial.',
    });
  }
  if (erros.length) return validacao(res, erros);

  const dias = diasDoIntervalo(dataInicio, dataFim);
  if (dias.length > LIMITE_DIAS_ENQUETE) {
    return validacao(res, [
      {
        campo: 'dataFim',
        mensagem: `O intervalo pode ter no máximo ${LIMITE_DIAS_ENQUETE} dias.`,
      },
    ]);
  }
  const opcoes = dias
    .filter((data) => diasSemana.includes(diaSemanaIso(data)))
    .map(formataDia);
  if (opcoes.length === 0) {
    return validacao(res, [
      {
        campo: 'diasSemana',
        mensagem: 'Nenhuma data do intervalo corresponde aos dias escolhidos.',
      },
    ]);
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const oracledb = db.getOracle();
      if (!oracledb) throw new db.BancoIndisponivelError();

      const contexto = await contextoEvento(conexao, id, eu, {
        bloquear: true,
      });
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (!contexto.souCriador) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }
      if (contexto.linha.STATUS !== 'RASCUNHO') {
        return {
          erro: { status: 409, codigo: 'EVENTO_NAO_ESTA_EM_RASCUNHO' },
        };
      }

      const existente = await conexao.execute(
        `SELECT 1 AS existe
           FROM enquete_disponibilidade
          WHERE evento_id = :id`,
        { id },
      );
      if ((existente.rows || []).length > 0) {
        if (!regenerar) {
          return { erro: { status: 409, codigo: 'ENQUETE_EXISTENTE' } };
        }
        await conexao.execute(
          `DELETE FROM enquete_disponibilidade WHERE evento_id = :id`,
          { id },
        );
      }

      const criado = await conexao.execute(
        `INSERT INTO enquete_disponibilidade
           (evento_id, data_inicio, data_fim, dias_semana,
            hora_inicio, hora_fim, fuso_offset_minutos)
         VALUES
           (:id, TO_DATE(:dataInicio, 'YYYY-MM-DD'),
            TO_DATE(:dataFim, 'YYYY-MM-DD'), :diasSemana,
            :horaInicio, :horaFim, :fuso)
         RETURNING id INTO :enqueteId`,
        {
          id,
          dataInicio,
          dataFim,
          diasSemana: diasSemana.join(','),
          horaInicio,
          horaFim,
          fuso: fusoOffsetMinutos,
          enqueteId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
        },
      );
      const enqueteId = criado.outBinds.enqueteId[0];

      for (const data of opcoes) {
        await conexao.execute(
          `INSERT INTO opcao_disponibilidade
             (enquete_id, data_opcao, hora_inicio, hora_fim)
           VALUES
             (:enqueteId, TO_DATE(:data, 'YYYY-MM-DD'), :horaInicio, :horaFim)`,
          { enqueteId, data, horaInicio, horaFim },
        );
      }

      const enquete = await carregaEnquete(conexao, id, eu);
      await conexao.commit();
      return { enquete, melhorDia: melhorOpcao(enquete.opcoes) };
    });

    if (resposta.erro) {
      return responderPorCodigo(
        res,
        resposta.erro.status,
        resposta.erro.codigo,
      );
    }
    return res.status(regenerar ? 200 : 201).json(resposta);
  } catch (erro) {
    return tratarErro(
      res,
      erro,
      regenerar ? 'regeneração de combinação de dias' : 'criação de combinação de dias',
    );
  }
});

// GET /eventos/:id/enquete
router.get('/eventos/:id/enquete', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu);
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      const enquete = await carregaEnquete(conexao, id, eu);
      if (!enquete) {
        return { erro: { status: 404, codigo: 'ENQUETE_NAO_ENCONTRADA' } };
      }
      return { enquete, melhorDia: melhorOpcao(enquete.opcoes) };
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
    return tratarErro(res, erro, 'consulta de combinação de dias');
  }
});

// PUT /eventos/:id/enquete/votos
router.put('/eventos/:id/enquete/votos', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  const erros = [];
  const votos = lerVotos((req.body || {}).votos, erros);
  if (erros.length) return validacao(res, erros);

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu);
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (contexto.linha.STATUS !== 'RASCUNHO') {
        return {
          erro: { status: 409, codigo: 'EVENTO_NAO_ESTA_EM_RASCUNHO' },
        };
      }

      const enquete = await carregaEnquete(conexao, id, eu);
      if (!enquete) {
        return { erro: { status: 404, codigo: 'ENQUETE_NAO_ENCONTRADA' } };
      }

      const idsValidos = new Set(enquete.opcoes.map((opcao) => opcao.id));
      const invalidos = votos
        .filter((voto) => !idsValidos.has(voto.opcaoId))
        .map((voto) => voto.opcaoId);
      if (invalidos.length > 0) {
        return {
          validacao: [
            {
              campo: 'votos',
              mensagem: `Opções inválidas para esta combinação: ${invalidos.join(', ')}.`,
            },
          ],
        };
      }

      for (const voto of votos) {
        const atualizado = await conexao.execute(
          `UPDATE voto_disponibilidade
              SET status = :status,
                  atualizado_em = SYS_EXTRACT_UTC(SYSTIMESTAMP)
            WHERE opcao_id = :opcaoId AND usuario_id = :eu`,
          { status: voto.status, opcaoId: voto.opcaoId, eu },
        );
        if (atualizado.rowsAffected === 0) {
          await conexao.execute(
            `INSERT INTO voto_disponibilidade
               (opcao_id, usuario_id, status)
             VALUES
               (:opcaoId, :eu, :status)`,
            { opcaoId: voto.opcaoId, eu, status: voto.status },
          );
        }
      }

      const atualizada = await carregaEnquete(conexao, id, eu);
      await conexao.commit();
      return {
        enquete: atualizada,
        melhorDia: melhorOpcao(atualizada.opcoes),
      };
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
    return tratarErro(res, erro, 'voto de disponibilidade');
  }
});

// GET /eventos/:id/enquete/melhor-dia
router.get('/eventos/:id/enquete/melhor-dia', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu);
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      const enquete = await carregaEnquete(conexao, id, eu);
      if (!enquete) {
        return { erro: { status: 404, codigo: 'ENQUETE_NAO_ENCONTRADA' } };
      }
      return { melhorDia: melhorOpcao(enquete.opcoes) };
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
    return tratarErro(res, erro, 'melhor dia da combinação');
  }
});

// POST /eventos/:id/enquete/aplicar-melhor-dia
router.post('/eventos/:id/enquete/aplicar-melhor-dia', async (req, res) => {
  const eu = req.usuario.ID;
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  }

  try {
    const resposta = await db.comConexao(async (conexao) => {
      const contexto = await contextoEvento(conexao, id, eu, {
        bloquear: true,
      });
      if (!contexto) {
        return { erro: { status: 404, codigo: 'EVENTO_NAO_ENCONTRADO' } };
      }
      if (!contexto.souCriador) {
        return { erro: { status: 403, codigo: 'SEM_PERMISSAO' } };
      }
      if (contexto.linha.STATUS !== 'RASCUNHO') {
        return {
          erro: { status: 409, codigo: 'EVENTO_NAO_ESTA_EM_RASCUNHO' },
        };
      }

      const enquete = await carregaEnquete(conexao, id, eu);
      if (!enquete) {
        return { erro: { status: 404, codigo: 'ENQUETE_NAO_ENCONTRADA' } };
      }

      const melhor = melhorOpcao(enquete.opcoes);
      if (!melhor || melhor.disponiveis === 0) {
        return { erro: { status: 409, codigo: 'SEM_DISPONIBILIDADE' } };
      }

      const [ano, mes, dia] = melhor.data.split('-').map(Number);
      const [horaInicio, minutoInicio] = melhor.horaInicio.split(':').map(Number);
      const [horaFim, minutoFim] = melhor.horaFim.split(':').map(Number);
      const offset = enquete.fusoOffsetMinutos;
      const inicioEm = new Date(
        Date.UTC(ano, mes - 1, dia, horaInicio, minutoInicio) - offset * 60000,
      );
      const fimEm = new Date(
        Date.UTC(ano, mes - 1, dia, horaFim, minutoFim) - offset * 60000,
      );

      await conexao.execute(
        `UPDATE evento
            SET inicio_em = :inicioEm,
                fim_em = :fimEm,
                status = 'CONFIRMADO',
                atualizado_em = SYS_EXTRACT_UTC(SYSTIMESTAMP)
          WHERE id = :id`,
        { inicioEm, fimEm, id },
      );

      const evento = await carregaEventoDetalhado(conexao, id, eu);
      const atualizada = await carregaEnquete(conexao, id, eu);
      await conexao.commit();
      return {
        evento,
        enquete: atualizada,
        melhorDia: melhorOpcao(atualizada.opcoes),
      };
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
    return tratarErro(res, erro, 'aplicação do melhor dia');
  }
});

module.exports = router;
