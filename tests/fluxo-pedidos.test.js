'use strict';
// Fluxo de Pedidos - Lojas (22/12/2026, pedido do Aldemar). Planilhas "PEDIDOS DE COMPRAS - ISA/VIA":
// bloco "Pedidos a receber" (por mês), "Recebidos/Cancelados" e "Saldo aberto a contabilizar" (= a receber − baixas).
// As compradoras lançam cada pedido com o valor total; conforme a mercadoria chega dão baixa (pode ser parcial) ou
// cancelam. O saldo aberto entra sozinho no Fluxo de Caixa, na linha "Pedidos a faturar" das Lojas.
const test = require('node:test');
const assert = require('node:assert');
const { ler, scriptsDaPagina, extrairFuncao } = require('./helpers/carregar');

const j = x => JSON.parse(JSON.stringify(x));
const tela = ler('fluxo-pedidos.html');
const cod = scriptsDaPagina(tela).filter(s => !s.src).map(s => s.codigo).join('\n');
const sql = ler('docs/fluxo-pedidos.sql');
const otb = ler('otb.html');
const codOtb = scriptsDaPagina(otb).filter(s => !s.src).map(s => s.codigo).join('\n');

const parseValor = extrairFuncao(cod, 'parseValor', {});
const saldoPedido = extrairFuncao(cod, 'saldoPedido', {});
const resumoPedidos = extrairFuncao(cod, 'resumoPedidos', {});
const validarPedido = extrairFuncao(cod, 'validarPedido', { parseValor });
const fmtBRL = extrairFuncao(cod, 'fmtBRL', {});
const validarBaixa = extrairFuncao(cod, 'validarBaixa', { parseValor, fmtBRL });

const P = [
  { id: 'a', loja: 'ISA', mes: '2026-12-01', valor: 10000 },
  { id: 'b', loja: 'ISA', mes: '2027-01-01', valor: 8000 },
  { id: 'c', loja: 'ISA', mes: '2027-01-01', valor: 2000 },
];
const B = [
  { pedido_id: 'a', tipo: 'recebido', valor: 6000 },
  { pedido_id: 'a', tipo: 'cancelado', valor: 1000 },
  { pedido_id: 'b', tipo: 'recebido', valor: 8000 },
];

test('pedido: recebido, cancelado e saldo (baixa parcial)', () => {
  assert.deepStrictEqual(j(saldoPedido(P[0], B)), { recebido: 6000, cancelado: 1000, saldo: 3000 });
  assert.deepStrictEqual(j(saldoPedido(P[1], B)), { recebido: 8000, cancelado: 0, saldo: 0 });
  assert.deepStrictEqual(j(saldoPedido(P[2], B)), { recebido: 0, cancelado: 0, saldo: 2000 });
});

test('resumo por mês igual à planilha: a receber, recebidos/cancelados e saldo aberto a contabilizar', () => {
  const r = j(resumoPedidos(P, B, ['2026-12-01', '2027-01-01', '2027-02-01']));
  assert.deepStrictEqual(r.pedidos, { '2026-12-01': 10000, '2027-01-01': 10000, '2027-02-01': 0 });
  assert.deepStrictEqual(r.baixas, { '2026-12-01': 7000, '2027-01-01': 8000, '2027-02-01': 0 });
  assert.deepStrictEqual(r.saldo, { '2026-12-01': 3000, '2027-01-01': 2000, '2027-02-01': 0 });
  assert.deepStrictEqual(r.total, { pedidos: 20000, baixas: 15000, saldo: 5000 });
});

test('lançar pedido: fornecedor, mês e valor obrigatórios; valor no jeito brasileiro', () => {
  assert.strictEqual(parseValor('12.345,67'), 12345.67);
  assert.strictEqual(parseValor('R$ 2.000'), 2000);
  assert.strictEqual(validarPedido({ fornecedor: 'Malwee', mes: '2027-01', valor: '15.000' }), null);
  assert.match(validarPedido({ fornecedor: '  ', mes: '2027-01', valor: '15.000' }), /fornecedor/i);
  assert.match(validarPedido({ fornecedor: 'Malwee', mes: '', valor: '15.000' }), /mês/i);
  assert.match(validarPedido({ fornecedor: 'Malwee', mes: '2027-01', valor: '0' }), /valor/i);
  assert.match(validarPedido({ fornecedor: 'Malwee', mes: '2027-01', valor: 'abc' }), /valor/i);
});

test('dar baixa: valor maior que zero e no máximo o saldo do pedido', () => {
  assert.strictEqual(validarBaixa('3.000', 3000), null);
  assert.strictEqual(validarBaixa('1.500,50', 3000), null);
  assert.match(validarBaixa('3.000,01', 3000), /saldo/i);
  assert.match(validarBaixa('0', 3000), /valor/i);
});

