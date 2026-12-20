import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const kind = process.argv[2] ?? 'testflash'
if (!/^testflash2?$/.test(kind)) throw new Error('Nome prova non valido')
const codes = (await readFile(`local-secrets/inviti-${kind}.csv`, 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => line.split(',')[2])
const makeClient = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const check = (result) => { if (result.error) throw result.error; return result.data }
const [admin, one, two] = [makeClient(), makeClient(), makeClient()]
const gameId = 'c117558a-13fc-4945-a240-f3e32e7270d7'
let templateId = null
let joined = false

try {
  for (const client of [admin, one, two]) check(await client.auth.signInAnonymously())
  const adminId = check(await admin.rpc('join_game', { p_code: codes[0], p_nickname: `${kind}Admin`, p_holiday: 'Carnevale' }))
  joined = true
  const oneId = check(await one.rpc('join_game', { p_code: codes[1], p_nickname: `${kind}One`, p_holiday: 'Pasqua' }))
  const twoId = check(await two.rpc('join_game', { p_code: codes[2], p_nickname: `${kind}Two`, p_holiday: 'Halloween' }))
  check(await admin.from('games').update({ state: 'active' }).eq('id', gameId))
  const template = check(await admin.from('flash_challenges').select('id,points').eq('title', 'Buona Pasqua!').single())
  templateId = template.id
  check(await admin.rpc('launch_flash', { p_challenge_id: template.id }))
  const individualClaim = check(await one.rpc('claim_flash', { p_challenge_id: template.id, p_captain_player_id: oneId, p_member_ids: [oneId], p_note: 'Prova individuale' }))
  check(await admin.rpc('review_flash', { p_claim_id: individualClaim, p_approve: true }))
  const individualPoints = check(await one.from('score_entries').select('delta').eq('source_id', individualClaim))
  if (!individualPoints.some((entry) => entry.delta === template.points)) throw new Error('Punti individuali non assegnati')
  const duplicate = await one.rpc('claim_flash', { p_challenge_id: template.id, p_captain_player_id: oneId, p_member_ids: [oneId] })
  if (!duplicate.error) throw new Error('La stessa persona può partecipare due volte')

  const group = check(await admin.from('flash_challenges').insert({ game_id: gameId, title: `Test gruppo Lampo ${kind}`, description: 'Una sfida di prova a coppie.', duration_seconds: 300, points: 20, max_winners: 1, group_mode: true }).select('id').single())
  check(await admin.rpc('launch_flash', { p_challenge_id: group.id }))
  const groupClaim = check(await admin.rpc('claim_flash', { p_challenge_id: group.id, p_captain_player_id: adminId, p_member_ids: [adminId, twoId], p_note: 'Prova di gruppo' }))
  check(await admin.rpc('review_flash', { p_claim_id: groupClaim, p_approve: true }))
  const groupPoints = check(await admin.from('score_entries').select('player_id,delta').eq('source_id', groupClaim))
  if (groupPoints.length !== 2 || !groupPoints.every((entry) => entry.delta === 20)) throw new Error('Punti del gruppo errati')
  check(await admin.rpc('close_flash', { p_challenge_id: group.id }))
  const late = await one.rpc('claim_flash', { p_challenge_id: group.id, p_captain_player_id: oneId, p_member_ids: [oneId, twoId] })
  if (!late.error) throw new Error('La sfida chiusa accetta nuove richieste')
  console.log('OK: Bonus Lampo individuale e di gruppo, massimo una partecipazione, chiusura e punti VAR.')
} finally {
  if (joined) {
    if (templateId) await admin.from('flash_challenges').update({ status: 'draft', starts_at: null, ends_at: null }).eq('id', templateId)
    await admin.from('games').update({ state: 'setup' }).eq('id', gameId)
  }
}
