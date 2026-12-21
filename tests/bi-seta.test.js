'use strict';
// Robô do Seta: ele só exporta as planilhas (Resumo das Vendas + Listagem das Vendas) e manda as linhas cruas;
// as contas e a conferência ficam no bi-importar. Gabarito: Exposição, 17/11/2026 (conferido com o relatório e o Analytics).
const test = require('node:test');
const assert = require('node:assert');
const { ler, carregarEdge } = require('./helpers/carregar');

const { pegar } = carregarEdge('bi-importar');
const kpiDasPlanilhas = pegar('kpiDasPlanilhas');
const prepararPlanilhas = pegar('prepararPlanilhas');
const dataDoSeta = pegar('dataDoSeta');
const j = x => JSON.parse(JSON.stringify(x));
const HOJE = '2026-11-18';
const fx = JSON.parse(ler('tests/fixtures/seta_expo_20261117.json'));
const plan = (extra = {}) => ({ operacao: 'Exposicao', data: '2026-11-17', resumo: fx.resumo, listagem: fx.listagem, ...extra });

test('17/11 da Exposição: faturamento, lucro (sem o frete), vendas, ticket e P.A batem com o Seta', () => {
  const r = j(kpiDasPlanilhas(plan(), HOJE));
  assert.strictEqual(r.ok, true, r.motivo);
  assert.deepStrictEqual(r.linha, {
    operacao: 'Exposicao', data: '2026-11-17', fonte: 'automacao',
    faturamento: 25995.93, margem: 12326, ticket_medio: 206.32, pecas_atendimento: 4.65, qtd_vendas: 126, pecas: 586,
  });
});

test('vendas: conta o número da venda uma vez só (venda dividida entre vendedoras) e ignora devoluções', () => {
  const listagem = [
    { codigo: '1', data: '17-Nov-26', total: 100 }, { codigo: '1', data: '17-Nov-26', total: 50 },
    { codigo: '2', data: '17-Nov-26', total: -30 }, { codigo: '3', data: '17-Nov-26', total: 80 },
  ];
  const resumo = [{ quantidade: 5, total: 200, lucro: 90, frete: 0 }];
  const r = j(kpiDasPlanilhas(plan({ resumo, listagem }), HOJE));
  assert.strictEqual(r.linha.qtd_vendas, 2);
  assert.strictEqual(r.linha.ticket_medio, 100);
  assert.strictEqual(r.linha.pecas_atendimento, 2.5);
});

test('conferência: listagem com venda de outro dia é recusada (o filtro de data não pegou)', () => {
  const listagem = fx.listagem.map((l, i) => i === 3 ? { ...l, data: '16-Nov-26' } : l);
  const r = j(kpiDasPlanilhas(plan({ listagem }), HOJE));
  assert.strictEqual(r.ok, false);
  assert.match(r.motivo, /outro dia/);
});

test('conferência: resumo e listagem com totais diferentes são recusados (não grava número errado)', () => {
  const resumo = fx.resumo.map((l, i) => i === 0 ? { ...l, total: l.total + 10 } : l);
  const r = j(kpiDasPlanilhas(plan({ resumo }), HOJE));
  assert.strictEqual(r.ok, false);
  assert.match(r.motivo, /não batem/);
});

test('dia sem venda nenhuma não vira faturamento zero (fica de fora e é avisado)', () => {
  const r = j(kpiDasPlanilhas(plan({ resumo: [], listagem: [] }), HOJE));
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.semVendas, true);
});

test('data do Seta: "17-Nov-26" e "17/11/2026" viram aaaa-mm-dd; lixo vira null', () => {
  assert.strictEqual(dataDoSeta('17-Nov-26'), '2026-11-17');
  assert.strictEqual(dataDoSeta('03-Feb-27'), '2027-02-03');
  assert.strictEqual(dataDoSeta('17/11/2026'), '2026-11-17');
  assert.strictEqual(dataDoSeta('2026-11-17'), '2026-11-17');
  assert.strictEqual(dataDoSeta('ontem'), null);
});

