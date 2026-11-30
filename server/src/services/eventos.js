'use strict';

const db = require('../db');
const { responderErro } = require('../http');
const { iso, criarTratarErro } = require('./comum');
const { buscaUsuario, existeBloqueio, saoAmigos } = require('./usuarios');

const tratarErro = criarTratarErro('eventos');

const MIMES_IMAGEM_EVENTO = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const LIMITE_IMAGEM_EVENTO = 600 * 1024;

function mimeDaImagem(buffer) {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

const CAMPOS_EVENTO = `
  e.id,
  e.titulo,
  e.descricao,
  e.inicio_em,
  e.fim_em,
  e.criador_id,
  e.privado,
  e.permitir_membros_convidar,
  e.status,
  CASE WHEN e.imagem IS NOT NULL THEN 1 ELSE 0 END AS tem_imagem,
  e.imagem_atualizada_em,
  e.criado_em,
  e.atualizado_em,
  l.id                    AS local_id,
  l.nome                  AS local_nome,
  l.endereco              AS local_endereco,
  l.categoria             AS local_categoria,
  l.distancia_metros      AS local_distancia,
  l.latitude              AS local_latitude,
  l.longitude             AS local_longitude,
  l.catalogo_id           AS local_catalogo_id,
  u.nome                  AS criador_nome,
  u.username              AS criador_username,
  CASE WHEN EXISTS (
    SELECT 1 FROM convidado_evento c
     WHERE c.evento_id = e.id AND c.usuario_id = :eu
  ) THEN 1 ELSE 0 END AS sou_convidado,
  (SELECT c.rsvp FROM convidado_evento c
    WHERE c.evento_id = e.id AND c.usuario_id = :eu) AS meu_rsvp,
  (SELECT COUNT(*) FROM convidado_evento c
    WHERE c.evento_id = e.id AND c.rsvp = 'VOU') AS total_vou,
  (SELECT COUNT(*) FROM convidado_evento c
    WHERE c.evento_id = e.id AND c.rsvp = 'TALVEZ') AS total_talvez,
  (SELECT COUNT(*) FROM convidado_evento c
    WHERE c.evento_id = e.id AND c.rsvp IS NULL) AS total_sem_resposta
`;

const AMIZADE_COM_CRIADOR = `EXISTS (
  SELECT 1
    FROM amizade v_amz
   WHERE v_amz.status = 'A'
     AND (
       (v_amz.solicitante_id = :eu AND v_amz.destinatario_id = e.criador_id)
       OR
       (v_amz.destinatario_id = :eu AND v_amz.solicitante_id = e.criador_id)
     )
)`;

// Criador, convidados e amigos do criador quando o evento é aberto.
const VISIBILIDADE = `(
  e.criador_id = :eu
  OR EXISTS (
    SELECT 1 FROM convidado_evento c2
     WHERE c2.evento_id = e.id AND c2.usuario_id = :eu
  )
  OR (
    e.privado = 'N'
    AND e.status = 'CONFIRMADO'
    AND ${AMIZADE_COM_CRIADOR}
  )
)`;

// Apenas criador e convidados: usado em ações e em rascunhos.
const VISIBILIDADE_PARTICIPANTE = `(
  e.criador_id = :eu
  OR EXISTS (
    SELECT 1 FROM convidado_evento c2
     WHERE c2.evento_id = e.id AND c2.usuario_id = :eu
  )
)`;

function temCampo(corpo, campo) {
  return Object.prototype.hasOwnProperty.call(corpo, campo);
}

function textoObrigatorio(valor, campo, max, erros) {
  const texto = String(valor == null ? '' : valor).trim();
  if (!texto || texto.length > max) {
    erros.push({
      campo,
      mensagem: `Informe um texto entre 1 e ${max} caracteres.`,
    });
  }
  return texto || null;
}

function textoOpcional(valor, campo, max, erros) {
  if (valor == null) return null;
  if (typeof valor !== 'string') {
    erros.push({ campo, mensagem: 'Informe um texto válido.' });
    return null;
  }
  const texto = valor.trim();
  if (!texto) return null;
  if (texto.length > max) {
    erros.push({
      campo,
      mensagem: `Use no máximo ${max} caracteres.`,
    });
    return null;
  }
  return texto;
}

function lerData(valor, campo, erros) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) {
    erros.push({
      campo,
      mensagem: 'Informe uma data válida em ISO-8601.',
    });
    return null;
  }
  return data;
}

