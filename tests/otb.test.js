'use strict';
// Fluxo Financeiro (OTB) — tela editável (25/11/2026), substitui a tela temporária de apresentação.
// Regras combinadas com o Douglas: permissão própria (ver / editar), cada mês fecha sozinho (igual à planilha,
// sem saldo anterior), período escolhido pela pessoa, linhas da planilha + criar/renomear/ocultar.
const test = require('node:test');
const assert = require('node:assert');
const { ler, scriptsDaPagina, extrairFuncao } = require('./helpers/carregar');

const html = ler('otb.html');
const codigo = scriptsDaPagina(html).filter(s => !s.src).map(s => s.codigo).join('\n');
const j = x => JSON.parse(JSON.stringify(x));

const parseValor = extrairFuncao(codigo, 'parseValor', {});
const mesesEntre = extrairFuncao(codigo, 'mesesEntre', {});
const chave = extrairFuncao(codigo, 'chave', {});
const calcularBloco = extrairFuncao(codigo, 'calcularBloco', { chave });
const alteracoes = extrairFuncao(codigo, 'alteracoes', {});

test('OTB: valor digitado no jeito brasileiro', () => {
  assert.strictEqual(parseValor('190.300'), 190300);
  assert.strictEqual(parseValor('1.234,56'), 1234.56);
  assert.strictEqual(parseValor('R$ 2.000'), 2000);
  assert.strictEqual(parseValor('-1.740'), -1740);
  assert.strictEqual(parseValor('0'), 0);
  assert.strictEqual(parseValor(''), null);
  assert.strictEqual(parseValor('  '), null);
  assert.ok(Number.isNaN(parseValor('abc')));
});

test('OTB: período escolhido vira lista de meses (máximo 12; invertido não quebra)', () => {
  assert.deepStrictEqual(j(mesesEntre('2026-11', '2027-01')), ['2026-11-01', '2026-12-01', '2027-01-01']);
  assert.deepStrictEqual(j(mesesEntre('2026-11', '2026-11')), ['2026-11-01']);
  assert.deepStrictEqual(j(mesesEntre('2027-01', '2026-11')), ['2026-11-01', '2026-12-01', '2027-01-01']);
  assert.strictEqual(mesesEntre('2026-01', '2028-12').length, 12);
});

// Planilha do Aldemar (nov/26, dez/26, jan/27) — só o necessário para conferir as somas.
const MESES = ['2026-11-01', '2026-12-01', '2027-01-01'];
function montar(def) {
  const linhas = [], val = {};
  def.forEach(([nome, tipo, porEmpresa], i) => {
    const id = 'L' + i;
    linhas.push({ id, nome, tipo, ordem: i, ativo: true });
    for (const [emp, vs] of Object.entries(porEmpresa)) vs.forEach((v, m) => { if (v != null) val[chave(id, emp, MESES[m])] = v; });
  });
  return { linhas, val };
}
const ECOM = montar([
  ['Contas a receber', 'e', { GIP: [190300, 0, 0], EP: [25220, 0, 0] }],
  ['Resgate saldo vendas', 'e', { GIP: [136590, 0, 0], EP: [45000, 1, 0] }],
  ['A receber vendas projetadas', 'e', { GIP: [300000, 1300000, 800000], EP: [40000, 120000, 0] }],
  ['Contas a pagar', 's', { GIP: [208100, 924070, 155290], EP: [50380, 79480, 54770] }],
  ['Pedidos a faturar', 's', { GIP: [202000, 37000, 0] }],
  ['Prov. desp. operacionais', 's', { GIP: [10000, 15000, 15000], EP: [2000, 3000, 3000] }],
  ['Desp. pessoal / FOPA', 's', { GIP: [40000, 120000, 80000], EP: [0, 20000, 20000] }],
  ['Impostos - D.A.S', 's', { GIP: [75000, 100000, 80000], EP: [0, 0, 0] }],
  ['Alfândega', 's', { GIP: [0, 0, 0], EP: [0, 0, 200000] }],
  ['Investimentos', 'i', { GIP: [null, 0, 740000], EP: [0, 0, 195000] }],
]);

