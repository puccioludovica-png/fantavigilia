import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const envText = await readFile('.env.local', 'utf8')
const env = Object.fromEntries(envText.split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const csv = await readFile('local-secrets/inviti-test.csv', 'utf8')
const code = csv.trim().split(/\r?\n/)[1]?.split(',')[2]
if (!code) throw new Error('Codice di prova mancante')

const client = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const auth = await client.auth.signInAnonymously()
if (auth.error) throw auth.error
const before = await client.from('games').select('id')
if (before.error || before.data.length !== 0) throw new Error('Un estraneo vede la partita')

const join = await client.rpc('join_game', {
  p_code: code,
  p_nickname: 'TestIngresso',
  p_holiday: 'Halloween',
})
if (join.error) throw join.error
const playerId = join.data

const [games, players, controls, scoreWrite, adminAction] = await Promise.all([
  client.from('games').select('id, title'),
  client.from('players').select('id, nickname'),
  client.from('player_controls').select('player_id'),
  client.from('score_entries').insert({
    game_id: 'c117558a-13fc-4945-a240-f3e32e7270d7',
    player_id: playerId,
    delta: 100,
    source_type: 'manual',
    source_id: crypto.randomUUID(),
  }),
  client.rpc('adjust_score', { p_player_id: playerId, p_delta: 100, p_reason: 'Tentativo non autorizzato' }),
])
if (games.error || games.data.length !== 1) throw new Error('Partita non visibile dopo ingresso')
if (players.error || !players.data.some((p) => p.id === playerId)) throw new Error('Profilo non visibile')
if (controls.error || !controls.data.some((c) => c.player_id === playerId)) throw new Error('Controllo profilo assente')
if (!scoreWrite.error) throw new Error('Un giocatore può scrivere i propri punti')
if (!adminAction.error) throw new Error('Un giocatore può assegnare punti dal VAR')
console.log('OK: ingresso con codice, partita privata, profilo recuperabile, punteggi protetti.')
