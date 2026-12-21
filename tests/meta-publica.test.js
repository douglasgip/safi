'use strict';
// Página pública da meta de peças (/meta, sem login) — 26/11/2026.
// Dezembro/2026: Exposição 48 mil, Via Closet 8 mil, GIP 80 mil. Operação que bate 100% sorteia um patinete;
// meta geral batida sorteia uma motinha elétrica. Os números vêm do BI (bi_kpi_diario.pecas) por uma porta
// pública no banco (meta_pecas_publica) que só devolve peças, meta e "ontem" — nada de R$ nem outras tabelas.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { ler, caminho, scriptsDaPagina, extrairFuncao } = require('./helpers/carregar');

const html = ler('meta.html');
const codigo = scriptsDaPagina(html).filter(s => !s.src).map(s => s.codigo).join('\n');
const resumoMeta = extrairFuncao(codigo, 'resumoMeta', {});
const j = x => JSON.parse(JSON.stringify(x));
const OPS = [{ operacao: 'Exposicao', meta: 48000, feito: 0, ontem: 0 }, { operacao: 'ViaCloset', meta: 8000, feito: 0, ontem: 0 }, { operacao: 'GIP', meta: 80000, feito: 0, ontem: 0 }];
const dez = (hoje, ate, ops = OPS) => ({ hoje, inicio: '2026-12-01', fim: '2026-12-31', ate, ops });

test('meta: antes de começar mostra quando começa e a duração (sem "ontem")', () => {
  const r = j(resumoMeta(dez('2026-11-26', null)));
  assert.strictEqual(r.estado, 'antes');
  assert.strictEqual(r.rotulo, 'Dezembro · começa em 01/12');
  assert.strictEqual(r.ontemRotulo, 'Começa em');
  assert.strictEqual(r.ontemTexto, '5 dias');
  assert.strictEqual(r.diasRotulo, 'Dias de meta');
  assert.strictEqual(r.diasTexto, '31');
  assert.strictEqual(r.P, 0);
});

test('meta: em andamento soma as 3 operações, conta os dias que faltam (hoje incluso) e mostra o dia mais recente', () => {
  const ops = [{ operacao: 'Exposicao', meta: 48000, feito: 32400, ontem: 610 }, { operacao: 'ViaCloset', meta: 8000, feito: 5100, ontem: 140 }, { operacao: 'GIP', meta: 80000, feito: 81200, ontem: 5113 }];
  const r = j(resumoMeta(dez('2026-12-19', '2026-12-18', ops)));
  assert.strictEqual(r.estado, 'andamento');
  assert.deepStrictEqual(r.tot, { feito: 118700, meta: 136000, ontem: 5863 });
  assert.ok(Math.abs(r.P - 118700 / 136000) < 1e-9);
  assert.strictEqual(r.rotulo, 'Dezembro · até 18/12');
  assert.strictEqual(r.ontemRotulo, 'Ontem');
  assert.strictEqual(r.ontemTexto, '+5.863');
  assert.strictEqual(r.diasRotulo, 'Dias restantes');
  assert.strictEqual(r.diasTexto, '13');
});

test('meta: se o robô atrasou, não diz "ontem" — diz o dia certo', () => {
  const r = j(resumoMeta(dez('2026-12-19', '2026-12-16')));
  assert.strictEqual(r.ontemRotulo, 'Em 16/12');
});

test('meta: no 1º dia ainda sem dados, e depois de acabar', () => {
  assert.strictEqual(j(resumoMeta(dez('2026-12-01', null))).rotulo, 'Dezembro · começou');
  const fim = j(resumoMeta(dez('2027-01-05', '2026-12-31')));
  assert.strictEqual(fim.estado, 'encerrada');
  assert.strictEqual(fim.diasRotulo, 'Encerrada em');
  assert.strictEqual(fim.diasTexto, '31/12');
});