function lerBooleano(valor, campo, padrao, erros) {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'boolean') {
    erros.push({ campo, mensagem: 'Informe verdadeiro ou falso.' });
    return padrao;
  }
  return valor;
}

function lerLocal(valor, erros) {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (typeof valor !== 'object' || Array.isArray(valor)) {
    erros.push({ campo: 'local', mensagem: 'Informe um local válido.' });
    return null;
  }

  const nome = textoObrigatorio(valor.nome, 'local.nome', 160, erros);
  const endereco = textoOpcional(valor.endereco, 'local.endereco', 300, erros);
  const categoria = textoOpcional(
    valor.categoria,
    'local.categoria',
    60,
    erros,
  );

  const distanciaBruta = valor.distanciaMetros ?? valor.distancia_metros;
  let distanciaMetros = null;
  if (distanciaBruta != null) {
    const numero = Number(distanciaBruta);
    if (!Number.isFinite(numero) || numero < 0) {
      erros.push({
        campo: 'local.distanciaMetros',
        mensagem: 'Informe uma distância válida em metros.',
      });
    } else {
      distanciaMetros = numero;
    }
  }

  const latitude = numeroOuNulo(valor.latitude, -90, 90, 'local.latitude', erros);
  const longitude = numeroOuNulo(
    valor.longitude,
    -180,
    180,
    'local.longitude',
    erros,
  );

  const catalogoBruto = valor.catalogoId ?? valor.catalogo_id;
  let catalogoId = null;
  if (catalogoBruto != null) {
    const numero = Number(catalogoBruto);
    if (!Number.isInteger(numero) || numero <= 0) {
      erros.push({
        campo: 'local.catalogoId',
        mensagem: 'Informe um lugar válido do catálogo.',
      });
    } else {
      catalogoId = numero;
    }
  }

  return {
    nome,
    endereco,
    categoria,
    distanciaMetros,
    latitude,
    longitude,
    catalogoId,
  };
}

function numeroOuNulo(valor, minimo, maximo, campo, erros) {
  if (valor == null || valor === '') return null;
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero < minimo || numero > maximo) {
    erros.push({
      campo,
      mensagem: `Informe um número entre ${minimo} e ${maximo}.`,
    });
    return null;
  }
  return numero;
}

function lerConvidados(valor, erros) {
  if (valor === undefined || valor === null) return [];
  if (!Array.isArray(valor)) {
    erros.push({
      campo: 'convidadoIds',
      mensagem: 'Envie uma lista de usuários.',
    });
    return [];
  }

  const ids = [];
  for (const item of valor) {
    const id = Number(item);
    if (!Number.isInteger(id) || id <= 0) {
      erros.push({
        campo: 'convidadoIds',
        mensagem: 'A lista de convidados contém um usuário inválido.',
      });
      continue;
    }
    if (!ids.includes(id)) ids.push(id);
  }
  if (ids.length > 200) {
    erros.push({
      campo: 'convidadoIds',
      mensagem: 'Convide no máximo 200 pessoas por vez.',
    });
  }
  return ids;
}

function lerPessoas(valor, erros) {
  if (valor === undefined || valor === null || valor === '') return [];

  const entradas = Array.isArray(valor) ? valor : [valor];
  const ids = [];
  for (const entrada of entradas) {
    for (const parte of String(entrada).split(',')) {
      const texto = parte.trim();
      if (!texto) continue;
      const id = Number(texto);
      if (!Number.isInteger(id) || id <= 0) {
        erros.push({
          campo: 'pessoas',
          mensagem: 'Informe uma lista de usuários válidos.',
        });
        continue;
      }
      if (!ids.includes(id)) ids.push(id);
    }
  }
  if (ids.length > 50) {
    erros.push({
      campo: 'pessoas',
      mensagem: 'Selecione no máximo 50 pessoas por vez.',
    });
  }
  return ids;
}

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const LIMITE_DIAS_ENQUETE = 60;

function lerDia(valor, campo, erros) {
  const texto = String(valor == null ? '' : valor).trim();
  if (!RE_DATA.test(texto)) {
    erros.push({
      campo,
      mensagem: 'Informe a data no formato AAAA-MM-DD.',
    });
    return null;
  }

  const [ano, mes, dia] = texto.split('-').map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (
    data.getUTCFullYear() !== ano ||
    data.getUTCMonth() !== mes - 1 ||
    data.getUTCDate() !== dia
  ) {
    erros.push({ campo, mensagem: 'Informe uma data válida.' });
    return null;
  }
  return texto;
}

