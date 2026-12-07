'use strict';
// Prêmio de tempo de casa (07/12/2026, pedido do Douglas): quando um funcionário completa 1, 3, 5, 8, 10, 15, 20, 25
// ou 30 anos de empresa, o gerente da empresa dele recebe um e-mail 7 dias antes e outro no dia, com o prêmio.
// Gerentes: Exposição -> Vitor, Via Closet -> Dayana, GIP -> Diego (quem tem cargo "Gerente" na empresa). Cópia ao Douglas.
const test = require('node:test');
const assert = require('node:assert');
const { ler, carregarEdge } = require('./helpers/carregar');

const { pegar } = carregarEdge('avisos-diarios');
const PREMIOS = pegar('PREMIOS_TEMPO_CASA');
const avisosTempoCasa = pegar('avisosTempoCasa');
const gerenteDe = pegar('gerenteDe');
const j = x => JSON.parse(JSON.stringify(x));

const VITOR = { id: 'v', nome: 'Vitor Hugo Torrecillas Gomes', empresa: 'Exposição Paulista', cargo: 'Gerente', status: 'ativo', email: 'vitor@x', data_admissao: '2026-01-10' };
const ANGELICA = { id: 'a', nome: 'Angélica Grasiele Claro', empresa: 'Exposição Paulista', cargo: 'Gerente Geral', status: 'ativo', email: 'angelica@x', data_admissao: '2007-08-01' };
const DAYANA = { id: 'd', nome: 'Dayana Rosa da Silva Jardim', empresa: 'Via Closet', cargo: 'Gerente ', status: 'ativo', email: 'dayana@x', data_admissao: '2020-07-10' };
const func = (extra) => ({ id: 'f', nome: 'Cleide Mara Guedes', empresa: 'Exposição Paulista', cargo: 'Vendedora', status: 'ativo', email: 'c@x', ...extra });

test('tabela de prêmios igual à do Douglas', () => {
  assert.deepStrictEqual(j(PREMIOS), {
    1: 'Kit presente', 3: 'Cesta de café', 5: 'Cesta + R$ 250,00', 8: 'Cesta + R$ 500,00', 10: 'Cesta + R$ 1.000,00',
    15: 'Cesta + R$ 1.500,00', 20: 'Cesta + R$ 2.000,00', 25: 'Cesta + R$ 2.500,00', 30: 'Cesta + R$ 3.000,00',
  });
});

test('gerente da empresa: cargo "Gerente" (Gerente Geral não conta); Exposição vai para o Vitor', () => {
  const todos = [VITOR, ANGELICA, DAYANA];
  assert.strictEqual(gerenteDe(todos, 'Exposição Paulista').nome, VITOR.nome);
  assert.strictEqual(gerenteDe(todos, 'Via Closet').nome, DAYANA.nome);
  assert.strictEqual(gerenteDe(todos, 'GIP Ecommerce'), null);
});

test('7 dias antes: avisa o gerente com o prêmio dos 10 anos (admitida em 23/06/2015, aviso em 16/06/2025)', () => {
  const cleide = func({ data_admissao: '2015-06-23' });
  const r = j(avisosTempoCasa([cleide, VITOR], '2025-06-16'));
  assert.strictEqual(r.length, 1);
  assert.deepStrictEqual(r[0], {
    funcionario_id: 'f', nome: cleide.nome, empresa: 'Exposição Paulista', anos: 10, premio: 'Cesta + R$ 1.000,00',
    data: '2025-06-23', dias: 7, tipo: 'antes', gerente: VITOR.nome, gerente_email: 'vitor@x',
  });
});

test('no dia: novo aviso (tipo "dia"); ano que não é marco (2, 4, 6...) não avisa', () => {
  const cleide = func({ data_admissao: '2015-06-23' });
  assert.strictEqual(j(avisosTempoCasa([cleide, VITOR], '2025-06-23'))[0].tipo, 'dia');
  assert.deepStrictEqual(j(avisosTempoCasa([cleide, VITOR], '2024-06-16')), []); // 9 anos
  assert.deepStrictEqual(j(avisosTempoCasa([cleide, VITOR], '2025-06-22')).map(a => a.tipo), ['antes']); // ainda na janela, 1 dia
});

test('janela de 7 dias: se o robô falhou um dia, o aviso "antes" ainda sai nos dias seguintes', () => {
  const cleide = func({ data_admissao: '2015-06-23' });
  const r = j(avisosTempoCasa([cleide, VITOR], '2025-06-19'));
  assert.strictEqual(r[0].tipo, 'antes');
  assert.strictEqual(r[0].dias, 4);
  assert.deepStrictEqual(j(avisosTempoCasa([cleide, VITOR], '2025-06-15')), []); // 8 dias: ainda não
});

test('virada de ano: admitido em 03/01 recebe o aviso em 27/12 do ano anterior', () => {
  const r = j(avisosTempoCasa([func({ data_admissao: '2024-01-03' }), VITOR], '2024-12-27'));
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].data, '2025-01-03');
  assert.strictEqual(r[0].anos, 1);
});

test('admitido em 29/02: nos anos sem 29/02 a data vira 28/02', () => {
  const r = j(avisosTempoCasa([func({ data_admissao: '2024-02-29' }), VITOR], '2025-02-28'));
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].tipo, 'dia');
  assert.strictEqual(r[0].anos, 1);
});

test('desligado ou sem data de admissão não gera aviso', () => {
  assert.deepStrictEqual(j(avisosTempoCasa([func({ data_admissao: '2015-06-23', status: 'desligado' }), VITOR], '2025-06-23')), []);
  assert.deepStrictEqual(j(avisosTempoCasa([func({ data_admissao: null }), VITOR], '2025-06-23')), []);
});

test('o próprio gerente fazendo tempo de casa (ou empresa sem gerente): vai só para a cópia (Douglas)', () => {
  const r = j(avisosTempoCasa([DAYANA], '2025-07-10')); // Dayana, 5 anos
  assert.strictEqual(r[0].anos, 5);
  assert.strictEqual(r[0].gerente_email, null);
  const gip = j(avisosTempoCasa([func({ empresa: 'GIP Ecommerce', data_admissao: '2024-03-01' })], '2025-03-01'));
  assert.strictEqual(gip[0].gerente_email, null);
});

test('robô: agenda diária, não repete o mesmo aviso, cópia para o admin e sem a regra antiga de Pedidos', () => {
  const ts = ler('_ds/avisos-diarios_index.ts');
  assert.match(ts, /from\('avisos_tempo_casa'\)/);
  assert.match(ts, /onConflict: 'funcionario_id,anos,tipo'|\.eq\('funcionario_id'[\s\S]*\.eq\('anos'[\s\S]*\.eq\('tipo'/);
  assert.match(ts, /\.eq\('is_admin', true\)/);
  assert.match(ts, /America\/Sao_Paulo/);
  assert.doesNotMatch(ts, /can_pedidos|pedidos_pode_lancar|regraPedidosInatividade/);
});
