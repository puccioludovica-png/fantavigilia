import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const client = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const auth = await client.auth.signInAnonymously()
if (auth.error) throw auth.error
const gameId = 'c117558a-13fc-4945-a240-f3e32e7270d7'
const [post, directFeed, directScore, hide, privateGame] = await Promise.all([
  client.rpc('post_feed_message', { p_player_id: crypto.randomUUID(), p_message: 'Messaggio non autorizzato' }),
  client.from('feed_events').insert({ game_id: gameId, kind: 'player', message: 'Messaggio diretto' }),
  client.from('score_entries').insert({ game_id: gameId, player_id: crypto.randomUUID(), delta: 100, source_type: 'manual', source_id: crypto.randomUUID() }),
  client.rpc('hide_feed_message', { p_event_id: crypto.randomUUID() }),
  client.from('games').select('whatsapp_group_url').eq('id', gameId),
])
if (!post.error || !directFeed.error || !directScore.error || !hide.error || privateGame.error || privateGame.data.length) throw new Error('Un accesso non autorizzato ha letto o modificato il gioco')
console.log('OK: un estraneo non vede il link del gruppo e non può pubblicare, nascondere eventi o assegnare punti.')
