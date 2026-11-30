'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../src/db');

const catalogo = [
  {
    ID: 1,
    NOME: 'Mercado Central de Belo Horizonte',
    ENDERECO: 'Av. Augusto de Lima, 744 - Centro',
    CATEGORIA: 'Mercado',
    CIDADE: 'Belo Horizonte',
    LATITUDE: -19.9245,
    LONGITUDE: -43.942,
    DESCRICAO: 'Mercado tradicional.',
    FAIXA_PRECO: 'R$ 20–80',
    TIPOS_COMIDA: 'Mineira, Variada, Comida de rua',
    RESTRICOES: 'Vegetariano, Sem glúten',
    AVALIACAO_MEDIA: 4.8,
    AVALIACAO_TOTAL: 2450,
    TOTAL_REVIEWS: 0,
    SOMA_REVIEWS: 0,
  },
  {
    ID: 2,
    NOME: 'Feira Hippie da Afonso Pena',
    ENDERECO: 'Av. Afonso Pena - Centro',
    CATEGORIA: 'Feira',
    CIDADE: 'Belo Horizonte',
    LATITUDE: -19.922,
    LONGITUDE: -43.936,
    DESCRICAO: 'Feira de artesanato e comida de rua.',
    FAIXA_PRECO: 'Grátis',
    TIPOS_COMIDA: 'Comida de rua, Variada',
    RESTRICOES: 'Vegetariano, Vegano',
    AVALIACAO_MEDIA: 4.6,
    AVALIACAO_TOTAL: 1100,
    TOTAL_REVIEWS: 0,
    SOMA_REVIEWS: 0,
  },
];

let ultimaConsultaCatalogo = null;

const fakeDb = {
  BancoIndisponivelError: class BancoIndisponivelError extends Error {},
  status: () => ({ disponivel: true, erro: null }),
  inicializar: async () => {},
  getOracle: () => null,
  fechar: async () => {},
  executar: async (sql) => {
    if (/FROM\s+sessao/i.test(sql)) {
      return { rows: [{ ID: 1, NOME: 'Teste', USERNAME: 'teste' }] };
    }
    return { rows: [] };
  },
  comConexao: async (fn) =>
    fn({
      execute: async (sql, binds) => {
        if (/FROM\s+usuario\s+u/i.test(sql)) return { rows: [] };
        if (/FROM\s+catalogo_lugar\s+l/i.test(sql)) {
          ultimaConsultaCatalogo = { sql, binds };
          return { rows: catalogo };
        }
        return { rows: [] };
      },
      close: async () => {},
    }),
};

require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: fakeDb,
};

const { app } = require('../src/index');

let servidor;
let base;

before(async () => {
  await new Promise((resolver) => {
    servidor = app.listen(0, '127.0.0.1', resolver);
  });
  base = `http://127.0.0.1:${servidor.address().port}/api/v1`;
});

after(async () => {
  await new Promise((resolver) => servidor.close(resolver));
});

test('rota privada exige token', async () => {
  const resposta = await fetch(`${base}/eventos/999`);
  assert.equal(resposta.status, 401);
  const corpo = await resposta.json();
  assert.equal(corpo.error.code, 'NAO_AUTENTICADO');
});

test('evento inexistente responde 404 sem revelar detalhes', async () => {
  const resposta = await fetch(`${base}/eventos/999`, {
    headers: { Authorization: 'Bearer token-de-teste' },
  });
  assert.equal(resposta.status, 404);
  const corpo = await resposta.json();
  assert.equal(corpo.error.code, 'EVENTO_NAO_ENCONTRADO');
});

test('catálogo envia filtros para o SQL e aplica preço no resultado', async () => {
  ultimaConsultaCatalogo = null;
  const resposta = await fetch(
    `${base}/locais/catalogo?categoria=Mercado&comida=Variada&restricao=Vegano&preco=0`,
    { headers: { Authorization: 'Bearer token-de-teste' } },
  );
  assert.equal(resposta.status, 200);

  const corpo = await resposta.json();
  assert.equal(corpo.locais.length, 1);
  assert.equal(corpo.locais[0].nome, 'Feira Hippie da Afonso Pena');

  assert.ok(ultimaConsultaCatalogo);
  assert.match(ultimaConsultaCatalogo.sql, /:categoria/);
  assert.match(ultimaConsultaCatalogo.sql, /:comida/);
  assert.match(ultimaConsultaCatalogo.sql, /:restricao/);
  assert.equal(ultimaConsultaCatalogo.binds.categoria, 'mercado');
  assert.equal(ultimaConsultaCatalogo.binds.comida, 'variada');
  assert.equal(ultimaConsultaCatalogo.binds.restricao, 'vegano');
});
