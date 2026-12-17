'use strict';
// Calculadora de Compras (12/2026, pedido do Fabiano).
// /compras: página aberta (sem login) para as compradoras — custo -> preço de venda e o inverso.
// /calculadora-compras: tela do SAFI onde quem tem can_calc_compras (Douglas, Guilherme, Angélica) muda a margem de cada loja.
// Conta: venda = custo ÷ (1 − margem). Com 45%: custo ÷ 0,55. Centavos exatos, sem arredondar para ,90.
const test = require('node:test');
const assert = require('node:assert');
const { ler, scriptsDaPagina, extrairFuncao } = require('./helpers/carregar');

const j = x => JSON.parse(JSON.stringify(x));
const pub = ler('compras.html');
const codPub = scriptsDaPagina(pub).filter(s => !s.src).map(s => s.codigo).join('\n');
const tela = ler('calculadora-compras.html');
const codTela = scriptsDaPagina(tela).filter(s => !s.src).map(s => s.codigo).join('\n');
const sql = ler('docs/calculadora-compras.sql');

const LOJAS = [{ id: 'Exposicao' }, { id: 'ViaCloset' }, { id: 'Ecommerce' }];
const vendaPorCusto = extrairFuncao(codPub, 'vendaPorCusto', {});
const custoPorVenda = extrairFuncao(codPub, 'custoPorVenda', {});
const fmtNumero = extrairFuncao(codPub, 'fmtNumero', {});
const mascaraCentavos = extrairFuncao(codPub, 'mascaraCentavos', { fmtNumero });
const margensValidas = extrairFuncao(codPub, 'margensValidas', { LOJAS });
const lerPct = extrairFuncao(codTela, 'lerPct', {});
const baseDaLoja = extrairFuncao(codTela, 'baseDaLoja', { lerPct });
const basesAlteradas = extrairFuncao(codTela, 'basesAlteradas', { baseDaLoja });
const vendaTela = extrairFuncao(codTela, 'vendaPorCusto', {});
const divisaoDoPreco = extrairFuncao(codTela, 'divisaoDoPreco', { vendaPorCusto: vendaTela });

test('conta do Fabiano: venda = custo ÷ 0,55 com 45% de margem, centavos exatos', () => {
  assert.strictEqual(vendaPorCusto(55, 45), 100);
  assert.strictEqual(vendaPorCusto(50, 45), 90.91);
  assert.strictEqual(vendaPorCusto(100, 45), 181.82);
  assert.strictEqual(vendaPorCusto(100, 40), 166.67, 'outra margem (ex.: e-commerce) muda a conta');
  assert.strictEqual(vendaTela(100, 45), 181.82, 'a tela do SAFI mostra o mesmo exemplo da calculadora');
});

test('inverso: preço desejado -> custo máximo = venda × 0,55', () => {
  assert.strictEqual(custoPorVenda(100, 45), 55);
  assert.strictEqual(custoPorVenda(199.9, 45), 109.95);
  assert.strictEqual(custoPorVenda(vendaPorCusto(55, 45), 45), 55, 'ida e volta dá o mesmo custo');
});

test('sem valor ou sem margem válida não calcula (não mostra preço errado)', () => {
  assert.strictEqual(vendaPorCusto(0, 45), null);
  assert.strictEqual(vendaPorCusto(50, 0), null);
  assert.strictEqual(vendaPorCusto(50, 100), null);
  assert.strictEqual(custoPorVenda(-5, 45), null);
  assert.strictEqual(custoPorVenda(50, undefined), null);
});

test('campo de dinheiro como no app do banco: os dois últimos números são os centavos', () => {
  assert.deepStrictEqual(j(mascaraCentavos('5000')), { valor: 50, texto: '50,00' });
  assert.deepStrictEqual(j(mascaraCentavos('123456')), { valor: 1234.56, texto: '1.234,56' });
  assert.deepStrictEqual(j(mascaraCentavos('1.234,567')), { valor: 12345.67, texto: '12.345,67' }, 'digitar mais um número empurra a vírgula');
  assert.deepStrictEqual(j(mascaraCentavos('0,0')), { valor: 0, texto: '' });
  assert.deepStrictEqual(j(mascaraCentavos('abc')), { valor: 0, texto: '' });
});

