'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../src/db');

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
      execute: async () => ({ rows: [] }),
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