test('banco: só admin ou can_pedidos_lojas lança; a soma das baixas não passa do pedido', () => {
  assert.match(sql, /add column if not exists can_pedidos_lojas boolean not null default false/);
  assert.match(sql, /p\.is_admin or p\.can_pedidos_lojas = true/);
  assert.match(sql, /using \(public\.pedidos_lojas_pode\(\)\) with check \(public\.pedidos_lojas_pode\(\)\)/);
  assert.match(sql, /revoke all on public\.pedidos_lojas, public\.pedidos_lojas_baixas from anon/);
  assert.match(sql, /if v_outras \+ new\.valor > v_valor then/);
  assert.match(sql, /if new\.valor < v_baixas then/, 'o pedido não pode ficar menor que o que já teve baixa');
  assert.match(sql, /loja\s+text not null check \(loja in \('ISA', 'VIA'\)\)/);
});

test('Fluxo de Caixa: "Pedidos a faturar" das Lojas vem do Fluxo de Pedidos nos meses com pedido', () => {
  assert.match(sql, /update public\.otb_linhas set fonte = 'pedidos_lojas' where bloco = 'lojas' and nome = 'Pedidos a faturar'/);
  assert.match(sql, /p\.can_otb = true or p\.can_otb_editar = true/, 'quem vê o Fluxo de Caixa recebe o saldo');
  const chave = extrairFuncao(codOtb, 'chave', {});
  const aplicarPedidos = extrairFuncao(codOtb, 'aplicarPedidos', { chave });
  const linhas = [{ id: 'L1', bloco: 'lojas', fonte: 'pedidos_lojas' }, { id: 'L2', bloco: 'lojas', fonte: null }];
  const val = { 'L1|ISA|2026-12-01': 9000, 'L1|VIA|2026-12-01': 124790, 'L2|ISA|2026-12-01': 5 };
  const auto = aplicarPedidos(linhas, val, [{ loja: 'ISA', mes: '2026-12-01', saldo: 3000 }, { loja: 'ISA', mes: '2027-01-01', saldo: 2000 }]);
  assert.strictEqual(val['L1|ISA|2026-12-01'], 3000, 'mês com pedido: vale o saldo do Fluxo de Pedidos');
  assert.strictEqual(val['L1|ISA|2027-01-01'], 2000);
  assert.strictEqual(val['L1|VIA|2026-12-01'], 124790, 'sem pedido lançado: continua o valor digitado');
  assert.strictEqual(val['L2|ISA|2026-12-01'], 5, 'outras linhas não mudam');
  assert.deepStrictEqual(Object.keys(auto).sort(), ['L1|ISA|2026-12-01', 'L1|ISA|2027-01-01']);
  assert.match(codOtb, /if \(AUTO\[k\]\)/, 'célula que vem do Fluxo de Pedidos não é editável');
  assert.match(codOtb, /sb\.rpc\('pedidos_lojas_saldo'\)/);
});

test('tela: exige login e can_pedidos_lojas (ou admin); ISA e VIA', () => {
  assert.match(cod, /if \(!data\.session\) return window\.location\.replace\('\/login'\)/);
  assert.match(cod, /prof\.is_admin \|\| prof\.can_pedidos_lojas === true/);
  assert.match(cod, /ISA: 'ISA — Exposição Paulista'/);
  assert.match(cod, /VIA: 'VIA — Via Closet'/);
});

test('ligação: rota, menu logo abaixo do Fluxo de Caixa, card na Home, ajuda e permissão no Admin', () => {
  const rotas = new Map(JSON.parse(ler('vercel.json')).rewrites.map(r => [r.source, r.destination]));
  assert.strictEqual(rotas.get('/fluxo-pedidos'), '/fluxo-pedidos.html');
  const sidebar = ler('sidebar.js');
  assert.match(sidebar, /pedidoslojas: \{ label: 'Fluxo de Pedidos - Lojas', href: '\/fluxo-pedidos', sub: true, can: function \(p\) \{ return p\.is_admin \|\| p\.can_pedidos_lojas === true; \} \}/);
  assert.match(sidebar, /'tesouraria', 'otb', 'pedidoslojas'\]/, 'logo abaixo do Fluxo de Caixa');
  assert.match(sidebar, /'\/fluxo-pedidos': 'pedidoslojas'/);
  assert.match(ler('index.html'), /'card-otb','card-pedidoslojas'\]/);
  assert.match(ler('ajuda.js'), /pedidoslojas: \['\/fluxo-pedidos', 'Financeiro'\]/);
  const admin = ler('admin.html');
  assert.match(admin, /id="toggle-pedidoslojas"/);
  assert.match(admin, /can_pedidos_lojas: toggleState\.pedidoslojas/);
  assert.match(admin, /setToggle\('pedidoslojas',\s+!!u\.can_pedidos_lojas\)/);
  assert.match(ler('_ds/admin-create-user_index.ts'), /can_pedidos_lojas: can_pedidos_lojas \?\? false/);
  assert.match(ler('_ds/admin-update-user_index.ts'), /if \(can_pedidos_lojas !== undefined\) up\.can_pedidos_lojas = can_pedidos_lojas/);
});
