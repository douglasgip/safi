'use strict';
// Atualização das 17:25 (01/12/2026, pedido do Douglas): todo dia da meta, às 17:25, puxa as vendas de HOJE
// (parciais) do e-commerce e das lojas e, DEPOIS disso, manda a mensagem da meta no grupo. O disparo fixo das
// 17:30 saiu (mandaria antes da atualização). No dia seguinte a rotina das 08:32 substitui pelo dia fechado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { ler, caminho } = require('./helpers/carregar');

const fn = (src, nome) => {
  const m = src.match(new RegExp('def ' + nome + '\\([\\s\\S]*?\\r?\\n\\r?\\n\\r?\\n'));
  assert.ok(m, 'função ' + nome + ' não encontrada');
  return m[0];
};

test('17:25: só nos dias da meta; e-commerce, depois lojas (fila do robô com hoje), espera e então a mensagem', () => {
  assert.ok(fs.existsSync(caminho('scripts/parcial_do_dia.py')));
  const py = ler('scripts/parcial_do_dia.py');
  const m = fn(py, 'main');
  assert.match(m, /if not \(inicio <= hoje <= fim \+ timedelta\(days=1\)\):/, 'fora do período da meta não usa o mouse à toa');
  assert.match(m, /if hoje <= fim:/, 'no dia seguinte ao fim só sai a mensagem final, sem atualizar o parcial');
  const i = s => m.indexOf(s);
  assert.ok(i('gefinance_hoje(') > -1 && i('gefinance_hoje(') < i('pedir_lojas_hoje(') && i('pedir_lojas_hoje(') < i('esperar_lojas(') && i('esperar_lojas(') < i('whatsapp_robo.rodar('),
    'ordem: e-commerce, lojas, espera, mensagem');
  assert.match(fn(py, 'pedir_lojas_hoje'), /'incluir_hoje': True/);
  assert.match(fn(py, 'pedir_lojas_hoje'), /schtasks/);
  assert.match(fn(py, 'esperar_lojas'), /os\.path\.exists\(base\.PEDIDOS\)/);
  assert.match(py, /LIMITE_LOJAS = 20 \* 60/, 'se as lojas não terminarem em 20 min, a mensagem sai com o que tiver');
});

test('17:25: o e-commerce de hoje busca só o dia de hoje no GeFinance (rápido)', () => {
  const gf = ler('scripts/gefinance_robo.py');
  assert.match(fn(gf, 'buscar'), /def buscar\(cfg, visivel=False, hoje=None, periodo=None\):/);
  assert.match(fn(gf, 'buscar'), /inicio, fim = periodo or periodo_de_busca\(/);
  assert.match(fn(ler('scripts/parcial_do_dia.py'), 'gefinance_hoje'), /periodo=\(hoje, hoje\)/);
});

test('mensagem do WhatsApp: janela das 17:25 às 19:30 (sai logo depois da atualização)', () => {
  assert.match(fn(ler('scripts/whatsapp_robo.py'), 'deve_enviar'), /'17:25' <= hora <= '19:30'/);
});

test('17:25: o resumo do Gerôn mostra o e-commerce de HOJE (não o da rotina da manhã)', () => {
  // 01/12: a janela de "pronto" mostrou "E-commerce 30/11" — ela lê ultimo_gefinance.json, que só a rotina da
  // manhã gravava. Agora a atualização das 17:25 grava o dia de hoje nele antes de chamar as lojas.
  const g = fn(ler('scripts/parcial_do_dia.py'), 'gefinance_hoje');
  assert.match(g, /open\(gefinance_robo\.ULTIMO, 'w'/);
  assert.match(g, /'quando': hoje\.isoformat\(\)/);
});

test('17:25: com a tela bloqueada NÃO manda a meta no grupo e avisa o Douglas no "Douglas Pessoal"', () => {
  // 19 e 20/12 (pedido do Douglas em 21/12): PC bloqueado no fim de semana; a mensagem saiu no grupo só com o GIP
  // andando e as lojas paradas, e todo mundo veio cobrar.
  const py = ler('scripts/parcial_do_dia.py');
  const m = fn(py, 'main');
  const i = s => m.indexOf(s);
  assert.ok(i('base.tela_bloqueada()') > -1 && i('base.tela_bloqueada()') < i('pedir_lojas_hoje('), 'confere a tela antes de chamar as lojas');
  assert.match(m, /if base\.tela_bloqueada\(\):\s+return bloqueada_sem_mensagem\(\)/);
  assert.match(m, /elif base\.tela_bloqueada\(\):\s+return bloqueada_sem_mensagem\(\)/, 'se bloquear durante a espera, também não manda');
  const b = fn(py, 'bloqueada_sem_mensagem');
  assert.match(b, /whatsapp_robo\.aviso_pessoal\(/);
  assert.doesNotMatch(b, /whatsapp_robo\.rodar\(/);
  const w = fn(ler('scripts/whatsapp_robo.py'), 'aviso_pessoal');
  assert.match(w, /abrir_grupo\(page, AVISOS\)/);
  assert.doesNotMatch(w, /GRUPO\b(?!_)/, 'o aviso nunca vai para o grupo dos colaboradores');
});