test('margens do banco: só as 3 lojas e só valores entre 0 e 100 (nunca inventa margem)', () => {
  assert.deepStrictEqual(j(margensValidas([
    { operacao: 'Exposicao', margem: 45 }, { operacao: 'ViaCloset', margem: '45.00' }, { operacao: 'Ecommerce', margem: 38.5 },
    { operacao: 'Outra', margem: 30 }, { operacao: 'Exposicao2', margem: 0 },
  ])), { Exposicao: 45, ViaCloset: 45, Ecommerce: 38.5 });
  assert.deepStrictEqual(j(margensValidas([{ operacao: 'ViaCloset', margem: 0 }, { operacao: 'Ecommerce', margem: null }])), {});
  assert.deepStrictEqual(j(margensValidas(null)), {});
});

test('base do Fabiano: 25% de gastos operacionais + 20% de resultado = 45% de margem (custo ÷ 0,55)', () => {
  const b = baseDaLoja('25', '20');
  assert.deepStrictEqual(j(b), { gastos: 25, resultado: 20, margem: 45 });
  const d = j(divisaoDoPreco(55, b));
  assert.deepStrictEqual(d, { venda: 100, custo: 55, gastos: 25, resultado: 20 }, 'de R$ 100 vendidos: 55 custo, 25 gastos, 20 resultado');
  const e = j(divisaoDoPreco(100, b));
  assert.strictEqual(e.venda, 181.82);
  assert.strictEqual(Math.round((e.custo + e.gastos + e.resultado) * 100) / 100, e.venda, 'as partes somam o preço');
});

test('tela do SAFI: percentuais aceitam vírgula e a soma fica entre 1% e 95%', () => {
  assert.strictEqual(lerPct('25,5'), 25.5);
  assert.strictEqual(lerPct(' 20% '), 20);
  assert.strictEqual(lerPct('0'), 0);
  assert.strictEqual(lerPct(''), null);
  assert.strictEqual(lerPct('4a'), null);
  assert.strictEqual(lerPct('-5'), null);
  assert.strictEqual(baseDaLoja('25,5', '20').margem, 45.5);
  assert.strictEqual(baseDaLoja('0', '0'), null, 'venderia a preço de custo');
  assert.strictEqual(baseDaLoja('60', '40'), null, '100% dividiria por zero');
  assert.strictEqual(baseDaLoja('25', ''), null);
});

test('tela do SAFI: salva só as lojas que mudaram (mesmo se a soma continuar igual)', () => {
  const b = (gastos, resultado) => ({ gastos, resultado });
  const salvas = { Exposicao: b(25, 20), ViaCloset: b(25, 20), Ecommerce: b(25, 20) };
  assert.deepStrictEqual(j(basesAlteradas(salvas, { Exposicao: b('25', '20'), ViaCloset: b('25,00', '20'), Ecommerce: b('30', '15') })), [{ operacao: 'Ecommerce', gastos: 30, resultado: 15 }]);
  assert.deepStrictEqual(j(basesAlteradas(salvas, { Exposicao: b('', '20'), ViaCloset: b('25', '20'), Ecommerce: b('25', '20') })), [], 'campo inválido não vai para o banco');
});