test('meta: página pública só lê a porta pública (sem login, sem outras tabelas, sem R$, sem emoji, sem rascunho)', () => {
  assert.match(codigo, /sb\.rpc\('meta_pecas_publica'\)/);
  assert.doesNotMatch(codigo, /sb\.from\(|auth\.getSession|location\.replace\('\/login'\)/);
  assert.doesNotMatch(html, /R\$|faturamento|margem|RASCUNHO|rascunho-logos|simular/i);
  assert.doesNotMatch(html, /[\u{1F300}-\u{1FAFF}]/u, 'sem emojis');
});

test('meta: com a meta perto de 0% a motinha e os patinetes ficam "estacionados" no começo da barra (não saem da tela)', () => {
  assert.match(codigo, /carro\.style\.left = `max\(\$\{w\}%, \$\{L - 6\}px\)`/);
  assert.match(codigo, /x\.style\.left = `max\(\$\{w\}%, \$\{PAT - 4\}px\)`/);
});

test('meta: meta geral batida abre o presente (caixa cai, treme, explode e aparece a motinha) uma vez por visita', () => {
  const ap = codigo.match(/function abrirPresente\([\s\S]*?\n    }\n/)[0];
  assert.match(ap, /\/public\/meta\/caixa\.png/);
  assert.match(ap, /veiculoHTML\('moto'/);
  assert.match(ap, /explodirConfete\(/);
  assert.match(codigo, /if \(!presenteAberto\) \{ presenteAberto = true;[^\n]*abrirPresente/);
  assert.ok(fs.existsSync(caminho('public/meta/caixa.png')), 'falta a imagem da caixa de presente');
});

test('meta: a caixa segura o suspense (treme por uns 3 s) antes de estourar', () => {
  const t = +codigo.match(/const TEMPO_ESTOURO = (\d+);/)[1];
  assert.ok(t >= 3500, 'estoura cedo demais: ' + t + ' ms');
  assert.match(codigo, /\}, TEMPO_ESTOURO\);/);
});

test('meta: cada operação que bate 100% solta confete do próprio card quando ele aparece na tela', () => {
  assert.match(codigo, /function explodirConfete\(/);
  assert.match(codigo, /new IntersectionObserver\([\s\S]*?explodirConfete\(/);
  assert.match(codigo, /o\.feito >= o\.meta/);
});

// Botão "Compartilhar no WhatsApp": mensagem pronta com o % total, uma frase que muda conforme o total e o % de cada operação.
// (O 👇 da mensagem foi pedido do Douglas e vai só no texto do WhatsApp, escrito como \u{1F447} no código; a página continua sem emoji.)
const mensagemWhatsApp = extrairFuncao(codigo, 'mensagemWhatsApp', {});
const comTotal = (fE, fV, fG, hoje = '2026-12-19') => resumoMeta(dez(hoje, '2026-12-18', [
  { operacao: 'Exposicao', meta: 48000, feito: fE, ontem: 0 }, { operacao: 'ViaCloset', meta: 8000, feito: fV, ontem: 0 }, { operacao: 'GIP', meta: 80000, feito: fG, ontem: 0 }]));

test('meta: mensagem do WhatsApp com total, frase do momento, cada operação e o link', () => {
  const m = mensagemWhatsApp(comTotal(32400, 5100, 81600));   // 88% total; 68% / 64% / 102%
  assert.strictEqual(m, 'Progresso da meta do patinete e da motinha\n*88% Total*\nReta final à vista. Não dá para tirar o pé agora!\n\n' +
    '68% Exposição · Vamos lá, já foi mais da metade!\n64% Via · Vamos lá, já foi mais da metade!\n102% GIP · Patinete garantido!\n\n' +
    'Exposição e Via, ainda temos 13 dias. Cada venda deixa o patinete mais perto!\n\n' +
    'Acompanhe ao vivo! \u{1F447}\nhttps://topfinds.com.br/meta');
});

test('meta: a frase do WhatsApp muda conforme o % total (e não diz 100% antes de bater)', () => {
  const frase = r => mensagemWhatsApp(r).split('\n')[2];
  assert.strictEqual(frase(resumoMeta(dez('2026-11-26', null))), 'Largada em 01/12. Bora, time!');
  assert.strictEqual(frase(comTotal(3000, 500, 5000)), 'Largamos! Cada peça vendida conta.');           // 6%
  assert.strictEqual(frase(comTotal(10000, 2000, 10000)), 'Motores aquecidos. Bora acelerar!');         // 16%
  assert.strictEqual(frase(comTotal(20000, 3000, 20000)), 'Já passamos de um quarto do caminho. Ritmo forte, time!'); // 32%
  assert.strictEqual(frase(comTotal(30000, 5000, 40000)), 'Passamos da metade! A motinha está cada vez mais perto.'); // 55%
  assert.strictEqual(frase(comTotal(45000, 7500, 72000)), 'Falta muito pouco! Último gás, time!');      // 92%
  const quase = comTotal(48000, 8000, 79400);                                                           // 99,6%
  assert.match(mensagemWhatsApp(quase), /\*99% Total\*\nFalta muito pouco!/);
  assert.match(mensagemWhatsApp(quase), /\n99% GIP · Está quase, último gás!\n/);
  assert.strictEqual(frase(comTotal(49120, 8240, 81900, '2027-01-01')), 'META BATIDA! A motinha elétrica vai ser sorteada!', 'resultado final (dia seguinte ao fim)');
  assert.strictEqual(frase(comTotal(40000, 6000, 60000, '2027-01-05')), 'Meta encerrada. Obrigado pelo esforço de cada um!');
});

test('meta: a mensagem chama, de leve, só quem ainda não bateu (21/12, pedido do Douglas)', () => {
  const fim = m => m.split('\n\n')[2];
  assert.strictEqual(fim(mensagemWhatsApp(comTotal(25228, 4624, 124774, '2026-12-21'))),
    'Exposição e Via, ainda temos 11 dias. Cada venda deixa o patinete mais perto!');
  assert.strictEqual(fim(mensagemWhatsApp(comTotal(48500, 4624, 124774, '2026-12-21'))),
    'Via, ainda temos 11 dias. Cada venda deixa o patinete mais perto!', 'só a Via faltando');
  assert.strictEqual(fim(mensagemWhatsApp(comTotal(25228, 4624, 70000, '2026-12-21'))),
    'Exposição, Via e GIP, ainda temos 11 dias. Cada venda deixa o patinete mais perto!');
  assert.strictEqual(fim(mensagemWhatsApp(comTotal(25228, 4624, 124774, '2026-12-31'))),
    'Exposição e Via, é o último dia. Cada venda deixa o patinete mais perto!');
  const todas = mensagemWhatsApp(comTotal(48500, 8100, 124774, '2026-12-21'));
  assert.strictEqual(fim(todas), 'Todas as operações bateram a meta. Parabéns, time!');
  assert.match(todas, /101% Exposição · Patinete garantido!\n101% Via · Patinete garantido!\n156% GIP · Patinete garantido!/);
  // encerrada: só os percentuais, sem "faltam" nem chamada
  const enc = mensagemWhatsApp(comTotal(40000, 6000, 90000, '2027-01-05'));
  assert.match(enc, /\n\n83% Exposição\n75% Via\n113% GIP\n\nAcompanhe/);
});

test('meta: depois de bater, a frase muda a cada dia (21/12: "META BATIDA!" já tinha saído várias vezes)', () => {
  const frase = r => mensagemWhatsApp(r).split('\n')[2];
  const dias = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
  const frases = dias.map(h => frase(comTotal(25228, 4624, 124774, h)));
  assert.strictEqual(new Set(frases).size, dias.length, 'uma frase diferente por dia: ' + frases.join(' | '));
  for (const f of frases) {
    assert.doesNotMatch(f, /META BATIDA! A motinha elétrica vai ser sorteada!/);
    assert.match(f, /motinha|meta/i, 'continua falando da motinha/meta: ' + f);
  }
});

test('meta: cada operação ganha uma frase de incentivo conforme o próprio % (sem contar peças que faltam)', () => {
  // 21/12: o Douglas não gostou de "faltam N peças para o patinete"; quer incentivo no estilo "vamos lá, já foi mais da metade"
  const linhaExpo = fE => mensagemWhatsApp(comTotal(fE, 4000, 90000, '2026-12-21')).split('\n')[4];
  assert.strictEqual(linhaExpo(6000), '13% Exposição · Começando! Bora acelerar!');
  assert.strictEqual(linhaExpo(15000), '31% Exposição · Já foi um quarto do caminho, bora!');
  assert.strictEqual(linhaExpo(26000), '54% Exposição · Vamos lá, já foi mais da metade!');
  assert.strictEqual(linhaExpo(38000), '79% Exposição · Não falta tanto, vamos para cima!');
  assert.strictEqual(linhaExpo(46000), '96% Exposição · Está quase, último gás!');
  assert.strictEqual(linhaExpo(48000), '100% Exposição · Patinete garantido!');
  assert.doesNotMatch(mensagemWhatsApp(comTotal(25228, 4624, 124774, '2026-12-21')), /faltam/);
});

test('meta: botão de compartilhar abre o WhatsApp com a mensagem pronta', () => {
  assert.match(html, /id="zap"/);
  assert.match(codigo, /'https:\/\/wa\.me\/\?text=' \+ encodeURIComponent\(mensagemWhatsApp\(M\)\)/);
});

test('meta: rota /meta publicada e as imagens existem', () => {
  assert.match(ler('vercel.json'), /"source": "\/meta", "destination": "\/meta\.html"/);
  for (const m of html.matchAll(/\/public\/meta\/([\w.]+)/g)) assert.ok(fs.existsSync(caminho('public/meta/' + m[1])), 'falta public/meta/' + m[1]);
});

// Imagem da meta (26/11): vai junto no WhatsApp, pelo botão (celular) e pelo robô das 17:30.
test('meta: imagem para compartilhar = topo + total + operações, sem os botões de gráfico, o cartão do prêmio e o botão', () => {
  assert.match(html, /cdnjs\.cloudflare\.com\/ajax\/libs\/html2canvas\/1\.4\.1\/html2canvas\.min\.js/);
  const f = codigo.match(/async function imagemDaMeta\(\)[\s\S]*?\n    }\n/)[0];
  assert.match(f, /\.topo'\), document\.querySelector\('\.total'\), document\.getElementById\('ops'\)/);
  assert.match(f, /el\.id === 'modos' \|\| el\.id === 'premio-grupo' \|\| el\.id === 'zap'/);
  // durante a foto: sem o brilho da barra e sem a sombra interna do card do GIP (sairia moldura grossa)
  assert.match(f, /classList\.add\('capturando'\)[\s\S]*finally \{ document\.body\.classList\.remove\('capturando'\)/);
  assert.match(html, /\.capturando \.trilho \.enche::after \{ display: none; \}/);
});

test('meta: o botão manda a imagem junto (preparada antes do toque) pelo compartilhar do aparelho', () => {
  assert.match(codigo, /setTimeout\(async \(\) => \{\s*try \{ const b = await imagemDaMeta\(\)/);
  assert.match(codigo, /navigator\.share\(\{ files: \[arquivoMeta\], text: texto \}\)/);
  assert.match(codigo, /if \(err\.name !== 'AbortError'\) copiarEAbrir\(/);
});

// 02/12: "quando eu compartilho no whatsapp (computador) não vai imagem nenhuma junto". O computador só copiava a
// imagem e abria o WhatsApp com o texto (tinha que colar com Ctrl+V). O Windows com Edge/Chrome tem o mesmo
// "compartilhar" do celular, e o WhatsApp do computador aparece nele: agora usa ele também no computador.
test('meta: no computador também usa o compartilhar do sistema (Windows) com a imagem, não só no celular', () => {
  const clique = codigo.match(/zap\.addEventListener\('click'[\s\S]*?\n    \}\);/)[0];
  assert.doesNotMatch(clique, /pointer: coarse/, 'não pode limitar o compartilhar com imagem ao celular');
  assert.match(clique, /if \(navigator\.canShare && navigator\.canShare\(\{ files: \[arquivoMeta\] \}\)\) \{/);
});

test('meta: prévia do link no WhatsApp usa endereço completo da imagem', () => {
  assert.match(html, /<meta property="og:image" content="https:\/\/topfinds\.com\.br\/public\/meta\/moto\.png">/);
});

test('meta: imagem quase quadrada (título em cima, total à esquerda, operações à direita) para o WhatsApp não cortar', () => {
  // 26/11: empilhada em pé (848x2262) o WhatsApp cortava a prévia no meio
  const f = codigo.match(/async function imagemDaMeta\(\)[\s\S]*?\n    }\n/)[0];
  assert.match(f, /const W = 3 \* m \+ 2 \* col, H = 3 \* m \+ topo\.height \+ alto;/);
  assert.match(f, /g\.drawImage\(ops, 2 \* m \+ col/);
});

// 30/11: "o botão não manda a imagem junto". No computador mandava só o texto (não existe o "compartilhar" do
// celular) e, no celular, quem tocava antes da imagem ficar pronta também ia só com o texto.
test('meta: botão espera a imagem ficar pronta ("Preparando imagem") antes de liberar', () => {
  assert.match(codigo, /zap\.classList\.add\('preparando'\)/);
  assert.match(codigo, /zap\.classList\.remove\('preparando'\)/);
  assert.match(html, /\.zap\.preparando \{[^}]*pointer-events: none/);
});

test('meta: no computador o botão copia a imagem e abre o WhatsApp com o texto (é só colar com Ctrl+V)', () => {
  assert.match(codigo, /navigator\.clipboard\.write\(\[new ClipboardItem\(\{ 'image\/png': arquivoMeta \}\)\]\)/);
  assert.match(codigo, /window\.open\(zap\.href, '_blank'/);
  assert.match(codigo, /Ctrl\+V/);
});

test('meta: na tela larga (computador) a imagem empilha as partes, para não sair comprida demais para o lado', () => {
  const f = codigo.match(/async function imagemDaMeta\(\)[\s\S]*?\n    }\n/)[0];
  assert.match(f, /if \(innerWidth >= 1000\)/);
});

test('meta: rodapé mostra quando foi a última atualização (02/12, pedido do Douglas)', () => {
  const textoAtualizado = extrairFuncao(codigo, 'textoAtualizado', {});
  assert.strictEqual(textoAtualizado('2026-12-02T11:51'), 'Atualizado pela última vez em: 02/12 às 11:51');
  assert.strictEqual(textoAtualizado(null), 'Atualizado todo dia', 'sem dado ainda, mantém o texto antigo');
  assert.match(html, /id="rodape"/);
  assert.match(codigo, /textoAtualizado\(data\.atualizado_em\)/);
});