function lerHora(valor, campo, erros) {
  const texto = String(valor == null ? '' : valor).trim();
  if (!RE_HORA.test(texto)) {
    erros.push({ campo, mensagem: 'Informe o horário no formato HH:MM.' });
    return null;
  }
  return texto;
}

function lerDiasSemana(valor, erros) {
  if (!Array.isArray(valor) || valor.length === 0) {
    erros.push({
      campo: 'diasSemana',
      mensagem: 'Selecione ao menos um dia da semana.',
    });
    return [];
  }

  const dias = [];
  for (const item of valor) {
    const dia = Number(item);
    if (!Number.isInteger(dia) || dia < 1 || dia > 7) {
      erros.push({
        campo: 'diasSemana',
        mensagem: 'Os dias da semana devem estar entre 1 (segunda) e 7 (domingo).',
      });
      continue;
    }
    if (!dias.includes(dia)) dias.push(dia);
  }
  dias.sort((a, b) => a - b);
  return dias;
}

function lerOffsetFuso(valor, erros) {
  if (valor === undefined || valor === null || valor === '') return 0;
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero < -720 || numero > 840) {
    erros.push({
      campo: 'fusoOffsetMinutos',
      mensagem: 'Informe o fuso em minutos entre -720 e 840.',
    });
    return 0;
  }
  return numero;
}

function diaSemanaIso(data) {
  return ((data.getUTCDay() + 6) % 7) + 1;
}

function formataDia(data) {
  return data.toISOString().slice(0, 10);
}

function diasDoIntervalo(dataInicio, dataFim) {
  const [anoInicio, mesInicio, diaInicio] = dataInicio.split('-').map(Number);
  const [anoFim, mesFim, diaFim] = dataFim.split('-').map(Number);
  const cursor = new Date(Date.UTC(anoInicio, mesInicio - 1, diaInicio));
  const limite = new Date(Date.UTC(anoFim, mesFim - 1, diaFim));
  const dias = [];
  while (cursor <= limite) {
    dias.push(new Date(cursor.getTime()));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dias;
}

function lerVotos(valor, erros) {
  if (!Array.isArray(valor) || valor.length === 0) {
    erros.push({
      campo: 'votos',
      mensagem: 'Informe ao menos um voto de disponibilidade.',
    });
    return [];
  }

  const porOpcao = new Map();
  for (const item of valor) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      erros.push({ campo: 'votos', mensagem: 'Voto inválido.' });
      continue;
    }
    const opcaoId = Number(item.opcaoId);
    const status = String(item.status || '').trim().toUpperCase();
    if (!Number.isInteger(opcaoId) || opcaoId <= 0) {
      erros.push({
        campo: 'votos',
        mensagem: 'Informe uma opção de data válida.',
      });
      continue;
    }
    if (status !== 'DISPONIVEL' && status !== 'INDISPONIVEL') {
      erros.push({
        campo: 'votos',
        mensagem: 'O voto deve ser DISPONIVEL ou INDISPONIVEL.',
      });
      continue;
    }
    porOpcao.set(opcaoId, status);
  }

  return Array.from(porOpcao, ([opcaoId, status]) => ({ opcaoId, status }));
}

function melhorOpcao(opcoes) {
  if (!opcoes || opcoes.length === 0) return null;

  const agora = new Date();
  const hoje = Date.UTC(
    agora.getUTCFullYear(),
    agora.getUTCMonth(),
    agora.getUTCDate(),
  );
  const distancia = (opcao) => {
    const [ano, mes, dia] = opcao.data.split('-').map(Number);
    return Date.UTC(ano, mes - 1, dia) - hoje;
  };

  let melhor = opcoes[0];
  for (const opcao of opcoes.slice(1)) {
    if (opcao.disponiveis > melhor.disponiveis) {
      melhor = opcao;
      continue;
    }
    if (opcao.disponiveis < melhor.disponiveis) continue;

    const distanciaOpcao = Math.abs(distancia(opcao));
    const distanciaMelhor = Math.abs(distancia(melhor));
    if (distanciaOpcao < distanciaMelhor) {
      melhor = opcao;
      continue;
    }
    if (distanciaOpcao > distanciaMelhor) continue;

    // Empate exato: prefere a data futura e, depois, a mais cedo.
    const futuraOpcao = distancia(opcao) >= 0;
    const futuraMelhor = distancia(melhor) >= 0;
    if (futuraOpcao && !futuraMelhor) {
      melhor = opcao;
    } else if (futuraOpcao === futuraMelhor && opcao.data < melhor.data) {
      melhor = opcao;
    }
  }
  return melhor;
}

