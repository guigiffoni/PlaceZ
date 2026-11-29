'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  melhorOpcao,
  diasDoIntervalo,
  diaSemanaIso,
  formataDia,
  lerDia,
  lerHora,
  lerDiasSemana,
  lerOffsetFuso,
  lerVotos,
  localDaLinha,
  eventoDaLinha,
  responderPorCodigo,
} = require('../src/services/eventos');

const {
  conversaDaLinha,
  mensagemDaLinha,
} = require('../src/services/chat');

function respostaFalsa() {
  return {
    statusCode: null,
    corpo: null,
    status(codigo) {
      this.statusCode = codigo;
      return this;
    },
    json(corpo) {
      this.corpo = corpo;
      return this;
    },
  };
}

test('melhorOpcao prefere mais disponiveis e, no empate, a data mais proxima', () => {
  const opcoes = [
    { data: '2099-01-10', disponiveis: 3 },
    { data: '2099-01-05', disponiveis: 3 },
    { data: '2099-01-20', disponiveis: 4 },
  ];
  assert.equal(melhorOpcao(opcoes).data, '2099-01-20');

  const empate = melhorOpcao([
    { data: '2099-01-10', disponiveis: 3 },
    { data: '2099-01-05', disponiveis: 3 },
  ]);
  assert.equal(empate.data, '2099-01-05');
  assert.equal(melhorOpcao([]), null);
});

test('diasDoIntervalo inclui as duas pontas', () => {
  const dias = diasDoIntervalo('2099-01-01', '2099-01-03');
  assert.deepEqual(
    dias.map(formataDia),
    ['2099-01-01', '2099-01-02', '2099-01-03'],
  );
});

test('diaSemanaIso segue segunda=1 e domingo=7', () => {
  assert.equal(diaSemanaIso(new Date(Date.UTC(2026, 10, 29))), 7);
  assert.equal(diaSemanaIso(new Date(Date.UTC(2026, 10, 30))), 1);
});

test('lerDia valida data real e formato', () => {
  const erros = [];
  assert.equal(lerDia('2026-11-29', 'dataInicio', erros), '2026-11-29');
  assert.deepEqual(erros, []);

  const invalidos = [];
  assert.equal(lerDia('2026-02-30', 'dataInicio', invalidos), null);
  assert.equal(lerDia('29/11/2026', 'dataInicio', invalidos), null);
  assert.equal(invalidos.length, 2);
});

test('lerHora, lerDiasSemana e lerOffsetFuso validam e normalizam', () => {
  const erros = [];
  assert.equal(lerHora('19:00', 'horaInicio', erros), '19:00');
  assert.equal(lerHora('24:00', 'horaInicio', erros), null);

  assert.deepEqual(lerDiasSemana([7, 1, 7, 8], erros), [1, 7]);
  assert.equal(lerOffsetFuso(-180, erros), -180);
  assert.equal(lerOffsetFuso(900, erros), 0);
  assert.ok(erros.length >= 3);
});

test('lerVotos deduplica opcao e rejeita status invalido', () => {
  const erros = [];
  const votos = lerVotos(
    [
      { opcaoId: 1, status: 'disponivel' },
      { opcaoId: 1, status: 'INDISPONIVEL' },
      { opcaoId: 0, status: 'DISPONIVEL' },
      { opcaoId: 2, status: 'TALVEZ' },
    ],
    erros,
  );
  assert.deepEqual(votos, [{ opcaoId: 1, status: 'INDISPONIVEL' }]);
  assert.equal(erros.length, 2);
});

test('localDaLinha e eventoDaLinha preservam os campos do contrato', () => {
  assert.equal(localDaLinha({}), null);

  const linha = {
    ID: 10,
    TITULO: 'Happy hour',
    DESCRICAO: 'Encontro',
    INICIO_EM: new Date('2026-11-29T22:00:00.000Z'),
    FIM_EM: new Date('2026-11-30T01:00:00.000Z'),
    LOCAL_ID: 2,
    LOCAL_NOME: 'Mercado Novo',
    LOCAL_ENDERECO: 'Av. Oiapoque',
    LOCAL_CATEGORIA: 'Mercado',
    LOCAL_DISTANCIA: 500,
    LOCAL_LATITUDE: -19.92,
    LOCAL_LONGITUDE: -43.94,
    LOCAL_CATALOGO_ID: 2,
    CRIADOR_ID: 23,
    CRIADOR_NOME: 'Apogeu',
    CRIADOR_USERNAME: 'apogeu',
    PRIVADO: 'S',
    PERMITIR_MEMBROS_CONVIDAR: 'N',
    STATUS: 'CONFIRMADO',
    TEM_IMAGEM: 0,
    TOTAL_VOU: 3,
    TOTAL_TALVEZ: 1,
    TOTAL_SEM_RESPOSTA: 0,
  };
  const evento = eventoDaLinha(linha, 23);
  assert.equal(evento.titulo, 'Happy hour');
  assert.equal(evento.local.nome, 'Mercado Novo');
  assert.equal(evento.criador.username, 'apogeu');
  assert.equal(evento.souCriador, true);
  assert.equal(evento.podeConvidar, true);
  assert.deepEqual(evento.contagem, { vou: 3, talvez: 1, semResposta: 0 });
});

test('responderPorCodigo usa o envelope de erro', () => {
  const res = respostaFalsa();
  responderPorCodigo(res, 404, 'EVENTO_NAO_ENCONTRADO');
  assert.equal(res.statusCode, 404);
  assert.equal(res.corpo.error.code, 'EVENTO_NAO_ENCONTRADO');
});

test('serializacao de conversa e mensagem', () => {
  const conversa = conversaDaLinha({
    ID: 1,
    TIPO: 'DIRETA',
    OUTRO_ID: 24,
    OUTRO_NOME: 'Bruno',
    OUTRO_USERNAME: 'bruno',
    TOTAL_BLOQUEIOS: 0,
    TOTAL_AMIZADES: 1,
    CRIADO_EM: new Date('2026-11-25T22:10:00.000Z'),
    ULTIMA_ID: 4,
    ULTIMA_TEXTO: 'Fechado',
    ULTIMA_AUTOR_ID: 23,
    ULTIMA_EM: new Date('2026-11-25T22:20:00.000Z'),
    NAO_LIDAS: 2,
  });
  assert.equal(conversa.tipo, 'DIRETA');
  assert.equal(conversa.outroUsuario.nome, 'Bruno');
  assert.equal(conversa.ultimaMensagem.texto, 'Fechado');
  assert.equal(conversa.naoLidas, 2);
  assert.equal(conversa.podeEnviar, true);

  const mensagem = mensagemDaLinha({
    ID: 9,
    CONVERSA_ID: 1,
    AUTOR_ID: 23,
    AUTOR_NOME: 'Apogeu',
    AUTOR_USERNAME: 'apogeu',
    TEXTO: 'Olá',
    CRIADO_EM: new Date('2026-11-25T22:10:00.000Z'),
  });
  assert.equal(mensagem.texto, 'Olá');
  assert.equal(mensagem.autor.username, 'apogeu');
});