test('lote de planilhas: as boas viram linhas; as recusadas voltam com o motivo, operação e dia', () => {
  const r = j(prepararPlanilhas([plan(), plan({ operacao: 'Loja X' }), plan({ data: '2026-11-16' })], HOJE));
  assert.strictEqual(r.boas.length, 1);
  assert.deepStrictEqual(r.erros.map(e => e.linha), [2, 3]);
  assert.match(r.erros[1].motivo, /outro dia/);
});

test('a função aceita planilhas e tem modo ensaio (calcula e devolve sem gravar)', () => {
  const fonte = ler('_ds/bi-importar_index.ts');
  assert.match(fonte, /corpo\?\.planilhas/);
  assert.match(fonte, /corpo\?\.ensaio === true/);
});

test('robô do Seta: segredos só no arquivo de configuração do PC, nunca no código', () => {
  const py = ler('scripts/seta_robo.py');
  assert.match(py, /SAFI-robo/);
  assert.match(py, /config\.ini/);
  assert.doesNotMatch(py, /senha\s*=\s*['"][^'"]+['"]/i);
  assert.doesNotMatch(py, /Bearer [A-Za-z0-9]{12,}/);
  assert.match(py, /"planilhas"/);
});

test('robô do Seta: comando token enxerga a linha "token =" vazia (não lê a linha de baixo)', () => {
  const py = ler('scripts/seta_robo.py');
  const ini = py.match(/def criar_token\(\):[\s\S]*?re\.search\(r'\(\?(\w+)\)(.*?)', txt\)/);
  assert.ok(ini, 'regex do criar_token não encontrada');
  const re = new RegExp(ini[2], ini[1]);
  const cfg = '[seta exposicao]\nusuario = a\nsenha = b\n\n[safi]\ntoken = \n\n[lojas]\nexposicao = 1\n';
  const m = cfg.match(re);
  assert.ok(m, 'não achou a linha token');
  assert.equal(m[1], '', 'linha vazia tem que ser lida como vazia');
  const cheio = cfg.replace('token = ', 'token = abc123');
  assert.equal(cheio.match(re)[1], 'abc123');
});