test('OTB: entradas, saídas e saldo de cada mês batem com a planilha (e-commerce GIP / E.P.)', () => {
  const r = calcularBloco(ECOM.linhas, ECOM.val, ['GIP', 'EP'], MESES);
  const col = (emp, campo) => MESES.map(m => r[emp][m][campo]);
  assert.deepStrictEqual(col('GIP', 'ent'), [626890, 1300000, 800000]);
  assert.deepStrictEqual(col('GIP', 'sai'), [535100, 1196070, 330290]);
  assert.deepStrictEqual(col('GIP', 'saldo'), [91790, 103930, 469710]);
  assert.deepStrictEqual(col('EP', 'saldo'), [57840, 17521, -277770]);
  // consolidado do bloco
  assert.deepStrictEqual(MESES.map(m => r.total[m].saldo), [149630, 121451, 191940]);
});

test('OTB: linha informativa (Investimentos) e linha oculta ficam FORA da soma; cada mês fecha sozinho', () => {
  const linhas = ECOM.linhas.map(l => l.nome === 'Pedidos a faturar' ? { ...l, ativo: false } : l);
  const r = calcularBloco(linhas, ECOM.val, ['GIP', 'EP'], MESES);
  assert.strictEqual(r.GIP['2026-11-01'].sai, 535100 - 202000);
  assert.strictEqual(r.GIP['2027-01-01'].ent, 800000, 'investimento de 740.000 não entra');
  assert.strictEqual(r.GIP['2026-12-01'].saldo, 1300000 - (1196070 - 37000), 'dezembro não herda o saldo de novembro');
});

test('OTB: só grava o que mudou — valor novo/alterado vira gravação, apagado vira exclusão', () => {
  const orig = { a: 100, b: 200, c: 0 };
  const ed = { a: 100, b: 250, c: null, d: 50 };
  const r = alteracoes(orig, ed);
  assert.deepStrictEqual(j(r.gravar).sort(), ['b', 'd']);
  assert.deepStrictEqual(j(r.apagar), ['c']);
  assert.deepStrictEqual(j(alteracoes(orig, { a: 100 })), { gravar: [], apagar: [] }, 'célula não mexida não conta');
});

test('OTB: quem só tem "ver" não edita; editar exige admin ou can_otb_editar', () => {
  assert.match(codigo, /podeEditar = !!\(me\.is_admin \|\| me\.can_otb_editar === true\)/);
  assert.match(codigo, /me\.is_admin \|\| me\.can_otb === true \|\| me\.can_otb_editar === true/);
  assert.match(codigo, /sb\.from\('otb_valores'\)/);
  assert.match(codigo, /sb\.from\('otb_linhas'\)/);
});

