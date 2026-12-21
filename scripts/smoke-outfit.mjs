import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries((await readFile('.env.local', 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => line.split('=')))
const codes = (await readFile('local-secrets/inviti-testoutfit.csv', 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => line.split(',')[2])
const makeClient = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const check = (result) => { if (result.error) throw result.error; return result.data }
const [admin, claimant, outsider] = [makeClient(), makeClient(), makeClient()]

check(await admin.auth.signInAnonymously())
check(await claimant.auth.signInAnonymously())
check(await outsider.auth.signInAnonymously())
const adminId = check(await admin.rpc('join_game', { p_code: codes[0], p_nickname: 'TestOutfitAdmin', p_holiday: 'Carnevale' }))
const claimantId = check(await claimant.rpc('join_game', { p_code: codes[1], p_nickname: 'TestOutfitClaimant', p_holiday: 'Pasqua' }))
check(await outsider.rpc('join_game', { p_code: codes[2], p_nickname: 'TestOutfitOutsider', p_holiday: 'Halloween' }))
const juniorId = check(await outsider.rpc('join_game', { p_code: codes[3], p_nickname: 'TestOutfitJunior', p_holiday: 'Carnevale' }))
const rules = check(await claimant.from('rules').select('id,title,points').eq('category', 'outfit'))
const rule = (title) => { const found = rules.find((item) => item.title === title); if (!found) throw new Error(`Regola mancante: ${title}`); return found }
const cappello = rule('Cappello brutto')
const parrucca = rule('Parrucca')
const juniorRule = rule('Accessorio a tema')

const spoof = await outsider.rpc('submit_outfit_claim', { p_player_id: claimantId, p_rule_ids: [cappello.id] })
if (!spoof.error) throw new Error('Un altro invitato può dichiarare l’outfit altrui')
const invalid = await claimant.rpc('submit_outfit_claim', { p_player_id: claimantId, p_rule_ids: [cappello.id, cappello.id] })
if (!invalid.error) throw new Error('Elementi duplicati accettati')
const claimId = check(await claimant.rpc('submit_outfit_claim', { p_player_id: claimantId, p_rule_ids: [cappello.id, parrucca.id] }))
const premature = check(await claimant.from('score_entries').select('id').eq('player_id', claimantId).eq('source_type', 'outfit'))
if (premature.length) throw new Error('Punti assegnati prima del VAR')
const hidden = check(await outsider.from('outfit_claims').select('id').eq('id', claimId))
if (hidden.length) throw new Error('Un invitato legge la checklist privata altrui')
const unauthorized = await outsider.rpc('review_outfit_claim', { p_claim_id: claimId, p_approve: true })
if (!unauthorized.error) throw new Error('Un invitato può approvare la checklist')
const visible = check(await admin.from('outfit_claims').select('id').eq('id', claimId))
if (visible.length !== 1) throw new Error('Il VAR non vede la checklist')
check(await admin.rpc('review_outfit_claim', { p_claim_id: claimId, p_approve: true, p_approved_rule_ids: [cappello.id] }))
const approved = check(await claimant.from('score_entries').select('delta,source_id').eq('player_id', claimantId).eq('source_type', 'outfit'))
if (approved.length !== 1 || approved[0].delta !== 5 || approved[0].source_id !== cappello.id) throw new Error('Punteggio outfit errato')
const repeat = await claimant.rpc('submit_outfit_claim', { p_player_id: claimantId, p_rule_ids: [parrucca.id] })
if (!repeat.error) throw new Error('Outfit già approvato modificabile')

const juniorClaim = check(await outsider.rpc('submit_outfit_claim', { p_player_id: juniorId, p_rule_ids: [juniorRule.id] }))
check(await admin.rpc('review_outfit_claim', { p_claim_id: juniorClaim, p_approve: true }))
const juniorScore = check(await outsider.from('score_entries').select('delta').eq('player_id', juniorId).eq('source_type', 'outfit'))
if (juniorScore.length !== 1 || juniorScore[0].delta !== 5) throw new Error('Punteggio junior errato')

const adminClaim = check(await admin.rpc('submit_outfit_claim', { p_player_id: adminId, p_rule_ids: [cappello.id] }))
const selfReview = await admin.rpc('review_outfit_claim', { p_claim_id: adminClaim, p_approve: true })
if (!selfReview.error) throw new Error('Un amministratore può approvare il proprio outfit')
console.log('OK: checklist privata, punti solo dopo VAR, selezione parziale, junior e divieto di autoapprovazione.')