async function carregaEnquete(conexao, eventoId, eu) {
  const resultado = await conexao.execute(
    `SELECT id, evento_id,
            TO_CHAR(data_inicio, 'YYYY-MM-DD') AS data_inicio,
            TO_CHAR(data_fim, 'YYYY-MM-DD') AS data_fim,
            dias_semana, hora_inicio, hora_fim, fuso_offset_minutos
       FROM enquete_disponibilidade
      WHERE evento_id = :eventoId`,
    { eventoId },
  );
  const linha = (resultado.rows || [])[0];
  if (!linha) return null;

  const opcoesResultado = await conexao.execute(
    `SELECT o.id,
            TO_CHAR(o.data_opcao, 'YYYY-MM-DD') AS data_opcao,
            o.hora_inicio,
            o.hora_fim,
            NVL(SUM(CASE WHEN v.status = 'DISPONIVEL' THEN 1 ELSE 0 END), 0)
              AS disponiveis,
            NVL(SUM(CASE WHEN v.status = 'INDISPONIVEL' THEN 1 ELSE 0 END), 0)
              AS indisponiveis,
            MAX(CASE WHEN v.usuario_id = :eu THEN v.status END) AS meu_voto
       FROM opcao_disponibilidade o
       LEFT JOIN voto_disponibilidade v ON v.opcao_id = o.id
      WHERE o.enquete_id = :enqueteId
      GROUP BY o.id, o.data_opcao, o.hora_inicio, o.hora_fim
      ORDER BY o.data_opcao, o.hora_inicio`,
    { enqueteId: linha.ID, eu },
  );

  const opcoes = (opcoesResultado.rows || []).map((opcao) => {
    const disponiveis = Number(opcao.DISPONIVEIS || 0);
    const indisponiveis = Number(opcao.INDISPONIVEIS || 0);
    const totalVotos = disponiveis + indisponiveis;
    return {
      id: opcao.ID,
      data: opcao.DATA_OPCAO,
      horaInicio: opcao.HORA_INICIO,
      horaFim: opcao.HORA_FIM,
      disponiveis,
      indisponiveis,
      totalVotos,
      percentual:
        totalVotos === 0 ? 0 : Math.round((disponiveis * 100) / totalVotos),
      meuVoto: opcao.MEU_VOTO || null,
    };
  });

  return {
    id: linha.ID,
    eventoId: linha.EVENTO_ID,
    dataInicio: linha.DATA_INICIO,
    dataFim: linha.DATA_FIM,
    diasSemana: String(linha.DIAS_SEMANA || '')
      .split(',')
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item >= 1 && item <= 7),
    horaInicio: linha.HORA_INICIO,
    horaFim: linha.HORA_FIM,
    fusoOffsetMinutos: Number(linha.FUSO_OFFSET_MINUTOS || 0),
    opcoes,
  };
}

function localDaLinha(linha) {
  if (!linha.LOCAL_ID) return null;
  return {
    id: linha.LOCAL_ID,
    nome: linha.LOCAL_NOME,
    endereco: linha.LOCAL_ENDERECO,
    categoria: linha.LOCAL_CATEGORIA,
    distanciaMetros:
      linha.LOCAL_DISTANCIA == null ? null : Number(linha.LOCAL_DISTANCIA),
    latitude:
      linha.LOCAL_LATITUDE == null ? null : Number(linha.LOCAL_LATITUDE),
    longitude:
      linha.LOCAL_LONGITUDE == null ? null : Number(linha.LOCAL_LONGITUDE),
    catalogoId: linha.LOCAL_CATALOGO_ID || null,
  };
}