test('/compras abre sem login: não pede sessão, não carrega o menu do SAFI e lê só a porta pública', () => {
  assert.doesNotMatch(pub, /getSession|\/login|sidebar\.js|user-menu\.js/);
  assert.match(codPub, /sb\.rpc\('calc_compras_margens_publica'\)/);
  assert.doesNotMatch(codPub, /sb\.from\(/, 'a página pública não lê tabela direto');
  assert.match(pub, /inputmode="numeric"/, 'abre o teclado numérico no celular');
  assert.match(pub, /<meta name="robots" content="noindex">/);
});

test('/compras: cada loja com a logo da empresa (e-commerce = GIP) e as cores da marca', () => {
  const fs = require('node:fs');
  const { caminho } = require('./helpers/carregar');
  const logos = { Exposicao: '/public/exposicaopaulista_logo.png', ViaCloset: '/public/viacloset_logo.png', Ecommerce: '/public/gipecommerce_logo.png' };
  for (const [id, logo] of Object.entries(logos)) {
    assert.match(codPub, new RegExp("id: '" + id + "', nome: '[^']+', logo: '" + logo.replace(/[.]/g, '\\.') + "'"));
    assert.ok(fs.existsSync(caminho(logo.slice(1))), logo + ' não existe');
    assert.match(pub, new RegExp('body\\[data-loja="' + id + '"\\] \\{ --fundo:'), 'tema de cor da ' + id);
  }
  assert.match(codPub, /document\.body\.dataset\.loja = id;/);
});

test('/compras: no "Tenho o custo" não mostra a sobra por peça (pedido do Douglas)', () => {
  assert.doesNotMatch(pub, /Sobra de/);
});

test('/compras: trocar "Tenho o custo" <-> "Tenho o preço" limpa o campo (não mistura custo com preço)', () => {
  const corpo = codPub.slice(codPub.indexOf('function escolherModo'), codPub.indexOf('function calcular'));
  assert.match(corpo, /if \(m !== modo\) \{ valor = 0; g\('valor'\)\.value = ''; \}/);
});

test('/calculadora-compras exige login e a permissão can_calc_compras (ou admin)', () => {
  assert.match(codTela, /if \(!data\.session\) return window\.location\.replace\('\/login'\)/);
  assert.match(codTela, /prof\.is_admin \|\| prof\.can_calc_compras === true/);
  assert.match(codTela, /\.update\(\{ gastos: m\.gastos, resultado: m\.resultado \}\)/, 'só os dois percentuais são enviados');
});

test('ligação: rotas, menu (setor Compras), card na Home, ajuda e permissão no Admin', () => {
  const rotas = new Map(JSON.parse(ler('vercel.json')).rewrites.map(r => [r.source, r.destination]));
  assert.strictEqual(rotas.get('/compras'), '/compras.html');
  assert.strictEqual(rotas.get('/calculadora-compras'), '/calculadora-compras.html');
  const sidebar = ler('sidebar.js');
  assert.match(sidebar, /calccompras: \{ label: 'Calculadora de Compras', href: '\/calculadora-compras', can: function \(p\) \{ return p\.is_admin \|\| p\.can_calc_compras === true; \} \}/);
  assert.match(sidebar, /items: \['calccompras', 'calcimport'\]/);
  assert.match(ler('index.html'), /\['section-compras', \['card-calccompras','card-calcimport'\]\]/);
  assert.match(ler('ajuda.js'), /calccompras: \['\/calculadora-compras', 'Compras'\]/);
  const admin = ler('admin.html');
  assert.match(admin, /id="toggle-calccompras"/);
  assert.match(admin, /can_calc_compras: toggleState\.calccompras/);
  assert.match(admin, /setToggle\('calccompras',\s+!!u\.can_calc_compras\)/);
});

test('banco: anônimo só executa a porta pública (loja e margem); tabela e histórico fechados para ele', () => {
  assert.match(sql, /grant execute on function public\.calc_compras_margens_publica\(\) to anon, authenticated/);
  assert.match(sql, /returns table \(operacao text, margem numeric\)/, 'a porta pública não devolve quem alterou nem a divisão gastos/resultado');
  assert.doesNotMatch(pub, /gastos|resultado desejado/i, 'as compradoras não veem a divisão');
  assert.match(sql, /revoke all on public\.calc_compras_margens, public\.calc_compras_margens_hist from anon/);
  assert.match(sql, /grant select, update \(gastos, resultado\) on public\.calc_compras_margens to authenticated/);
  assert.match(sql, /for update to authenticated using \(public\.calc_compras_pode_editar\(\)\) with check \(public\.calc_compras_pode_editar\(\)\)/);
  assert.match(sql, /p\.is_admin or p\.can_calc_compras = true/);
  assert.match(sql, /check \(gastos \+ resultado >= 1 and gastos \+ resultado <= 95\)/);
  assert.match(sql, /margem\s+numeric\(5,2\) generated always as \(gastos \+ resultado\) stored/, 'a margem é sempre a soma');
  assert.match(sql, /\('Exposicao', 25, 20, 1\), \('ViaCloset', 25, 20, 2\), \('Ecommerce', 25, 20, 3\)/, 'começa com 25% + 20% nas três');
});
