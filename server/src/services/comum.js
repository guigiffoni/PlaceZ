'use strict';

const db = require('../db');
const { responderErro, bancoIndisponivel } = require('../http');

function iso(valor) {
  if (valor instanceof Date) return valor.toISOString();
  if (valor == null) return null;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data.toISOString();
}

function criarTratarErro(rotulo) {
  return (res, erro, contexto) => {
    if (erro instanceof db.BancoIndisponivelError) return bancoIndisponivel(res);
    console.error(`[${rotulo}] erro em ${contexto}:`, erro);
    return responderErro(
      res,
      500,
      'ERRO_INTERNO',
      'Não foi possível concluir a operação.',
    );
  };
}

module.exports = { iso, criarTratarErro };