function eventoDaLinha(linha, eu) {
  const souCriador = linha.CRIADOR_ID === eu;
  const souConvidado =
    !souCriador && Number(linha.SOU_CONVIDADO || 0) === 1;

  return {
    id: linha.ID,
    titulo: linha.TITULO,
    descricao: linha.DESCRICAO,
    inicioEm: iso(linha.INICIO_EM),
    fimEm: iso(linha.FIM_EM),
    local: localDaLinha(linha),
    criador: {
      id: linha.CRIADOR_ID,
      nome: linha.CRIADOR_NOME,
      username: linha.CRIADOR_USERNAME,
    },
    privado: linha.PRIVADO === 'S',
    permitirMembrosConvidar: linha.PERMITIR_MEMBROS_CONVIDAR === 'S',
    status: linha.STATUS,
    temImagem: Number(linha.TEM_IMAGEM || 0) === 1,
    imagemAtualizadaEm: iso(linha.IMAGEM_ATUALIZADA_EM),
    criadoEm: iso(linha.CRIADO_EM),
    atualizadoEm: iso(linha.ATUALIZADO_EM),
    meuRsvp: linha.MEU_RSVP || null,
    souCriador,
    souConvidado,
    podeConvidar:
      (souCriador || souConvidado) &&
      (souCriador || linha.PERMITIR_MEMBROS_CONVIDAR === 'S'),
    contagem: {
      vou: Number(linha.TOTAL_VOU || 0),
      talvez: Number(linha.TOTAL_TALVEZ || 0),
      semResposta: Number(linha.TOTAL_SEM_RESPOSTA || 0),
    },
    convidados: [],
  };
}

async function insereLocal(conexao, local) {
  const oracledb = db.getOracle();
  if (!oracledb) throw new db.BancoIndisponivelError();

  const resultado = await conexao.execute(
    `INSERT INTO local
       (nome, endereco, categoria, distancia_metros, latitude, longitude,
        catalogo_id)
     VALUES
       (:nome, :endereco, :categoria, :distancia, :latitude, :longitude,
        :catalogoId)
     RETURNING id INTO :id`,
    {
      nome: local.nome,
      endereco: local.endereco,
      categoria: local.categoria,
      distancia: local.distanciaMetros,
      latitude: local.latitude,
      longitude: local.longitude,
      catalogoId: local.catalogoId,
      id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
    },
  );
  return resultado.outBinds.id[0];
}
async function contextoEvento(conexao, id, eu, { bloquear = false } = {}) {
  const resultado = await conexao.execute(
    `SELECT id, titulo, descricao, inicio_em, fim_em, local_id,
            criador_id, privado, permitir_membros_convidar, status
       FROM evento
      WHERE id = :id
      ${bloquear ? 'FOR UPDATE' : ''}`,
    { id },
  );
  const linha = (resultado.rows || [])[0];
  if (!linha) return null;

  const souCriador = linha.CRIADOR_ID === eu;
  let souConvidado = souCriador;
  if (!souCriador) {
    const convite = await conexao.execute(
      `SELECT 1 AS existe
         FROM convidado_evento
        WHERE evento_id = :id AND usuario_id = :eu`,
      { id, eu },
    );
    souConvidado = (convite.rows || []).length > 0;
  }

  if (!souCriador && !souConvidado) return null;

  return {
    linha,
    souCriador,
    souConvidado,
    podeConvidar:
      souCriador || linha.PERMITIR_MEMBROS_CONVIDAR === 'S',
  };
}

async function convidadosDoEvento(conexao, id) {
  const resultado = await conexao.execute(
    `SELECT c.usuario_id, c.papel, c.rsvp, c.criado_em, c.respondido_em,
            u.nome AS usuario_nome, u.username AS usuario_username,
            cb.id AS convidado_por_id,
            cb.nome AS convidado_por_nome,
            cb.username AS convidado_por_username
       FROM convidado_evento c
       JOIN usuario u ON u.id = c.usuario_id
       LEFT JOIN usuario cb ON cb.id = c.convidado_por
      WHERE c.evento_id = :id
      ORDER BY CASE c.papel WHEN 'CRIADOR' THEN 0 ELSE 1 END, u.nome`,
    { id },
  );

  return (resultado.rows || []).map((linha) => ({
    usuario: {
      id: linha.USUARIO_ID,
      nome: linha.USUARIO_NOME,
      username: linha.USUARIO_USERNAME,
    },
    papel: linha.PAPEL,
    rsvp: linha.RSVP || null,
    convidadoPor: linha.CONVIDADO_POR_ID
      ? {
          id: linha.CONVIDADO_POR_ID,
          nome: linha.CONVIDADO_POR_NOME,
          username: linha.CONVIDADO_POR_USERNAME,
        }
      : null,
    criadoEm: iso(linha.CRIADO_EM),
    respondidoEm: iso(linha.RESPONDIDO_EM),
  }));
}

async function eventoVisivel(conexao, id, eu) {
  const resultado = await conexao.execute(
    `SELECT 1 AS ok
       FROM evento e
      WHERE e.id = :id
        AND ${VISIBILIDADE}`,
    { id, eu },
  );
  return (resultado.rows || []).length > 0;
}

