// Edge Function: avisos-diarios
// Deploy target: Supabase project ujsoqyhkebasszwtexmp (painelgerencial_gruposacoman)
// Secrets necessários: RESEND_API_KEY, CRON_SECRET (mesmos da backup-mensal).
//
// Rodada uma vez por dia pelo pg_cron (job avisos-diarios-safi, 08h de Brasília). Cada regra decide quem precisa
// de um e-mail hoje. Pra adicionar uma regra nova, criar outra função no formato de regraTempoCasa e chamar no Deno.serve.
//
// 07/12/2026: a regra antiga (lembrete de Pedidos para as compradoras) saiu junto com a tela de Pedidos (reformulação de 11/11).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.112.4'

type SbClient = ReturnType<typeof createClient>
type Func = { id: string; nome: string; empresa: string; cargo: string | null; status: string; email: string | null; data_admissao: string | null }

// ---------- Prêmio de tempo de casa (07/12/2026) ----------
// Tabela do Douglas. O gerente da empresa (cargo "Gerente") recebe um e-mail até 7 dias antes e outro no dia; o admin vai em cópia.
const PREMIOS_TEMPO_CASA: Record<number, string> = {
  1: 'Kit presente', 3: 'Cesta de café', 5: 'Cesta + R$ 250,00', 8: 'Cesta + R$ 500,00', 10: 'Cesta + R$ 1.000,00',
  15: 'Cesta + R$ 1.500,00', 20: 'Cesta + R$ 2.000,00', 25: 'Cesta + R$ 2.500,00', 30: 'Cesta + R$ 3.000,00',
}
const DIAS_ANTES = 7

function gerenteDe(funcionarios: Func[], empresa: string): Func | null {
  return funcionarios.find(f => f.empresa === empresa && f.status === 'ativo' && (f.cargo || '').trim().toLowerCase() === 'gerente') || null
}

// Dia do aniversário de empresa no ano pedido (29/02 vira 28/02 nos anos sem 29/02), como 'aaaa-mm-dd'.
function aniversarioNoAno(admissao: string, ano: number): string {
  const [, m, d] = admissao.split('-').map(Number)
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate()
  return ano + '-' + String(m).padStart(2, '0') + '-' + String(Math.min(d, ultimo)).padStart(2, '0')
}

function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(ate + 'T00:00:00Z') - Date.parse(de + 'T00:00:00Z')) / 86400000)
}

// Avisos de hoje: aniversário de empresa que é marco de prêmio, de hoje (tipo "dia") até daqui a 7 dias (tipo "antes").
function avisosTempoCasa(funcionarios: Func[], hoje: string) {
  const out = []
  const anoHoje = Number(hoje.slice(0, 4))
  for (const f of funcionarios) {
    if (f.status !== 'ativo' || !f.data_admissao) continue
    for (const ano of [anoHoje, anoHoje + 1]) {
      const data = aniversarioNoAno(f.data_admissao, ano)
      const dias = diasEntre(hoje, data)
      const anos = ano - Number(f.data_admissao.slice(0, 4))
      if (dias < 0 || dias > DIAS_ANTES || !PREMIOS_TEMPO_CASA[anos]) continue
      const g = gerenteDe(funcionarios, f.empresa)
      const proprio = !g || g.id === f.id
      out.push({
        funcionario_id: f.id, nome: f.nome, empresa: f.empresa, anos, premio: PREMIOS_TEMPO_CASA[anos],
        data, dias, tipo: dias === 0 ? 'dia' : 'antes',
        gerente: proprio ? null : g!.nome, gerente_email: proprio ? null : (g!.email || null),
      })
    }
  }
  return out
}

function primeiroNome(nomeCompleto: string | null): string {
  return (nomeCompleto || '').trim().split(/\s+/)[0] || ''
}

