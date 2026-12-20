import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const codes = (await readFile('local-secrets/inviti-testvotes.csv', 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => line.split(',')[2])
const makeClient = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const check = (result) => { if (result.error) throw result.error; return result.data }
const [admin, voter, candidate] = [makeClient(), makeClient(), makeClient()]
const gameId = 'c117558a-13fc-4945-a240-f3e32e7270d7'
let categoryId = null
let joined = false

try {
  for (const client of [admin, voter, candidate]) check(await client.auth.signInAnonymously())
  const adminId = check(await admin.rpc('join_game', { p_code: codes[0], p_nickname: 'TestVoteAdmin', p_holiday: 'Carnevale' }))
  joined = true
  const voterId = check(await voter.rpc('join_game', { p_code: codes[1], p_nickname: 'TestVoteVoter', p_holiday: 'Pasqua' }))
  const candidateId = check(await candidate.rpc('join_game', { p_code: codes[2], p_nickname: 'TestVoteCandidate', p_holiday: 'Halloween' }))
  const category = check(await admin.from('vote_categories').select('id').eq('title', 'Miglior costume').single())
  categoryId = category.id
  check(await admin.from('vote_categories').update({ points_for_winner: 10 }).eq('id', categoryId))
  check(await admin.from('games').update({ state: 'active' }).eq('id', gameId))
  check(await admin.rpc('open_voting', { p_game_id: gameId }))
  const hidden = await voter.rpc('vote_results', { p_game_id: gameId })
  if (!hidden.error) throw new Error('Risultati visibili durante il voto')
  const ownVote = await voter.rpc('cast_vote', { p_category_id: categoryId, p_voter_player_id: voterId, p_target_player_id: voterId })
  if (!ownVote.error) throw new Error('Il voto per sé è consentito')
  check(await voter.rpc('cast_vote', { p_category_id: categoryId, p_voter_player_id: voterId, p_target_player_id: candidateId }))
  const status = check(await voter.rpc('my_vote_status', { p_game_id: gameId }))
  if (!status.some((item) => item.category_id === categoryId && item.voted)) throw new Error('Ricevuta voto assente')
  const duplicate = await voter.rpc('cast_vote', { p_category_id: categoryId, p_voter_player_id: voterId, p_target_player_id: adminId })
  if (!duplicate.error) throw new Error('Il voto duplicato è consentito')
  check(await admin.rpc('cast_vote', { p_category_id: categoryId, p_voter_player_id: adminId, p_target_player_id: candidateId }))
  check(await admin.rpc('close_voting', { p_game_id: gameId }))
  const stillHidden = await voter.rpc('vote_results', { p_game_id: gameId })
  if (!stillHidden.error) throw new Error('Risultati visibili prima della rivelazione')
  check(await admin.rpc('reveal_votes', { p_game_id: gameId }))
  const results = check(await voter.rpc('vote_results', { p_game_id: gameId }))
  if (!results.some((item) => item.category_id === categoryId && item.target_player_id === candidateId && item.votes_count === 2)) throw new Error('Conteggio voti errato')
  const award = check(await candidate.from('score_entries').select('delta').eq('source_id', categoryId))
  if (!award.some((entry) => entry.delta === 10)) throw new Error('Premio votazione non assegnato')
  console.log('OK: voto anonimo, anti-autovoto, voto unico, risultati segreti e premio finale.')
} finally {
  if (joined) {
    if (categoryId) await admin.from('vote_categories').update({ points_for_winner: 0 }).eq('id', categoryId)
    await admin.from('games').update({ state: 'setup' }).eq('id', gameId)
  }
}
