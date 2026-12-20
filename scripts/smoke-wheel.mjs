import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const codes = (await readFile('local-secrets/inviti-testwheel.csv', 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => line.split(',')[2])
const makeClient = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const check = (result) => { if (result.error) throw result.error; return result.data }
const admin = makeClient()
const player = makeClient()
const gameId = 'c117558a-13fc-4945-a240-f3e32e7270d7'
let outcomes = []
let joined = false

try {
  check(await admin.auth.signInAnonymously())
  check(await player.auth.signInAnonymously())
  check(await admin.rpc('join_game', { p_code: codes[0], p_nickname: 'TestWheelAdmin', p_holiday: 'Carnevale' }))
  joined = true
  const playerId = check(await player.rpc('join_game', { p_code: codes[1], p_nickname: 'TestWheelPlayer', p_holiday: 'Pasqua' }))
  outcomes = check(await admin.from('wheel_outcomes').select('id,action,points,active').eq('game_id', gameId))
  check(await admin.from('games').update({ state: 'active', wheel_enabled: true }).eq('id', gameId))
  const cases = [
    { action: 'points', points: 20 },
    { action: 'challenge' },
    { action: 'jolly' },
  ]
  for (const testCase of cases) {
    const outcome = outcomes.find((item) => item.action === testCase.action && (testCase.points === undefined || item.points === testCase.points))
    if (!outcome) throw new Error(`Esito assente: ${testCase.action}`)
    check(await admin.from('wheel_outcomes').update({ active: false }).eq('game_id', gameId))
    check(await admin.from('wheel_outcomes').update({ active: true }).eq('id', outcome.id))
    check(await admin.rpc('grant_wheel_spins', { p_player_id: playerId, p_count: 1 }))
    const spinId = check(await player.rpc('spin_wheel', { p_player_id: playerId }))
    const spin = check(await player.from('wheel_spins').select('status,action,points').eq('id', spinId).single())
    if (spin.action !== testCase.action) throw new Error('Risultato non estratto dal server')
    if (spin.action === 'challenge') {
      if (spin.status !== 'pending') throw new Error('Sfida non in attesa')
      check(await admin.rpc('review_wheel_challenge', { p_spin_id: spinId, p_approve: true }))
    }
    if (spin.action === 'points' || spin.action === 'challenge') {
      const entries = check(await player.from('score_entries').select('delta').eq('source_id', spinId))
      if (!entries.some((entry) => entry.delta === spin.points)) throw new Error('Punti della Ruota mancanti')
    }
  }
  const jokers = check(await player.from('jokers').select('id').eq('player_id', playerId))
  if (jokers.length !== 2) throw new Error('Il Jolly extra non è stato assegnato')
  console.log('OK: probabilità server, giri, punti, sfide VAR e Jolly della Ruota.')
} finally {
  if (joined) {
    for (const outcome of outcomes) await admin.from('wheel_outcomes').update({ active: outcome.active }).eq('id', outcome.id)
    await admin.from('games').update({ state: 'setup', wheel_enabled: false }).eq('id', gameId)
  }
}
