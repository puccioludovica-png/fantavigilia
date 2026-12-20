import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const envText = await readFile('.env.local', 'utf8')
const env = Object.fromEntries(envText.split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const codes = (await readFile('local-secrets/inviti-testactions.csv', 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => line.split(',')[2])
const client = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const admin = client()
const reporter = client()
const check = (result) => { if (result.error) throw result.error; return result.data }
const gameId = 'c117558a-13fc-4945-a240-f3e32e7270d7'
let adminJoined = false

try {
  check(await admin.auth.signInAnonymously())
  check(await reporter.auth.signInAnonymously())
  const adminId = check(await admin.rpc('join_game', { p_code: codes[0], p_nickname: 'TestVarAdmin', p_holiday: 'Halloween' }))
  adminJoined = true
  const reporterId = check(await reporter.rpc('join_game', { p_code: codes[1], p_nickname: 'TestVarReporter', p_holiday: 'Pasqua' }))
  const membership = check(await admin.from('admin_memberships').select('role').eq('game_id', gameId).single())
  if (membership.role !== 'admin') throw new Error('Il codice VAR non ha assegnato il ruolo')
  check(await admin.from('games').update({ state: 'active' }).eq('id', gameId))
  const rule = check(await admin.from('rules').select('id,points').eq('title', 'Pronuncia la parola Natale').single())
  const reportId = check(await reporter.rpc('submit_report', {
    p_reporter_player_id: reporterId, p_target_player_id: adminId, p_rule_id: rule.id, p_note: 'Test VAR',
  }))
  check(await admin.rpc('review_report', { p_report_id: reportId, p_approve: true }))
  const entries = check(await admin.from('score_entries').select('id,player_id,delta,source_type').eq('source_id', reportId))
  const malus = entries.find((entry) => entry.player_id === adminId && entry.delta === -5)
  if (!malus || !entries.some((entry) => entry.player_id === reporterId && entry.delta === 3)) throw new Error('Punti VAR errati')
  check(await admin.rpc('use_jolly', { p_score_entry_id: malus.id }))
  const jokers = check(await admin.from('jokers').select('status').eq('player_id', adminId))
  if (!jokers.some((jolly) => jolly.status === 'used')) throw new Error('Jolly non consumato')
  check(await admin.rpc('assign_missions', { p_player_id: reporterId, p_count: 3 }))
  const assignments = check(await reporter.from('mission_assignments').select('id,points,title').eq('player_id', reporterId))
  if (assignments.length !== 3) throw new Error('Non sono state assegnate tre missioni')
  check(await reporter.rpc('claim_mission', { p_assignment_id: assignments[0].id }))
  check(await admin.rpc('review_mission', { p_assignment_id: assignments[0].id, p_approve: true }))
  const missionPoints = check(await reporter.from('score_entries').select('delta').eq('source_id', assignments[0].id))
  if (!missionPoints.some((entry) => entry.delta === assignments[0].points)) throw new Error('Punti missione mancanti')
  const denied = await reporter.rpc('adjust_score', { p_player_id: reporterId, p_delta: 100, p_reason: 'Tentativo illecito' })
  if (!denied.error) throw new Error('Il giocatore può assegnarsi punti')
  console.log('OK: codice VAR, segnalazione +3, malus, Jolly, missioni e accesso negato al giocatore.')
} finally {
  if (adminJoined) await admin.from('games').update({ state: 'setup', leaderboard_hidden: false }).eq('id', gameId)
}
