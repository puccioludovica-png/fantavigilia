import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const codes = (await readFile('local-secrets/inviti-testsecret.csv', 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => line.split(',')[2])
const makeClient = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const check = (result) => { if (result.error) throw result.error; return result.data }
const admin = makeClient()
const player = makeClient()
const gameId = 'c117558a-13fc-4945-a240-f3e32e7270d7'
let joined = false

try {
  check(await admin.auth.signInAnonymously())
  check(await player.auth.signInAnonymously())
  const adminId = check(await admin.rpc('join_game', { p_code: codes[0], p_nickname: 'TestSecretAdmin', p_holiday: 'Carnevale' }))
  joined = true
  const playerId = check(await player.rpc('join_game', { p_code: codes[1], p_nickname: 'TestSecretPlayer', p_holiday: 'Pasqua' }))
  check(await admin.rpc('assign_missions', { p_player_id: adminId, p_count: 3 }))
  check(await admin.rpc('assign_missions', { p_player_id: playerId, p_count: 3 }))
  const ownMissions = check(await player.from('mission_assignments').select('player_id').eq('game_id', gameId))
  if (ownMissions.length !== 3 || ownMissions.some((item) => item.player_id !== playerId)) throw new Error('Missioni altrui visibili prima della premiazione')
  const hiddenRules = check(await player.from('secret_rules').select('id').eq('game_id', gameId))
  if (hiddenRules.length) throw new Error('Bonus segreti visibili prima della rivelazione')
  const rule = check(await admin.from('secret_rules').select('id,points').eq('title', 'Il sopravvissuto').single())
  check(await admin.rpc('award_secret', { p_rule_id: rule.id, p_player_id: playerId }))
  const hiddenPoints = check(await player.from('score_entries').select('id').eq('game_id', gameId))
  if (hiddenPoints.length) throw new Error('Punti segreti visibili prima della rivelazione')
  const denied = await player.rpc('reveal_secrets', { p_game_id: gameId })
  if (!denied.error) throw new Error('Un giocatore può rivelare i segreti')
  check(await admin.rpc('reveal_secrets', { p_game_id: gameId }))
  const visiblePoints = check(await player.from('score_entries').select('delta').eq('game_id', gameId))
  if (!visiblePoints.some((entry) => entry.delta === rule.points)) throw new Error('Punti segreti non rivelati')
  const visibleRules = check(await player.from('secret_rules').select('id').eq('game_id', gameId))
  if (!visibleRules.length) throw new Error('Regole segrete non svelate')
  check(await admin.from('games').update({ state: 'active' }).eq('id', gameId))
  check(await admin.rpc('open_voting', { p_game_id: gameId }))
  check(await admin.rpc('close_voting', { p_game_id: gameId }))
  check(await admin.rpc('reveal_votes', { p_game_id: gameId }))
  check(await admin.from('games').update({ state: 'finished' }).eq('id', gameId))
  check(await admin.rpc('start_presentation', { p_game_id: gameId }))
  const publicMissions = check(await player.from('mission_assignments').select('player_id').eq('game_id', gameId))
  if (publicMissions.length !== 6) throw new Error('Missioni non rivelate in premiazione')
  console.log('OK: bonus e punti segreti nascosti, rivelazione, missioni finali e premiazione autorizzata.')
} finally {
  if (joined) await admin.from('games').update({ state: 'setup' }).eq('id', gameId)
}