test('OTB: ligado no menu (setor Financeiro), rota /fluxo-otb e a tela temporária antiga saiu', () => {
  const sidebar = ler('sidebar.js'), vercel = ler('vercel.json');
  assert.match(sidebar, /otb: \{ label: 'Fluxo de Caixa', href: '\/fluxo-otb'/);
  assert.match(sidebar, /\{ id: 'financeiro', label: 'Financeiro', items: \[[^\]]*'otb'/);
  assert.match(vercel, /"source": "\/fluxo-otb", "destination": "\/otb\.html"/);
  assert.doesNotMatch(sidebar, /tmp_fluxo/);
  assert.doesNotMatch(vercel, /temp-fluxo-financeiro/);
});

// 30/11: cards do topo sempre do MÊS ATUAL (vigente), qualquer que seja o período da tabela; sem colunas Consolidado.
test('OTB: cards do topo = só o mês atual (e-commerce + lojas), mesmo com outro período na tabela', () => {
  const resumoMes = extrairFuncao(codigo, 'resumoMes', { calcularBloco });
  const BL = [{ id: 'ecom', empresas: [['GIP'], ['EP']] }, { id: 'lojas', empresas: [['ISA'], ['VIA']] }];
  const linhas = ECOM.linhas.map(l => ({ ...l, bloco: 'ecom' })).concat([{ id: 'LJ', nome: 'Vendas', tipo: 'e', ordem: 0, ativo: true, bloco: 'lojas' }]);
  const val = { ...ECOM.val, [chave('LJ', 'ISA', '2026-11-01')]: 1000, [chave('LJ', 'VIA', '2026-12-01')]: 99 };
  const r = j(resumoMes(BL, linhas, val, '2026-11-01'));
  assert.strictEqual(r.ecom.saldo, 149630);
  assert.strictEqual(r.lojas.saldo, 1000, 'dezembro da Via não entra no card de novembro');
  assert.strictEqual(r.saldo, 150630);
  assert.strictEqual(r.ent, 626890 + 110220 + 1000);
  assert.match(codigo, /const mesCard = mesAtual\(0\) \+ '-01'/);
  assert.match(codigo, /MESES\.includes\(mesCard\) \? efetivos\(\) : VAL_ATUAL/);
});

test('OTB: sem as colunas "Consolidado" na tabela', () => {
  assert.doesNotMatch(html, />Consolidado</);
  assert.doesNotMatch(codigo, /data-cons/);
  assert.doesNotMatch(html, /"Consolidado" soma/);
});

// 02/12: "mude o nome do fluxo OTB para fluxo de caixa" (o endereço /fluxo-otb continua, para não quebrar links).
test('OTB: o nome que aparece é "Fluxo de Caixa" (menu, Home, título, ajuda e permissões)', () => {
  assert.match(ler('sidebar.js'), /otb: \{ label: 'Fluxo de Caixa', href: '\/fluxo-otb'/);
  assert.match(ler('index.html'), /<div class="dash-card-title">Fluxo de Caixa<\/div>/);
  assert.match(ler('otb.html'), /<title>SAFI \| Fluxo de Caixa<\/title>/);
  assert.match(ler('otb.html'), /<h1>Fluxo de Caixa<\/h1>/);
  assert.match(ler('ajuda-conteudo.js'), /titulo: 'Fluxo de Caixa'/);
  assert.match(ler('admin.html'), /Fluxo de Caixa — ver/);
  assert.match(ler('admin.html'), /Fluxo de Caixa — editar/);
  for (const a of ['sidebar.js', 'index.html', 'otb.html', 'admin.html']) assert.doesNotMatch(ler(a), /Fluxo Financeiro \(OTB\)/, a);
});

// 07/12: planilha "FLUXO DE CAIXA - SAFI (alteracao)" — sai a linha amarela "A receber vendas projetadas" das entradas;
// no fim entram 3 linhas: Saldo atual do mês / necessidade (entradas - saídas), A receber / vendas projetadas (digitada)
// e Saldo projetado p/ fechamento (saldo atual + vendas projetadas).
test('OTB: vendas projetadas ficam DEPOIS do saldo (tipo "p") e formam o saldo projetado p/ fechamento', () => {
  const linhas = ECOM.linhas.map(l => l.nome === 'A receber vendas projetadas' ? { ...l, tipo: 'p' } : l);
  const r = calcularBloco(linhas, ECOM.val, ['GIP', 'EP'], MESES);
  const col = (emp, campo) => MESES.map(m => r[emp][m][campo]);
  // planilha nova: GIP nov = 326.890 de entradas (sem os 300.000 projetados)
  assert.deepStrictEqual(col('GIP', 'ent'), [326890, 0, 0]);
  assert.deepStrictEqual(col('GIP', 'saldo'), [-208210, -1196070, -330290]);
  assert.deepStrictEqual(col('GIP', 'proj'), [300000, 1300000, 800000]);
  assert.deepStrictEqual(col('GIP', 'fech'), [91790, 103930, 469710]);
  assert.deepStrictEqual(MESES.map(m => r.total[m].fech), [149630, 121451, 191940]);
  assert.deepStrictEqual(MESES.map(m => r.total[m].proj), [340000, 1420000, 800000]);
});

test('OTB: a tabela mostra as 3 linhas de saldo no fim e o tipo novo aparece no editor de linhas', () => {
  assert.match(codigo, /linhaTot\('Saldo atual do mês \/ necessidade', 'saldo'/);
  assert.match(codigo, /lin\.filter\(l => l\.tipo === 'p'\)\.map\(linhaDados\)/);
  assert.match(codigo, /linhaTot\('Saldo projetado p\/ fechamento', 'fech'/);
  assert.match(codigo, /const TIPOS = \{[^}]*p: '[^']+'/);
  assert.match(codigo, /const ordemTipo = \{ e: 0, s: 1, p: 2, i: 3 \}/);
});

// 08/12/2026 (pedido do Douglas): o Fluxo de Caixa exporta para PDF, para imprimir numa folha A4 (sulfite).
test('OTB PDF: a tabela de cada bloco sai igual à tela (seções, totais, 3 linhas de saldo e informativos)', () => {
  const fmt = extrairFuncao(codigo, 'fmt', {});
  const rotMes = m => ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'][+m.slice(5, 7) - 1] + '/' + m.slice(2, 4);
  const tabelaPdfOtb = extrairFuncao(codigo, 'tabelaPdfOtb', { calcularBloco, chave, fmt, rotMes, fontePdfOtb: extrairFuncao(codigo, 'fontePdfOtb', {}) });
  const linhas = ECOM.linhas.map(l => l.nome === 'A receber vendas projetadas' ? { ...l, tipo: 'p' } : l);
  const B = { id: 'ecom', titulo: 'E-commerce', empresas: [['GIP', 'G I P'], ['EP', 'E. P.']] };
  const t = j(tabelaPdfOtb(B, linhas, ECOM.val, MESES));
  assert.strictEqual(t.tipo, 'tabela');
  assert.strictEqual(t.opcao, 'ecom');
  assert.strictEqual(t.colunas.length, 1 + 2 * 3);
  assert.deepStrictEqual(t.colunas.slice(1).map(c => c.h), ['GIP\nNOV/26', 'GIP\nDEZ/26', 'GIP\nJAN/27', 'E.P.\nNOV/26', 'E.P.\nDEZ/26', 'E.P.\nJAN/27']);
  const rot = t.linhas.map(l => l.c[0]);
  assert.deepStrictEqual(rot, ['Entradas', 'Contas a receber', 'Resgate saldo vendas', 'Total de entradas',
    'Saídas', 'Contas a pagar', 'Pedidos a faturar', 'Prov. desp. operacionais', 'Desp. pessoal / FOPA', 'Impostos - D.A.S', 'Alfândega', 'Total de saídas',
    'Saldo atual do mês / necessidade', 'A receber vendas projetadas', 'Saldo projetado p/ fechamento',
    'Informativos (fora da soma)', 'Investimentos']);
  const linha = nome => t.linhas.find(l => l.c[0] === nome);
  assert.strictEqual(linha('Entradas').k, 'H');
  assert.strictEqual(linha('Total de entradas').k, 'T');
  assert.deepStrictEqual(linha('Saldo atual do mês / necessidade').c.slice(1, 4), ['-208.210', '-1.196.070', '-330.290']);
  assert.deepStrictEqual(linha('Saldo projetado p/ fechamento').c.slice(1, 4), ['91.790', '103.930', '469.710']);
  assert.ok(linha('Saldo atual do mês / necessidade').cor[1], 'saldo negativo destacado');
  assert.ok(!linha('Saldo projetado p/ fechamento').cor[1], 'saldo positivo sem destaque');
  assert.deepStrictEqual(linha('Investimentos').c.slice(1, 4), ['', '0', '740.000'], 'vazio fica em branco');
  // linha oculta não sai no PDF
  const oculta = linhas.map(l => l.nome === 'Alfândega' ? { ...l, ativo: false } : l);
  assert.ok(!j(tabelaPdfOtb(B, oculta, ECOM.val, MESES)).linhas.some(l => l.c[0] === 'Alfândega'));
});

test('OTB PDF: letra diminui com mais meses, para caber na folha', () => {
  const fontePdfOtb = extrairFuncao(codigo, 'fontePdfOtb', {});
  assert.ok(fontePdfOtb(7) >= 8);
  assert.ok(fontePdfOtb(25) < fontePdfOtb(13) && fontePdfOtb(13) < fontePdfOtb(7));
  assert.ok(fontePdfOtb(25) >= 5);
});

test('OTB PDF: botão "Gerar PDF" ligado na tela (A4, mesmo motor das outras telas)', () => {
  assert.match(html, /<script src="\/pdf\.js"><\/script>/);
  assert.match(codigo, /SafiPdf\.iniciar\(\{\s*chave: 'otb'/);
  assert.match(codigo, /tabelaPdfOtb\(B, linhasDo\(B\.id\), efetivos\(\), MESES\)/);
});

test('OTB PDF: janela já vem em "horizontal" quando o período passa de 3 meses (a pessoa pode trocar)', () => {
  const pdf = ler('pdf.js');
  assert.match(pdf, /orientacaoPadrao/);
  assert.match(pdf, /value="vertical"' \+ \(orPad === 'horizontal' \? '' : ' checked'\)/);
  assert.match(codigo, /orientacaoPadrao: \(\) => MESES\.length > 3 \? 'horizontal' : 'vertical'/);
});