function emailTempoCasa(a: ReturnType<typeof avisosTempoCasa>[number]): { assunto: string; html: string } {
  const dataBr = a.data.slice(8, 10) + '/' + a.data.slice(5, 7)
  const tempo = a.anos + (a.anos === 1 ? ' ano' : ' anos')
  const quando = a.tipo === 'dia' ? 'hoje' : (a.dias === 1 ? 'amanhã, ' + dataBr : 'em ' + dataBr + ' (daqui a ' + a.dias + ' dias)')
  const assunto = 'Tempo de casa: ' + a.nome + ' completa ' + tempo + ' ' + (a.tipo === 'dia' ? 'hoje' : 'em ' + dataBr)
  const html = '<p>Olá' + (a.gerente ? ', ' + primeiroNome(a.gerente) : '') + '!</p>' +
    '<p><b>' + a.nome + '</b> (' + a.empresa + ') completa <b>' + tempo + ' de empresa</b> ' + quando + '.</p>' +
    '<p>Prêmio: <b>' + a.premio + '</b></p>' +
    (a.tipo === 'antes' ? '<p>Dá tempo de providenciar o prêmio para entregar no dia.</p>' : '<p>Não esqueça de entregar o prêmio e parabenizar.</p>') +
    '<p style="color:#888;font-size:12px">Aviso automático do SAFI</p>'
  return { assunto, html }
}

async function enviarEmail(assunto: string, para: string[], copia: string[], html: string): Promise<void> {
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + Deno.env.get('RESEND_API_KEY'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'SAFI <safi@mail.topfinds.com.br>', to: para, ...(copia.length ? { cc: copia } : {}), subject: assunto, html }),
  })
  if (!resp.ok) throw new Error('Resend: ' + (await resp.text()))
}

function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

async function regraTempoCasa(sb: SbClient, hoje: string, ensaio: boolean) {
  const { data: funcs, error } = await sb.from('funcionarios').select('id, nome, empresa, cargo, status, email, data_admissao')
  if (error) throw error
  const { data: admins, error: e2 } = await sb.from('user_profiles').select('email').eq('is_admin', true).not('email', 'is', null)
  if (e2) throw e2
  const copia = (admins as { email: string }[]).map(a => a.email)

  const feitos = []
  for (const a of avisosTempoCasa(funcs as Func[], hoje)) {
    const { data: ja } = await sb.from('avisos_tempo_casa').select('id')
      .eq('funcionario_id', a.funcionario_id).eq('anos', a.anos).eq('tipo', a.tipo).limit(1)
    if (ja && ja.length) continue
    const para = a.gerente_email ? [a.gerente_email] : copia
    const cc = a.gerente_email ? copia.filter(c => c !== a.gerente_email) : []
    if (!para.length) continue
    if (!ensaio) {
      const { assunto, html } = emailTempoCasa(a)
      await enviarEmail(assunto, para, cc, html)
      const { error: e3 } = await sb.from('avisos_tempo_casa').insert({ funcionario_id: a.funcionario_id, anos: a.anos, tipo: a.tipo })
      if (e3) throw e3
    }
    feitos.push({ nome: a.nome, anos: a.anos, tipo: a.tipo, data: a.data, para: a.gerente ?? 'admin' })
  }
  return { tipo: 'tempo_casa', enviados: feitos }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok')
  try {
    const segredo = req.headers.get('x-cron-secret')
    if (!segredo || segredo !== Deno.env.get('CRON_SECRET'))
      return new Response(JSON.stringify({ error: 'Não autorizado' }), { status: 401, headers: { 'Content-Type': 'application/json' } })

    const corpo = await req.json().catch(() => ({}))
    const ensaio = corpo?.ensaio === true  // calcula e devolve quem receberia, sem mandar nem gravar
    const hoje = typeof corpo?.hoje === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(corpo.hoje) ? corpo.hoje : hojeSaoPaulo()

    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { autoRefreshToken: false, persistSession: false } })

    const resultados = [await regraTempoCasa(sb, hoje, ensaio)]

    return new Response(JSON.stringify({ ok: true, hoje, ensaio, resultados }), { headers: { 'Content-Type': 'application/json' } })
  } catch (e) {
    console.error('avisos-diarios error:', e)
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'Erro interno' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
  }
})
