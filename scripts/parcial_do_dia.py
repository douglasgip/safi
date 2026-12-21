"""17:25 — meta de peças com as vendas de HOJE e, logo depois, a mensagem no grupo (01/12/2026, pedido do Douglas).

Ordem: (1) e-commerce de hoje no GeFinance (não usa a tela); (2) lojas de hoje: grava a fila de dias avulsos
(SAFI-robo\\pedidos.json com "incluir_hoje") e dispara a tarefa "SAFI - Robo do Seta", que roda como administrador,
mostra o aviso do GerônIA e usa o mouse uns 3 minutos; (3) espera a fila sumir (lojas prontas) por até 20 min;
(4) manda a mensagem da meta no grupo (whatsapp_robo). Os números de hoje são parciais: a rotina das 08:32 do
dia seguinte busca o dia fechado e substitui. Só roda nos dias da meta (fora deles não usa o mouse à toa).

Agendador: tarefa "SAFI - Meta parcial 17h25" (usuário comum). Uso manual: python parcial_do_dia.py
"""
import json
import os
import subprocess
import sys
import time
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import seta_robo as base  # noqa: E402
import gefinance_robo  # noqa: E402
import whatsapp_robo  # noqa: E402

LIMITE_LOJAS = 20 * 60  # segundos esperando as lojas antes de mandar a mensagem com o que tiver


def periodo_meta():
    """(hoje, inicio, fim) da meta, lidos da porta pública (a mesma da página /meta)."""
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(channel='msedge')
        try:
            pg = b.new_page()
            pg.goto(whatsapp_robo.URL_META, wait_until='domcontentloaded', timeout=60000)
            pg.wait_for_function('typeof sb !== "undefined"', timeout=60000)
            d = pg.evaluate("async () => (await sb.rpc('meta_pecas_publica')).data")
        finally:
            b.close()
    return date.fromisoformat(d['hoje']), date.fromisoformat(d['inicio']), date.fromisoformat(d['fim'])


def gefinance_hoje(cfg, hoje):
    """E-commerce de hoje (parcial): filtra só o dia de hoje no GeFinance e manda ao SAFI. Devolve as peças."""
    resp, pecas = gefinance_robo.buscar(cfg, periodo=(hoje, hoje))
    linhas = [l for l in gefinance_robo.linhas_do_gefinance(resp, hoje + timedelta(days=1)) if l['data'] == hoje.isoformat()]
    for l in linhas:
        if l['data'] in pecas:
            l['pecas'] = pecas[l['data']]
    r = base.enviar(cfg, linhas=linhas)
    if r.get('erro'):
        raise RuntimeError('SAFI: ' + str(r['erro']))
    # A janela de "pronto" do GerônIA (depois das lojas) mostra o e-commerce deste arquivo: grava o dia de HOJE
    # (01/12: sem isso ela mostrava o último dia da rotina da manhã, "30/11").
    if linhas:
        with open(gefinance_robo.ULTIMO, 'w', encoding='utf-8') as f:
            json.dump({'quando': hoje.isoformat(), 'hora': time.strftime('%H:%M'), 'linhas': linhas}, f, ensure_ascii=False)
    return sum(int(l.get('pecas') or 0) for l in linhas)


def pedir_lojas_hoje(hoje):
    """Põe as duas lojas de hoje na fila de dias avulsos e dispara a tarefa do robô (que roda como administrador)."""
    with open(base.PEDIDOS, 'w', encoding='utf-8') as f:
        json.dump({'Exposicao': [hoje.isoformat()], 'ViaCloset': [hoje.isoformat()], 'incluir_hoje': True}, f)
    subprocess.run(['schtasks', '/run', '/tn', 'SAFI - Robo do Seta'], check=True, capture_output=True)


def esperar_lojas(limite=LIMITE_LOJAS):
    """Espera o robô das lojas terminar (a fila some quando dá certo). True = terminou; False = desisti de esperar."""
    fim = time.time() + limite
    while time.time() < fim:
        if not os.path.exists(base.PEDIDOS):
            return True
        time.sleep(10)
    return False


TEXTO_BLOQUEADA = ('SAFI · Meta de peças\n\n'
                   'A tela do computador está bloqueada, então as vendas das lojas de hoje não atualizaram.\n'
                   'Por isso a mensagem da meta NÃO foi para o grupo Informativo Colaboradores hoje.\n\n'
                   'Desbloqueie o computador para as lojas atualizarem.')


def bloqueada_sem_mensagem():
    """21/12 (pedido do Douglas): com a tela bloqueada as lojas não atualizam. Aí NÃO manda a meta no grupo
    (sairia só com o GIP andando) e avisa o Douglas no "Douglas Pessoal"."""
    base.log('17:25: tela bloqueada; não mando a mensagem no grupo, aviso o Douglas')
    try:
        whatsapp_robo.aviso_pessoal(TEXTO_BLOQUEADA)
    except Exception as e:
        base.log('17:25: não consegui mandar o aviso (%s)' % e)
    return 0


def main():
    cfg = base.carregar_config()
    hoje, inicio, fim = periodo_meta()
    # Dia seguinte ao fim: só a mensagem final (resultado), sem parcial.
    if not (inicio <= hoje <= fim + timedelta(days=1)):
        base.log('17:25: fora do período da meta (%s a %s), nada a fazer' % (inicio.strftime('%d/%m'), fim.strftime('%d/%m')))
        return 0
    if hoje <= fim:
        try:
            base.log('17:25: e-commerce de hoje:', gefinance_hoje(cfg, hoje), 'peças')
        except Exception as e:
            base.log('17:25: não consegui o e-commerce de hoje (%s); sigo' % e)
    if base.tela_bloqueada():
        return bloqueada_sem_mensagem()
    if hoje <= fim:
        try:
            pedir_lojas_hoje(hoje)
            if esperar_lojas():
                base.log('17:25: lojas de hoje atualizadas')
            elif base.tela_bloqueada():
                return bloqueada_sem_mensagem()
            else:
                base.log('17:25: as lojas não terminaram em %d min; mando a mensagem com o que já tem' % (LIMITE_LOJAS // 60))
        except Exception as e:
            base.log('17:25: não consegui disparar as lojas (%s); mando a mensagem com o que já tem' % e)
    whatsapp_robo.rodar('')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        import traceback
        base.log('17:25: ERRO:', e)
        base.log(traceback.format_exc())
        sys.exit(1)