async function carregaEventoDetalhado(conexao, id, eu) {
  const resultado = await conexao.execute(
    `SELECT ${CAMPOS_EVENTO}
       FROM evento e
       JOIN usuario u ON u.id = e.criador_id
       LEFT JOIN local l ON l.id = e.local_id
      WHERE e.id = :id
        AND ${VISIBILIDADE}`,
    { id, eu },
  );
  const linha = (resultado.rows || [])[0];
  if (!linha) return null;

  const evento = eventoDaLinha(linha, eu);
  evento.convidados = await convidadosDoEvento(conexao, id);
  return evento;
}

async function adicionarConvidados(conexao, evento, eu, ids) {
  const adicionados = [];
  const ignorados = [];

  for (const usuarioId of ids) {
    if (usuarioId === evento.criadorId) {
      ignorados.push({ usuarioId, motivo: 'CRIADOR' });
      continue;
    }

    const alvo = await buscaUsuario(conexao, usuarioId);
    if (!alvo) {
      ignorados.push({ usuarioId, motivo: 'USUARIO_NAO_ENCONTRADO' });
      continue;
    }

    const jaConvidado = await conexao.execute(
      `SELECT 1 AS existe
         FROM convidado_evento
        WHERE evento_id = :eventoId AND usuario_id = :usuarioId`,
      { eventoId: evento.id, usuarioId },
    );
    if ((jaConvidado.rows || []).length > 0) {
      ignorados.push({ usuarioId, motivo: 'JA_CONVIDADO' });
      continue;
    }

    if (
      (await existeBloqueio(conexao, eu, usuarioId)) ||
      (await existeBloqueio(conexao, evento.criadorId, usuarioId))
    ) {
      ignorados.push({ usuarioId, motivo: 'BLOQUEADO' });
      continue;
    }

    if (!(await saoAmigos(conexao, eu, usuarioId))) {
      ignorados.push({ usuarioId, motivo: 'NAO_E_AMIGO' });
      continue;
    }

    await conexao.execute(
      `INSERT INTO convidado_evento (evento_id, usuario_id, convidado_por, papel)
       VALUES (:eventoId, :usuarioId, :eu, 'CONVIDADO')`,
      { eventoId: evento.id, usuarioId, eu },
    );
    adicionados.push(usuarioId);
  }

  return { adicionados, ignorados };
}

async function amigosDoUsuario(conexao, eu) {
  const resultado = await conexao.execute(
    `SELECT u.id
       FROM amizade a
       JOIN usuario u
         ON u.id = CASE
                     WHEN a.solicitante_id = :eu THEN a.destinatario_id
                     ELSE a.solicitante_id
                   END
      WHERE a.status = 'A'
        AND (a.solicitante_id = :eu OR a.destinatario_id = :eu)
      ORDER BY u.nome`,
    { eu },
  );
  return (resultado.rows || []).map((linha) => linha.ID);
}

function responderPorCodigo(res, status, codigo) {
  const mensagens = {
    EVENTO_NAO_ENCONTRADO: 'Evento não encontrado.',
    SEM_PERMISSAO: 'Você não tem permissão para esta ação.',
    EVENTO_CANCELADO: 'Este evento foi cancelado.',
    EVENTO_NAO_CONFIRMADO: 'O evento ainda não foi confirmado.',
    CONVIDADO_NAO_ENCONTRADO: 'Convidado não encontrado.',
    NAO_REMOVER_CRIADOR: 'O criador não pode ser removido do próprio evento.',
    CRIADOR_RSVP_FIXO: 'O criador do evento é sempre considerado confirmado.',
    ENQUETE_NAO_ENCONTRADA: 'Combinação de dias não encontrada.',
    ENQUETE_EXISTENTE: 'Este evento já tem uma combinação de dias.',
    EVENTO_NAO_ESTA_EM_RASCUNHO:
      'A combinação só pode ser alterada enquanto o evento está em rascunho.',
    SEM_DISPONIBILIDADE:
      'Nenhum participante marcou disponibilidade para a melhor data.',
    IMAGEM_NAO_ENCONTRADA: 'Este evento ainda não tem imagem.',
  };
  return responderErro(
    res,
    status,
    codigo,
    mensagens[codigo] || 'Não foi possível concluir a operação.',
  );
}


module.exports = {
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
};
