import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const codes = (await readFile('local-secrets/inviti-testevidence.csv', 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => line.split(',')[2])
const makeClient = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const check = (result) => { if (result.error) throw result.error; return result.data }
const [admin, reporter, target] = [makeClient(), makeClient(), makeClient()]
const gameId = 'c117558a-13fc-4945-a240-f3e32e7270d7'
let path = ''
try {
  check(await admin.auth.signInAnonymously())
  check(await reporter.auth.signInAnonymously())
  check(await target.auth.signInAnonymously())
  const adminId = check(await admin.rpc('join_game', { p_code: codes[0], p_nickname: 'TestEvidenceAdmin', p_holiday: 'Carnevale' }))
  const reporterId = check(await reporter.rpc('join_game', { p_code: codes[1], p_nickname: 'TestEvidenceReporter', p_holiday: 'Pasqua' }))
  const targetId = check(await target.rpc('join_game', { p_code: codes[2], p_nickname: 'TestEvidenceTarget', p_holiday: 'Halloween' }))
  if (!adminId || !reporterId || !targetId) throw new Error('Profili di prova non creati')
  check(await admin.from('games').update({ state: 'active' }).eq('id', gameId))
  const rule = check(await reporter.from('rules').select('id').eq('title', 'Cappello brutto').single())
  path = `${gameId}/${reporterId}/${randomUUID()}.jpg`
  const image = await readFile('src/assets/hero.png')
  check(await reporter.storage.from('report-evidence').upload(path, image, { contentType: 'image/jpeg', upsert: false }))
  const reportId = check(await reporter.rpc('submit_report', {
    p_reporter_player_id: reporterId, p_target_player_id: targetId,
    p_rule_id: rule.id, p_note: 'Foto prova VAR', p_evidence_path: path,
  }))
  const adminReport = check(await admin.from('reports').select('evidence_path,status').eq('id', reportId).single())
  if (adminReport.evidence_path !== path || adminReport.status !== 'pending') throw new Error('Foto non collegata alla segnalazione')
  const targetReports = check(await target.from('reports').select('id').eq('id', reportId))
  if (targetReports.length) throw new Error('La persona segnalata può leggere la segnalazione privata')
  const targetPhoto = await target.storage.from('report-evidence').createSignedUrl(path, 60)
  if (!targetPhoto.error) throw new Error('Un invitato non autorizzato può aprire la foto')
  const adminPhoto = check(await admin.storage.from('report-evidence').createSignedUrl(path, 60))
  if (!adminPhoto.signedUrl) throw new Error('Il VAR non può aprire la foto')
  const spoofed = await target.rpc('submit_report', {
    p_reporter_player_id: reporterId, p_target_player_id: adminId,
    p_rule_id: rule.id, p_note: null, p_evidence_path: path,
  })
  if (!spoofed.error) throw new Error('Un invitato può segnalare usando il profilo altrui')
  check(await admin.rpc('review_report', { p_report_id: reportId, p_approve: true }))
  const points = check(await target.from('score_entries').select('delta').eq('player_id', targetId))
  if (!points.some((entry) => entry.delta === 5)) throw new Error('Il VAR non ha assegnato i punti')
  console.log('OK: foto VAR privata, accesso admin, segnalazione autorizzata, punti convalidati.')
} finally {
  if (path) await reporter.storage.from('report-evidence').remove([path])
  await admin.from('games').update({ state: 'setup' }).eq('id', gameId)
}
