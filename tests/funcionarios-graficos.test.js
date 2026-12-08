'use strict';
// Gráficos da tela Funcionários (08/12/2026, pedido do Douglas):
// - "Tempo de casa" mostra as mesmas faixas da tabela de prêmios (1, 3, 5, 8, 10, 15, 20, 25 e 30 anos);
// - "Colaboradores por empresa" mostra também o total.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { ler, scriptsDaPagina, extrairFuncao, carregarEdge } = require('./helpers/carregar');

const htmlFunc = ler('funcionarios.html');
const codFunc = scriptsDaPagina(htmlFunc).map(s => s.codigo).join('\n');

function faixas() {
  const m = /const TENURE_BUCKETS = \[[\s\S]*?\n    \];/.exec(codFunc);
  assert.ok(m, 'TENURE_BUCKETS não encontrado');
  const ctx = vm.createContext({});
  vm.runInContext(m[0] + '\nglobalThis.TENURE_BUCKETS = TENURE_BUCKETS;', ctx);
  return JSON.parse(JSON.stringify(ctx.TENURE_BUCKETS));
}

test('tempo de casa: as faixas do gráfico começam nos mesmos anos da tabela de prêmios', () => {
  const premios = carregarEdge('avisos-diarios').pegar('PREMIOS_TEMPO_CASA');
  const anosPremio = Object.keys(premios).map(Number).sort((a, b) => a - b);
  const inicios = faixas().map(b => b.min);
  assert.deepStrictEqual(inicios, [0, ...anosPremio]);
});

test('tempo de casa: cada pessoa cai na faixa certa pelos anos completos', () => {
  const faixaTempoCasa = extrairFuncao(codFunc, 'faixaTempoCasa', { TENURE_BUCKETS: faixas() });
  const casos = { 0: 'lt1', 1: '1-3', 2: '1-3', 3: '3-5', 4: '3-5', 5: '5-8', 7: '5-8', 8: '8-10', 9: '8-10',
    10: '10-15', 14: '10-15', 15: '15-20', 20: '20-25', 25: '25-30', 29: '25-30', 30: '30+', 42: '30+' };
  for (const [anos, chave] of Object.entries(casos)) assert.strictEqual(faixaTempoCasa(Number(anos)), chave, anos + ' anos');
});

test('tempo de casa: rótulos legíveis e uma cor para cada faixa', () => {
  const lista = faixas();
  assert.strictEqual(lista[0].label, 'Menos de 1 ano');
  assert.strictEqual(lista[lista.length - 1].label, '30 anos ou mais');
  assert.strictEqual(new Set(lista.map(b => b.color)).size, lista.length);
});

test('o filtro de tempo de casa usa as mesmas faixas do gráfico', () => {
  assert.doesNotMatch(htmlFunc, /<option value="5\+">/, 'filtro antigo fixo no HTML');
  assert.match(codFunc, /f-tempo'\)\.innerHTML[\s\S]{0,200}TENURE_BUCKETS\.map/);
});

test('colaboradores por empresa: a legenda mostra o total', () => {
  const el = { innerHTML: '' };
  const render = extrairFuncao(codFunc, 'renderPieCard', {
    document: { getElementById: () => el }, esc: s => String(s), pieSlicesSVG: () => '',
  });
  const segs = [{ label: 'Exposição Paulista', value: 30, color: '#d97706' }, { label: 'Via Closet', value: 21, color: '#e11d48' }, { label: 'GIP Ecommerce', value: 10, color: '#6366f1' }];
  render('x', segs, { total: true });
  assert.match(el.innerHTML, /legend-total[\s\S]*Total[\s\S]*61/);
  render('x', segs, {});
  assert.doesNotMatch(el.innerHTML, /legend-total/, 'sem a opção, não mostra total');
});