test('robô do Seta: confere cada relatório logo após exportar e tenta de novo se vier trocado', () => {
  const py = ler('scripts/seta_robo.py');
  // 07/12: a exportação de cada relatório saiu do exportar_dia para o exportar_relatorio (o dia agora também refaz o período)
  const fn = py.match(/def exportar_relatorio\([\s\S]*?\r?\n\r?\n\r?\n/);
  assert.ok(fn, 'exportar_relatorio não encontrada');
  assert.match(fn[0], /for tentativa in range/);
  assert.match(fn[0], /salvar_como\(caminho\)[\s\S]*ler_planilha\(caminho, colunas\)/);
  assert.match(py, /TENTATIVAS_RELATORIO = [2-5]\b/);
});

test('robô do Seta: grava o passo a passo e os erros em robo.log (para conferir rodadas agendadas)', () => {
  const py = ler('scripts/seta_robo.py');
  assert.match(py, /robo\.log/);
  const fnLog = py.match(/def log\([\s\S]*?\r?\n\r?\n\r?\n/);
  assert.ok(fnLog);
  assert.match(fnLog[0], /open\(LOG/);
  assert.match(py, /if __name__ == '__main__':[\s\S]*except Exception[\s\S]*log\('ERRO/);
});

test('robô do Seta: dia sem vendas (feriado) — reconhece o aviso do Seta e manda o dia vazio', () => {
  const py = ler('scripts/seta_robo.py');
  const pad = py.match(/SEM_REGISTRO = r'([^']+)'/);
  assert.ok(pad, 'padrão do aviso não encontrado');
  const re = new RegExp(pad[1], 'i');
  for (const t of ['Nenhum registro encontrado!', 'Não há dados para exibir', 'Não foram encontrados registros', 'Sem movimento no período'])
    assert.match(t, re, t);
  for (const t of ['Deseja realmente sair?', 'Erro ao conectar no banco'])
    assert.doesNotMatch(t, re, t);
  assert.match(py, /except SemRegistros:[\s\S]*?return False/);
  assert.match(py, /def dia_sem_vendas[\s\S]*?'resumo': \[\], 'listagem': \[\]/);
  assert.match(py, /exportar_dia\(top, form, loja, d\) is False[\s\S]*?dia_sem_vendas/);
});

test('robô do Seta: erro num dia não perde os dias bons (manda ao SAFI e só depois acusa o erro)', () => {
  const py = ler('scripts/seta_robo.py');
  const fn = py.match(/def rodar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(fn, /falha = falha or e/);
  const envio = fn.indexOf('enviar(cfg, planilhas');
  const ultimoRaise = fn.lastIndexOf('raise falha');
  assert.ok(envio > 0 && ultimoRaise > envio, 'o erro tem que ser acusado depois do envio');
});

test('robô do Seta: agendamento — 08:32, ao entrar e ao desbloquear, como administrador, sem rodar duas vezes juntas', () => {
  const xml = ler('scripts/seta_agendamento.xml');
  assert.match(xml, /<StartBoundary>[^<]*T08:32:00<\/StartBoundary>/);
  assert.match(xml, /<LogonTrigger>/);
  assert.match(xml, /<StateChange>SessionUnlock<\/StateChange>/);
  assert.match(xml, /<RunLevel>HighestAvailable<\/RunLevel>/);
  assert.match(xml, /<LogonType>InteractiveToken<\/LogonType>/);
  assert.match(xml, /<MultipleInstancesPolicy>IgnoreNew<\/MultipleInstancesPolicy>/);
  assert.match(xml, /<Arguments>[^<]*agendado<\/Arguments>/);
  assert.match(ler('scripts/instalar-agendamento.ps1'), /Register-ScheduledTask[\s\S]*-Xml/);
});

test('robô do Seta: modo agendado só age se faltar dia, respeita tela bloqueada e Seta em uso, e avisa com "Adiar"', () => {
  const py = ler('scripts/seta_robo.py');
  const fn = py.match(/def agendado\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  const ordem = ['faltam_dias(', 'tela_bloqueada()', 'seta_aberto()', "perguntar_antes_seguro() == 'adiar'", 'rc = rodar(cfg'].map(s => fn.indexOf(s));
  ordem.forEach((i, k) => assert.ok(i > 0, 'faltou o passo ' + k));
  assert.deepEqual([...ordem].sort((a, b) => a - b), ordem, 'a ordem dos passos mudou');
  assert.match(py, /Adiar %d min' % ADIAR_MINUTOS/);
  assert.match(py, /args\[0\] == 'agendado'/);
});

test('robô do Seta: "buscar" dia avulso não mexe no estado.json (não volta a rotina para trás)', () => {
  const py = ler('scripts/seta_robo.py');
  assert.match(py, /rodar\(cfg, pedidos=\{loja: \[date\.fromisoformat/);
  assert.match(py, /if not ensaio and r\.get\('ok'\) and pedidos is None:/);
});

test('robô do Seta: aviso chamativo (fonte própria, sem barra do Windows, pisca, som) e comando "aviso" para ver como fica', () => {
  const py = ler('scripts/seta_robo.py');
  const fn = py.match(/def perguntar_antes\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  const mold = py.match(/def moldura_geronia\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(fn, /moldura_geronia\(/);
  assert.match(fn, /font=\(/);
  assert.match(mold, /overrideredirect\(True\)/);
  assert.match(mold, /MessageBeep/);
  assert.match(fn, /<Escape>/);
  assert.match(py, /args\[0\] == 'aviso'/);
});

test('robô do Seta: aviso com a cara do GerônIA (foto dele, fundo escuro com brilho roxo/azul, âmbar, vidro)', () => {
  const py = ler('scripts/seta_robo.py');
  const aviso = py.match(/def perguntar_antes\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  const fn = py.match(/def moldura_geronia\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(fn, /GerônIA\.png/);
  assert.match(fn, /#080b14/i);   // fundo do GerônIA
  assert.match(fn, /#7c3aed/i);   // brilho roxo
  assert.match(fn, /#1d4ed8/i);   // brilho azul
  assert.match(fn, /#f59e0b/i);   // âmbar dos botões do GerônIA
  assert.match(fn, /#4ade80/i);   // bolinha verde "online"
  assert.match(aviso, /create_arc\(/); // anel do tempo
  assert.doesNotMatch(py, /#00d4ff|#ff2bd6/i, 'saíram o azul holográfico e o neon rosa');
  assert.ok(require('node:fs').existsSync(require('node:path').join(__dirname, '..', 'public', 'GerônIA.png')));
});

test('robô do Seta: o aviso roda em processo separado; se ele travar, o robô segue a rotina (não perde o dia)', () => {
  const py = ler('scripts/seta_robo.py');
  const fn = py.match(/def perguntar_antes_seguro\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  const sep = py.match(/def janela_separada\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(sep, /subprocess\.run\(/);
  assert.match(sep, /returncode in \(0, 10\)/);
  assert.match(fn, /== 10 else 'agora'/);
  assert.match(py, /return 10 if perguntar_antes\(/);
});

test('robô do Seta: logo após ligar o PC o Seta demora a escrever o nome da loja no título — o robô espera em vez de dar erro (25/11)', () => {
  const py = ler('scripts/seta_robo.py');
  const fn = py.match(/def entrar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(fn, /loja = esperar\(lambda: loja_ou_nada\(top\), \d+\)/);
  assert.doesNotMatch(fn, /loja = loja_da_janela\(top\)/);
  const abrir = py.match(/def abrir_seta\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(abrir, /def pronto\(\):[\s\S]*?loja_ou_nada\(t\)[\s\S]*?return t/, 'abrir_seta só pode seguir quando o nome da loja já estiver no título');
  const ou = py.match(/def loja_ou_nada\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(ou, /return None/);
  assert.doesNotMatch(ou, /raise/);
});

test('robô do Seta: minimiza as outras janelas antes de abrir o Seta (senão ele abre por baixo) e devolve tudo no fim (25/11)', () => {
  const py = ler('scripts/seta_robo.py');
  assert.match(py, /def minimizar_tudo\([\s\S]*?MinimizeAll\(\)/);
  assert.match(py, /def restaurar_tudo\([\s\S]*?UndoMinimizeALL\(\)/);
  const fn = py.match(/def rodar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  const min = fn.indexOf('minimizar_tudo()'), abre = fn.indexOf('abrir_seta(cfg, loja)');
  assert.ok(min > 0 && min < abre, 'minimizar antes de abrir o Seta');
  assert.match(fn, /finally:[\s\S]*?restaurar_tudo\(\)/, 'devolver as janelas mesmo se der erro');
});

test('robô do Seta: se o aviso cair (erro do desenho da janela), tenta de novo com folga e guarda o erro num arquivo (25-26/11)', () => {
  const py = ler('scripts/seta_robo.py');
  const fn = py.match(/def janela_separada\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(fn, /for tentativa in range\(tentativas\)/);
  assert.match(fn, /'-X', 'faulthandler'/);
  assert.match(fn, /stderr=err/);
  assert.match(py, /AVISO_ERRO = os\.path\.join\(PASTA, 'aviso_erro\.log'\)/);
  const seguro = py.match(/def perguntar_antes_seguro\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(seguro, /janela_separada\(\['aviso', str\(segundos\)\], segundos \+ 60, tentativas=3, espera=30\)/);
  assert.match(seguro, /== 10/);
});

test('robô do Seta (26/11): no fim, se deu certo, o GerônIA mostra o resumo do que foi para o SAFI', () => {
  const py = ler('scripts/seta_robo.py');
  const rodar = py.match(/def rodar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(rodar, /RESUMO\[:\] = /, 'rodar guarda o que o SAFI gravou');
  assert.ok(rodar.indexOf('RESUMO[:] = ') > rodar.indexOf("if r.get('erro'):"), 'só guarda depois de conferir que o SAFI não deu erro');
  const ag = py.match(/def agendado\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(ag, /rc = rodar\(cfg[\s\S]*?if RESUMO:[\s\S]*?mostrar_pronto_seguro\(RESUMO\)[\s\S]*?return rc/);
  const seguro = py.match(/def mostrar_pronto_seguro\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(seguro, /json\.dump/);
  assert.match(seguro, /janela_separada\(\['pronto'/);
  const tela = py.match(/def aviso_pronto\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.ok(py.includes("URL_BI = 'https://topfinds.com.br/bi'"), 'o SAFI fica em topfinds.com.br (painel.topfinds.com.br não existe)');
  for (const s of ['Abrir o BI', 'webbrowser.open(URL_BI)', 'linhas_do_resumo(resumo)', "'<Return>'", "'<Escape>'", 'moldura_geronia(']) assert.ok(tela.includes(s), 'falta ' + s);
  // 30/11: as linhas (inclusive "sem vendas no dia") passaram para linhas_do_resumo, que agrupa quando são muitas
  assert.ok(py.match(/def linhas_do_resumo\([\s\S]*?\r?\n\r?\n\r?\n/)[0].includes('sem vendas'), 'falta sem vendas');
  assert.match(py, /args\[0\] == 'pronto'/);
});

test('robô do Seta (26/11): janelinha de progresso no canto — 5 etapas na ordem, barra com %, sem atrapalhar os cliques', () => {
  const py = ler('scripts/seta_robo.py');
  assert.match(py, /ETAPAS = \(\('Exposição', 'Seta'\), \('Via Closet', 'Seta'\), \('E-commerce', 'GeFinance'\), \('Enviando', 'ao SAFI'\), \('Concluído', ''\)\)/);
  const jan = py.match(/def janela_progresso\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(jan, /0x20/, 'WS_EX_TRANSPARENT: o clique do robô atravessa a janelinha');
  assert.match(jan, /0x08000000/, 'WS_EX_NOACTIVATE: nunca rouba o foco do Seta');
  assert.match(jan, /mostrar\(pos='canto', ativa=False\)/);
  assert.match(jan, /processo_vivo\(pid_robo\)/, 'fecha sozinha se o robô sumir');
  const cls = py.match(/class Progresso:[\s\S]*?\r?\n\r?\n\r?\nPROGRESSO = Progresso\(\)/)[0];
  assert.match(cls, /subprocess\.Popen\(/, 'abre a janelinha sem travar o robô');
  assert.match(cls, /os\.replace\(tmp, PROGRESSO_ARQ\)/, 'grava o arquivo inteiro de uma vez (a janelinha nunca lê pela metade)');
  assert.match(cls, /if self\.ativo:/, 'desligado (fora da rotina agendada) não faz nada');
  const rodar = py.match(/def rodar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  for (const s of ["PROGRESSO.etapa(i, 'abrindo o Seta'", "PROGRESSO.feito(i, ", "PROGRESSO.falhou(i, ", "PROGRESSO.etapa(3, 'mandando as lojas'", 'PROGRESSO.feito(3, ']) assert.ok(rodar.includes(s), 'falta ' + s);
  const ag = py.match(/def agendado\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(ag, /PROGRESSO\.abrir\(\)[\s\S]*?rc = rodar\([\s\S]*?PROGRESSO\.fim\(erro=e\)[\s\S]*?PROGRESSO\.fim\(\)/);
  assert.match(py, /args\[0\] == 'progresso'/);
  assert.match(py, /args\[0\] == 'progresso-demo'/);
});

test('robô do Seta (26/11): barra de progresso fluida — anima a ~30 quadros/s, anda sozinha sem passar do fim da etapa, nunca volta', () => {
  const py = ler('scripts/seta_robo.py');
  const alvo = py.match(/def alvo_suave\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(alvo, /teto = sum\(PESOS\[:i \+ 1\]\) - 1/, 'não passa do fim da etapa atual');
  assert.match(alvo, /ANDA_SOZINHA/);
  const ap = py.match(/def aproximar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(ap, /if alvo <= atual:\s*\r?\n\s*return atual/, 'nunca anda para trás');
  const jan = py.match(/def janela_progresso\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(jan, /g\.root\.after\(33, anima\)/);
  assert.match(jan, /alvo_suave\(est, agora - vis\['desde'\]\)/);
});

test('robô do Seta (24/11): Windows recusou trazer o Seta para a frente — tenta destravar (Alt) antes de desistir', () => {
  const py = ler('scripts/seta_robo.py');
  const usos = py.split(/\r?\n/).filter(l => /\.set_focus\(\)/.test(l));
  assert.equal(usos.length, 1, 'só a função focar() pode chamar set_focus direto; achei: ' + usos.join(' | '));
  const fn = py.match(/def focar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(fn, /keybd_event\(0x12/);
  assert.match(fn, /SetForegroundWindow/);
});

test('robô do Seta (24/11): tela bloqueada também é reconhecida pela tela de login do Windows (LogonUI)', () => {
  const fn = ler('scripts/seta_robo.py').match(/def tela_bloqueada\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(fn, /LogonUI/);
});

test('robô do Seta (24/11): se der erro, fecha o Seta que ele mesmo abriu (senão a próxima rodada acha "Seta aberto")', () => {
  const py = ler('scripts/seta_robo.py');
  assert.match(py, /SETAS_ABERTOS\.append\(/);
  const fn = py.match(/def rodar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(fn, /fechar_setas_abertos\(\)/);
  assert.match(py, /def fechar_setas_abertos\([\s\S]*?\.kill\(\)/);
});

test('robô do Seta: clicar no aviso responde na hora (sai do processo sem desmontar a janela, que derrubava o Python)', () => {
  // 27/11: clicou em "Começar agora", a janela sumiu (Tk caiu com "alloc: invalid block" ao destruir a janela dentro
  // do clique) e o robô ficou ~1 min tentando abrir o aviso de novo. Agora o clique termina o processo direto
  // com o código da resposta (0 = começar, 10 = adiar), sem passar pelo destroy.
  const py = ler('scripts/seta_robo.py');
  const aviso = py.match(/def perguntar_antes\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  const pronto = py.match(/def aviso_pronto\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(aviso, /def adiar\(_=None\):\s*\n\s*os\._exit\(10\)/);
  assert.match(aviso, /def comecar\(_=None\):\s*\n\s*os\._exit\(0\)/);
  for (const f of [aviso, pronto]) assert.doesNotMatch(f, /root\.destroy\(\)/);
});

test('robô do Seta: se o Seta não abre direito (erro do FoxPro na 1ª abertura do dia), fecha, espera 90 s e tenta de novo', () => {
  // 27/11 e 30/11: a 1ª abertura da Exposição de manhã deu "Cannot locate the Microsoft Visual FoxPro support
  // library" (a janela some e o robô perde o "handle"); na rodada seguinte, quase 1 h depois, abriu normal.
  const py = ler('scripts/seta_robo.py');
  const r = py.match(/def rodar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(r, /for tentativa in \(1, 2\):/);
  assert.match(r, /if tentativa == 1 and seta_nao_abriu\(e\):[\s\S]*?fechar_setas_abertos\(\)[\s\S]*?time\.sleep\(90\)[\s\S]*?continue/);
  assert.match(py.match(/def seta_nao_abriu\([\s\S]*?\r?\n\r?\n\r?\n/)[0], /window handle/);
});

test('robô do Seta: gravar o estado das lojas não apaga a data do GeFinance (senão ele roda de novo a cada gatilho)', () => {
  // 30/11: o GeFinance rodou 2x no dia; o rodar() tinha lido o estado ANTES do GeFinance gravar a data dele e,
  // ao gravar as lojas no fim, escrevia por cima com a cópia velha.
  const r = ler('scripts/seta_robo.py').match(/def rodar\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(r, /atual = ler_estado\(\)[\s\S]*?atual\.update\([\s\S]*?gravar_estado\(est\)/);
});

test('robô do Seta: fila de dias avulsos (pedidos.json) roda pela tarefa agendada, como administrador, e some quando dá certo', () => {
  // 30/11: buscar outubro (01 a 25/10) das lojas. O comando "buscar" exige administrador e o Claude não abre
  // janela de administrador; a tarefa "SAFI - Robo do Seta" já roda assim. Os dias ficam em SAFI-robo\pedidos.json.
  const py = ler('scripts/seta_robo.py');
  const fn = nome => py.match(new RegExp('def ' + nome + '\\([\\s\\S]*?\\r?\\n\\r?\\n\\r?\\n'))[0];
  const lp = fn('ler_pedidos');
  assert.match(lp, /('Exposicao', 'ViaCloset')/);
  assert.match(lp, /< hoje/, 'só dias que já passaram');
  const ag = fn('agendado');
  assert.match(ag, /pendentes = ler_pedidos\(/);
  assert.match(ag, /if not faltam_dias\(ler_estado\(\), date\.today\(\)\) and not pendentes:/);
  assert.match(ag, /rodar\(cfg, pedidos=pendentes/);
  assert.match(ag, /os\.remove\(PEDIDOS\)/);
});

test('robô do Seta: a fila de dias avulsos aceita HOJE só quando pedido (parcial do dia; o dia fechado substitui no dia seguinte)', () => {
  // 01/12: 1º dia da meta de peças — o Douglas quis as vendas de hoje (parciais) já na página /meta.
  const py = ler('scripts/seta_robo.py');
  const lp = py.match(/def ler_pedidos\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(lp, /incluir_hoje = bool\(bruto\.get\('incluir_hoje'\)\)/);
  assert.match(lp, /if dia < hoje or \(incluir_hoje and dia == hoje\):/);
});

test('robô do Seta: data ignorada pelo Seta (07/12: saiu a listagem desde 2022) — confere as datas e refaz o dia', () => {
  const py = ler('scripts/seta_robo.py');
  // datas da listagem conferidas com o dia pedido, com o mês em inglês fixo (não depende do idioma do Windows)
  const fora = py.match(/def datas_fora_do_dia\([\s\S]*?\r?\n\r?\n\r?\n/);
  assert.ok(fora, 'datas_fora_do_dia não encontrada');
  assert.match(py, /MESES_SETA = \['Jan', 'Feb', 'Mar'/);
  assert.match(fora[0], /MESES_SETA\[dia\.month - 1\]/);
  assert.doesNotMatch(fora[0], /strftime\('%b'\)|%b/);
  // exportar_dia: redigita as datas e exporta de novo quando o período vem errado
  const fn = py.match(/def exportar_dia\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(fn, /for vez in range\(1, TENTATIVAS_PERIODO \+ 1\)/);
  assert.match(fn, /digitar_data\(form, 'data_inicial', dia, vez\)[\s\S]*datas_fora_do_dia\(/);
  assert.match(py, /TENTATIVAS_PERIODO = [2-5]\b/);
  // relatório gigante (anos de vendas) demora a gravar: espera mais antes de desistir
  assert.match(py, /def salvar_como\(caminho, espera=20, espera_arquivo=(\d+)\)/);
  assert.ok(+py.match(/espera_arquivo=(\d+)/)[1] >= 90);
  // planilha que o leitor não consegue abrir (gigante) vira PlanilhaIlegivel e entra na nova tentativa do dia
  const lp = py.match(/def ler_planilha\([\s\S]*?\r?\n\r?\n\r?\n/)[0];
  assert.match(lp, /except Exception as e:[\s\S]*raise PlanilhaIlegivel/);
  assert.match(py, /class PlanilhaIlegivel\(RuntimeError\)/);
  assert.match(fn, /except PlanilhaIlegivel/);
});

test('robô do Seta: se o nome da loja some do título logo depois de abrir, espera voltar em vez de dar erro', () => {
  // 21/12: a Via abriu com "Empresa: Via Closet", o Seta reescreveu o título por um instante
  // e o robô parou com "não reconheci a loja no título" (Via de 18 a 20/12 ficou sem atualizar).
  const py = ler('scripts/seta_robo.py');
  const fn = py.match(/def abrir_seta\([\s\S]*?\r?\n\r?\n\r?\n/);
  assert.ok(fn, 'abrir_seta não encontrada');
  assert.match(fn[0], /time\.sleep\(3\)\s+[\s\S]*?esperar\(lambda: loja_ou_nada\(top\), \d+/);
});
