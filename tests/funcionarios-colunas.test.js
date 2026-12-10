'use strict';
// Tela Funcionários (10/12/2026, pedido do Douglas): lupa em cada coluna (aparece ao passar o mouse) para filtrar
// só aquela coluna — ex.: "Sara" no Nome não pode trazer quem mora em Sarandi — e clique no título da coluna
// ordena: 1º decrescente, 2º crescente, 3º volta ao normal (texto, data ou número).
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { ler, scriptsDaPagina, extrairFuncao } = require('./helpers/carregar');

const html = ler('funcionarios.html');
const cod = scriptsDaPagina(html).filter(s => !s.src).map(s => s.codigo).join('\n');
const j = x => JSON.parse(JSON.stringify(x));

const fmtDate = d => { if (!d) return '—'; const p = d.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; };
const tempoDeCasa = d => ({ label: d ? 'x anos' : '—' });
function colunas() {
  const m = /const COLUNAS_TABELA = \[[\s\S]*?\n    \];/.exec(cod);
  assert.ok(m, 'COLUNAS_TABELA não encontrado');
  const ctx = vm.createContext({ fmtDate, tempoDeCasa, Date });
  vm.runInContext(m[0] + '\nglobalThis.C = COLUNAS_TABELA;', ctx);
  return ctx.C;
}
const normalizarBusca = extrairFuncao(cod, 'normalizarBusca', {});
const textoCombina = extrairFuncao(cod, 'textoCombina', { normalizarBusca });
const textoDaColuna = extrairFuncao(cod, 'textoDaColuna', { fmtDate });
const passaFiltrosColunas = extrairFuncao(cod, 'passaFiltrosColunas', { textoCombina, textoDaColuna });
const proximaOrdem = extrairFuncao(cod, 'proximaOrdem', {});
const ordenarLinhas = extrairFuncao(cod, 'ordenarLinhas', {});

const ROWS = [
  { id: 1, empresa: 'Exposição Paulista', nome: 'Sara Verrilo Cardoso Leite', endereco: 'Rua A, 10 - Maringá', cpf: '529.982.247-25', data_admissao: '2019-06-11', data_nascimento: '1990-03-02', conekto_status: 'ok' },
  { id: 2, empresa: 'Via Closet', nome: 'Ana Carolina de Souza Bento', endereco: 'Rua B, 20 - Sarandi', cpf: null, data_admissao: '2025-07-11', data_nascimento: null },
  { id: 3, empresa: 'GIP Ecommerce', nome: 'Álvaro Teste', endereco: 'Rua C - Sarandi', data_admissao: null, data_nascimento: '1985-12-25', conekto_status: 'erro' },
];
const ids = rs => rs.map(r => r.id);

test('busca ignora maiúscula e acento', () => {
  assert.strictEqual(normalizarBusca('  Sárà '), 'sara');
  assert.ok(textoCombina('Exposição Paulista', 'exposicao'));
  assert.ok(!textoCombina('Via Closet', 'exposicao'));
});

test('filtro por coluna: "Sara" no Nome não traz quem mora em Sarandi', () => {
  const C = colunas();
  assert.deepStrictEqual(ids(ROWS.filter(r => passaFiltrosColunas(r, { nome: 'sara' }, C))), [1]);
  assert.deepStrictEqual(ids(ROWS.filter(r => passaFiltrosColunas(r, { endereco: 'sarandi' }, C))), [2, 3]);
  assert.deepStrictEqual(ids(ROWS.filter(r => passaFiltrosColunas(r, { endereco: 'sarandi', nome: 'ana' }, C))), [2], 'filtros de colunas diferentes somam');
  assert.deepStrictEqual(ids(ROWS.filter(r => passaFiltrosColunas(r, { nome: '  ' }, C))), [1, 2, 3], 'filtro vazio não filtra');
});

test('filtro por coluna: datas como aparecem na tela (dd/mm/aaaa) e CPF só com números', () => {
  const C = colunas();
  assert.deepStrictEqual(ids(ROWS.filter(r => passaFiltrosColunas(r, { data_admissao: '06/2019' }, C))), [1]);
  assert.deepStrictEqual(ids(ROWS.filter(r => passaFiltrosColunas(r, { data_nascimento: '25/12' }, C))), [3]);
  assert.deepStrictEqual(ids(ROWS.filter(r => passaFiltrosColunas(r, { cpf: '52998224725' }, C))), [1]);
  assert.deepStrictEqual(ids(ROWS.filter(r => passaFiltrosColunas(r, { conekto: 'erro' }, C))), [3]);
});

test('clique no título: decrescente, depois crescente, depois volta ao normal; outra coluna recomeça', () => {
  let o = proximaOrdem(null, 'nome');
  assert.deepStrictEqual(j(o), { key: 'nome', dir: 'desc' });
  o = proximaOrdem(o, 'nome');
  assert.deepStrictEqual(j(o), { key: 'nome', dir: 'asc' });
  assert.strictEqual(proximaOrdem(o, 'nome'), null);
  assert.deepStrictEqual(j(proximaOrdem({ key: 'nome', dir: 'asc' }, 'cpf')), { key: 'cpf', dir: 'desc' });
});

test('ordenação: alfabética (com acento), por data e numérica; vazios sempre no fim; sem ordem = como veio', () => {
  const C = colunas();
  assert.deepStrictEqual(ids(ordenarLinhas(ROWS, { key: 'nome', dir: 'asc' }, C)), [3, 2, 1], 'Álvaro, Ana, Sara');
  assert.deepStrictEqual(ids(ordenarLinhas(ROWS, { key: 'nome', dir: 'desc' }, C)), [1, 2, 3]);
  assert.deepStrictEqual(ids(ordenarLinhas(ROWS, { key: 'data_admissao', dir: 'desc' }, C)), [2, 1, 3], 'mais recente primeiro, sem data no fim');
  assert.deepStrictEqual(ids(ordenarLinhas(ROWS, { key: 'data_admissao', dir: 'asc' }, C)), [1, 2, 3]);
  assert.deepStrictEqual(ids(ordenarLinhas(ROWS, { key: 'tempo', dir: 'desc' }, C)), [1, 2, 3], 'mais tempo de casa primeiro');
  assert.deepStrictEqual(ids(ordenarLinhas(ROWS, { key: 'data_nascimento', dir: 'asc' }, C)), [3, 1, 2]);
  assert.deepStrictEqual(ids(ordenarLinhas(ROWS, null, C)), [1, 2, 3]);
  assert.deepStrictEqual(ids(ROWS), [1, 2, 3], 'não mexe na lista original');
});

test('cabeçalho: cada coluna (menos Ações) tem lupa e ordenação; lupa só aparece ao passar o mouse', () => {
  const C = colunas();
  assert.deepStrictEqual(j(C.map(c => c.label)), ['Empresa', 'Nome', 'Cargo', 'D.N.', 'Telefone', 'CPF', 'Endereço', 'E-mail', 'Data de Admissão', 'Tempo de Casa', 'Conekto']);
  assert.match(cod, /function montarCabecalho\(\)/);
  assert.match(cod, /class="th-lupa/);
  assert.match(html, /\.th-lupa \{[^}]*opacity: 0/);
  assert.match(html, /thead th:hover \.th-lupa/);
  // a tabela e o XLSX usam os filtros das colunas
  assert.match(cod, /passaFiltrosColunas\(row, FILTROS_COL, COLUNAS_TABELA\)/);
  assert.match(cod, /ordenarLinhas\(allRows\.filter\(passesFilters\), ORDEM, COLUNAS_TABELA\)/);
});
