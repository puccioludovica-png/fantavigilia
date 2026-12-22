import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bell, ChevronRight, Crown, Flag, House, LockKeyhole, Radio, Sparkles, Ticket, Trophy, UserRound } from 'lucide-react'
import { isConfigured, supabase, uploadProfilePhoto, uploadReportEvidence } from './lib/supabase'
import './game.css'
import './live.css'

type Screen = 'gioca' | 'classifica' | 'feed' | 'notifiche' | 'var' | 'verifiche' | 'profilo' | 'outfit' | 'admin' | 'ruota' | 'lampo' | 'vota' | 'finale'
type Division = 'adulti' | 'junior'
type Player = { id: string; game_id: string; nickname: string; holiday: string; division: Division; photo_path: string | null }
type Rule = { id: string; game_id: string; category: string; title: string; points: number; once_per_player: boolean; min_interval_seconds: number; applies_to: Division | 'tutti'; active: boolean; jolly_cancellable: boolean }
type Report = { id: string; reporter_player_id: string; target_player_id: string; rule_id: string; note: string | null; review_note: string | null; rejection_kind: string | null; evidence_path: string | null; status: string; created_at: string }
type ReportAppeal = { id: string; report_id: string; player_id: string; note: string; status: 'pending' | 'accepted' | 'upheld'; review_note: string | null; created_at: string }
type Score = { id: string; player_id: string; delta: number; source_type: string; source_id: string; reversal_of: string | null; visibility: 'public' | 'hidden'; jolly_cancellable: boolean; created_at: string }
type Joker = { id: string; player_id: string; status: string }
type Feed = { id: string; kind: string; message: string; author_player_id: string | null; visibility: 'public' | 'hidden'; created_at: string }
type AppNotification = { id: string; kind: string; message: string; screen: Screen; read_at: string | null; created_at: string }
type Mission = { id: string; player_id: string; title: string; points: number; status: string; claim_note: string | null }
type MissionTemplate = { id: string; title: string; points: number; division: Division | 'tutti'; active: boolean }
type Game = { id: string; title: string; state: 'setup' | 'active' | 'finished'; practice_mode: boolean; official_started_at: string | null; jolly_expires_at: string | null; leaderboard_hidden: boolean; wheel_enabled: boolean; voting_state: 'not_started' | 'open' | 'closed' | 'revealed'; secrets_revealed: boolean; presentation_active: boolean; whatsapp_group_url: string | null }
type WheelOutcome = { id: string; title: string; action: string; points: number; weight: number; active: boolean }
type WheelCredit = { player_id: string; remaining: number }
type WheelSpin = { id: string; player_id: string; outcome_id: string; title: string; action: string; points: number; status: string; claim_note: string | null; created_at: string }
type FlashChallenge = { id: string; title: string; description: string; duration_seconds: number; points: number; max_winners: number; group_mode: boolean; status: string; starts_at: string | null; ends_at: string | null }
type FlashClaim = { id: string; challenge_id: string; captain_player_id: string; note: string | null; status: string; created_at: string }
type FlashMember = { claim_id: string; challenge_id: string; player_id: string }
type VoteCategory = { id: string; title: string; division: Division | 'tutti'; points_for_winner: number; active: boolean }
type VoteStatus = { category_id: string; voted: boolean }
type VoteResult = { category_id: string; target_player_id: string; votes_count: number }
type SecretRule = { id: string; title: string; description: string; points: number; active: boolean }
type SecretAward = { id: string; rule_id: string; player_id: string; created_at: string }
type OutfitClaim = { id: string; player_id: string; declared_rule_ids: string[]; approved_rule_ids: string[]; status: 'pending' | 'approved' | 'rejected' }
type FormMode = 'main' | 'junior'

const messageFrom = (error: unknown) => {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') return error.message
  if (typeof error === 'string') return error
  return 'Si è verificato un errore. Riprova tra poco.'
}
const pointsText = (points: number) => `${points > 0 ? '+' : ''}${points}`
const notificationEmoji = (kind: string) => ({ announcement: '📣', flash: '⚡', vote: '🗳️', wheel: '🎰', final: '👑', outfit: '👗', mission: '🔒', var: '🐍', game: '🎉' })[kind as 'announcement'] ?? '🔔'
const reportCategories = [
  { id: 'outfit', label: '👗 Outfit' },
  { id: 'parole', label: '💬 Parole e frasi' },
  { id: 'comportamenti', label: '🎭 Comportamenti' },
  { id: 'speciale', label: '✨ Speciali' },
  { id: 'junior', label: '🧒 Junior' },
] as const
const inviteFromLink = () => new URLSearchParams(window.location.hash.slice(1))
const codeFromLink = inviteFromLink().get('code')?.toUpperCase() ?? ''
const initialClock = Date.now()
type SoundCue = 'bonus' | 'malus' | 'notice' | 'wheel-start' | 'wheel-end' | 'winner'

function scheduleSound(context: AudioContext, cue: SoundCue) {
  if (context.state !== 'running') return
  const notes: Record<SoundCue, Array<[number, number, number]>> = {
    bonus: [[523, 0, .17], [659, .11, .17]],
    malus: [[392, 0, .17], [294, .11, .17]],
    notice: [[659, 0, .17]],
    'wheel-start': [[440, 0, .17]],
    'wheel-end': [[740, 0, .17], [880, .11, .17]],
    winner: [[392, 0, .2], [523, .22, .2], [659, .44, .2], [784, .68, .38], [659, 1.15, .16], [784, 1.34, .16], [1047, 1.54, .58]],
  }
  notes[cue].forEach(([frequency, offset, duration]) => {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const start = context.currentTime + offset
    oscillator.type = cue === 'malus' ? 'sine' : 'triangle'
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.exponentialRampToValueAtTime(0.035, start + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration)
    oscillator.connect(gain); gain.connect(context.destination)
    oscillator.start(start); oscillator.stop(start + duration + .01)
  })
}

function Avatar({ player, photo }: { player: Player; photo?: string }) {
  return photo
    ? <img className="avatar avatar-photo" src={photo} alt={`Foto di ${player.nickname}`} />
    : <span className="avatar avatar--orange" aria-label={player.nickname}>{player.nickname.charAt(0).toUpperCase()}</span>
}

function FinalPodium({ contenders, photos, totals, hideWinner = false }: { contenders: Player[]; photos: Record<string, string>; totals: Map<string, number>; hideWinner?: boolean }) {
  if (!contenders.length) return <p>Nessun partecipante in questa classifica.</p>
  return <div className={`final-podium final-podium--${Math.min(contenders.length, 3)}`} role="list" aria-label="Podio finale">
    {[1, 0, 2].filter((index) => contenders[index]).map((index) => {
      const player = contenders[index]
      const concealed = hideWinner && index === 0
      return <div className={`final-podium-place final-podium-place--${index + 1}`} role="listitem" key={player.id}>
        <span className="final-podium-medal" aria-hidden="true">{['🥇', '🥈', '🥉'][index]}</span>
        {concealed ? <span className="final-podium-mystery" aria-hidden="true">?</span> : <Avatar player={player} photo={photos[player.id]} />}
        <strong>{concealed ? 'Da svelare' : player.nickname}</strong>
        <small>{concealed ? 'Il verdetto è nella carta' : player.holiday}</small>
        <b>{concealed ? '???' : `${totals.get(player.id) ?? 0} pt`}</b>
        <span className="final-podium-plinth" aria-label={`${index + 1}° posto`}>{index + 1}°</span>
      </div>
    })}
  </div>
}

function AppMark() {
  return <div className="wordmark"><span className="wordmark-symbol" aria-hidden="true">✦</span>Fanta<span>Vigilia</span></div>
}

export default function LiveApp() {
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const [screen, setScreen] = useState<Screen>('gioca')
  const [division, setDivision] = useState<Division>('adulti')
  const [game, setGame] = useState<Game | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [ownedIds, setOwnedIds] = useState<string[]>([])
  const [activeId, setActiveId] = useState('')
  const [rules, setRules] = useState<Rule[]>([])
  const [reports, setReports] = useState<Report[]>([])
  const [reportAppeals, setReportAppeals] = useState<ReportAppeal[]>([])
  const [varReviewNotes, setVarReviewNotes] = useState<Record<string, string>>({})
  const [falseReportFlags, setFalseReportFlags] = useState<Record<string, boolean>>({})
  const [appealNotes, setAppealNotes] = useState<Record<string, string>>({})
  const [outfitClaims, setOutfitClaims] = useState<OutfitClaim[]>([])
  const [outfitSelection, setOutfitSelection] = useState<string[]>([])
  const [outfitReviewSelections, setOutfitReviewSelections] = useState<Record<string, string[]>>({})
  const [evidenceUrls, setEvidenceUrls] = useState<Record<string, string>>({})
  const [scores, setScores] = useState<Score[]>([])
  const [jokers, setJokers] = useState<Joker[]>([])
  const [feed, setFeed] = useState<Feed[]>([])
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [notificationToast, setNotificationToast] = useState<AppNotification | null>(null)
  const [scoreFlash, setScoreFlash] = useState<{ id: string; playerId: string; delta: number } | null>(null)
  const [soundEnabled, setSoundEnabled] = useState(() => { try { return window.localStorage.getItem('fv-sound') === 'on' } catch { return false } })
  const [missions, setMissions] = useState<Mission[]>([])
  const [missionTemplates, setMissionTemplates] = useState<MissionTemplate[]>([])
  const [wheelOutcomes, setWheelOutcomes] = useState<WheelOutcome[]>([])
  const [wheelCredits, setWheelCredits] = useState<WheelCredit[]>([])
  const [wheelSpins, setWheelSpins] = useState<WheelSpin[]>([])
  const [wheelTarget, setWheelTarget] = useState('')
  const [wheelGrantCount, setWheelGrantCount] = useState('1')
  const [wheelRotation, setWheelRotation] = useState(0)
  const [wheelSpinning, setWheelSpinning] = useState(false)
  const [spinningSpinId, setSpinningSpinId] = useState<string | null>(null)
  const [wheelResult, setWheelResult] = useState<WheelSpin | null>(null)
  const [flashChallenges, setFlashChallenges] = useState<FlashChallenge[]>([])
  const [flashClaims, setFlashClaims] = useState<FlashClaim[]>([])
  const [flashMembers, setFlashMembers] = useState<FlashMember[]>([])
  const [clockNow, setClockNow] = useState(initialClock)
  const [selectedFlashId, setSelectedFlashId] = useState('')
  const [flashNote, setFlashNote] = useState('')
  const [flashGroupIds, setFlashGroupIds] = useState<string[]>([])
  const [voteCategories, setVoteCategories] = useState<VoteCategory[]>([])
  const [myVotes, setMyVotes] = useState<VoteStatus[]>([])
  const [voteResults, setVoteResults] = useState<VoteResult[]>([])
  const [voteSelections, setVoteSelections] = useState<Record<string, string>>({})
  const [secretRules, setSecretRules] = useState<SecretRule[]>([])
  const [secretAwards, setSecretAwards] = useState<SecretAward[]>([])
  const [selectedSecretRule, setSelectedSecretRule] = useState('')
  const [selectedSecretPlayer, setSelectedSecretPlayer] = useState('')
  const [finalStage, setFinalStage] = useState(0)
  const [championRevealed, setChampionRevealed] = useState(false)
  const [winnerNameVisible, setWinnerNameVisible] = useState(false)
  const [tvMode, setTvMode] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [adminRole, setAdminRole] = useState<'owner' | 'admin' | null>(null)
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const [formMode, setFormMode] = useState<FormMode>(inviteFromLink().get('division') === 'junior' ? 'junior' : 'main')
  const [entryMode, setEntryMode] = useState<'login' | 'register'>('login')
  const [code, setCode] = useState(codeFromLink)
  const [feedDraft, setFeedDraft] = useState('')
  const [nickname, setNickname] = useState('')
  const [holiday, setHoliday] = useState('')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [targetId, setTargetId] = useState('')
  const [ruleId, setRuleId] = useState('')
  const [reportNote, setReportNote] = useState('')
  const [reportPhotoFile, setReportPhotoFile] = useState<File | null>(null)
  const [newRuleTitle, setNewRuleTitle] = useState('')
  const [newRulePoints, setNewRulePoints] = useState('5')
  const [manualTarget, setManualTarget] = useState('')
  const [manualPoints, setManualPoints] = useState('')
  const [manualReason, setManualReason] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [jollyTarget, setJollyTarget] = useState('')
  const photosCache = useRef<Record<string, { url: string; expiresAt: number }>>({})
  const evidenceCache = useRef<Record<string, { url: string; expiresAt: number }>>({})
  const newestNotificationRef = useRef<string | null>(null)
  const activeIdRef = useRef(activeId)
  const scoreFocusRef = useRef<{ playerId: string; createdAt: string } | null>(null)
  const soundEnabledRef = useRef(soundEnabled)
  const audioContextRef = useRef<AudioContext | null>(null)
  const lastNoticeSoundRef = useRef(0)
  const winnerAnnouncementTimerRef = useRef<number | null>(null)

  const playCue = useCallback((cue: SoundCue) => {
    if (!soundEnabledRef.current || document.visibilityState !== 'visible') return
    if (cue === 'notice') {
      if (Date.now() - lastNoticeSoundRef.current < 1200) return
      lastNoticeSoundRef.current = Date.now()
    }
    try {
      const context = audioContextRef.current ?? new AudioContext()
      audioContextRef.current = context
      if (context.state === 'suspended') void context.resume().then(() => { if (soundEnabledRef.current) scheduleSound(context, cue) }).catch(() => undefined)
      else scheduleSound(context, cue)
    } catch { /* Il suono è facoltativo e alcuni browser lo bloccano. */ }
  }, [])

  function changeSound(enabled: boolean) {
    soundEnabledRef.current = enabled
    setSoundEnabled(enabled)
    try { window.localStorage.setItem('fv-sound', enabled ? 'on' : 'off') } catch { /* La preferenza resta valida fino alla chiusura. */ }
    if (enabled) playCue('bonus')
    else if (audioContextRef.current?.state === 'running') void audioContextRef.current.suspend()
  }

  function resetChampionReveal() {
    if (winnerAnnouncementTimerRef.current !== null) window.clearTimeout(winnerAnnouncementTimerRef.current)
    winnerAnnouncementTimerRef.current = null
    setChampionRevealed(false)
    setWinnerNameVisible(false)
  }

  function revealChampion() {
    if (winnerAnnouncementTimerRef.current !== null) window.clearTimeout(winnerAnnouncementTimerRef.current)
    setWinnerNameVisible(false)
    setChampionRevealed(true)
    playCue('winner')
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setWinnerNameVisible(true)
    else winnerAnnouncementTimerRef.current = window.setTimeout(() => { setWinnerNameVisible(true); winnerAnnouncementTimerRef.current = null }, 1100)
  }

  const refresh = useCallback(async () => {
    if (!isConfigured) { setLoading(false); return }
    const session = await supabase.auth.getSession()
    if (session.error) throw session.error
    if (!session.data.session) {
      scoreFocusRef.current = null; setScoreFlash(null)
      setGame(null); setPlayers([]); setOwnedIds([]); setNotifications([]); newestNotificationRef.current = null; setLoading(false); return
    }
    const controls = await supabase.from('player_controls').select('player_id')
    if (controls.error) throw controls.error
    const ids = (controls.data ?? []).map((item) => item.player_id as string)
    setOwnedIds(ids)
    if (!ids.length) { scoreFocusRef.current = null; setGame(null); setLoading(false); return }

    const playerResult = await supabase.from('players').select('id,game_id,nickname,holiday,division,photo_path')
    if (playerResult.error) throw playerResult.error
    const allPlayers = playerResult.data as Player[]
    const currentGameId = allPlayers.find((p) => ids.includes(p.id))?.game_id
    if (!currentGameId) { setLoading(false); return }
    const [gameResult, rulesResult, reportsResult, reportAppealsResult, scoresResult, jokersResult, feedResult, missionsResult, missionTemplatesResult, adminResult, wheelOutcomesResult, wheelCreditsResult, wheelSpinsResult, flashChallengesResult, flashClaimsResult, flashMembersResult, voteCategoriesResult, myVotesResult, secretRulesResult, secretAwardsResult, outfitClaimsResult, notificationsResult] = await Promise.all([
      supabase.from('games').select('id,title,state,practice_mode,official_started_at,jolly_expires_at,leaderboard_hidden,wheel_enabled,voting_state,secrets_revealed,presentation_active,whatsapp_group_url').eq('id', currentGameId).single(),
      supabase.from('rules').select('id,game_id,category,title,points,once_per_player,min_interval_seconds,applies_to,active,jolly_cancellable').eq('game_id', currentGameId).order('category').order('title'),
      supabase.from('reports').select('id,reporter_player_id,target_player_id,rule_id,note,review_note,rejection_kind,evidence_path,status,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }),
      supabase.from('report_appeals').select('id,report_id,player_id,note,status,review_note,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }),
      supabase.from('score_entries').select('id,player_id,delta,source_type,source_id,reversal_of,visibility,jolly_cancellable,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }),
      supabase.from('jokers').select('id,player_id,status').eq('game_id', currentGameId),
      supabase.from('feed_events').select('id,kind,message,author_player_id,visibility,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }).limit(80),
      supabase.from('mission_assignments').select('id,player_id,title,points,status,claim_note').eq('game_id', currentGameId),
      supabase.from('mission_templates').select('id,title,points,division,active').eq('game_id', currentGameId).order('created_at'),
      supabase.from('admin_memberships').select('role').eq('game_id', currentGameId).maybeSingle(),
      supabase.from('wheel_outcomes').select('id,title,action,points,weight,active').eq('game_id', currentGameId).order('created_at'),
      supabase.from('wheel_credits').select('player_id,remaining').eq('game_id', currentGameId),
      supabase.from('wheel_spins').select('id,player_id,outcome_id,title,action,points,status,claim_note,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }).limit(500),
      supabase.from('flash_challenges').select('id,title,description,duration_seconds,points,max_winners,group_mode,status,starts_at,ends_at').eq('game_id', currentGameId).order('created_at', { ascending: false }),
      supabase.from('flash_claims').select('id,challenge_id,captain_player_id,note,status,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }),
      supabase.from('flash_claim_members').select('claim_id,challenge_id,player_id').eq('game_id', currentGameId),
      supabase.from('vote_categories').select('id,title,division,points_for_winner,active').eq('game_id', currentGameId).order('created_at'),
      supabase.rpc('my_vote_status', { p_game_id: currentGameId }),
      supabase.from('secret_rules').select('id,title,description,points,active').eq('game_id', currentGameId).order('created_at'),
      supabase.from('secret_awards').select('id,rule_id,player_id,created_at').eq('game_id', currentGameId).order('created_at'),
      supabase.from('outfit_claims').select('id,player_id,declared_rule_ids,approved_rule_ids,status').eq('game_id', currentGameId),
      supabase.from('notifications').select('id,kind,message,screen,read_at,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }).limit(100),
    ])
    for (const result of [gameResult, rulesResult, reportsResult, reportAppealsResult, scoresResult, jokersResult, feedResult, missionsResult, missionTemplatesResult, adminResult, wheelOutcomesResult, wheelCreditsResult, wheelSpinsResult, flashChallengesResult, flashClaimsResult, flashMembersResult, voteCategoriesResult, myVotesResult, secretRulesResult, secretAwardsResult, outfitClaimsResult, notificationsResult]) {
      if (result.error) throw result.error
    }
    const gameData = gameResult.data as Game
    setGame(gameData)
    setPlayers(allPlayers)
    setActiveId((previous) => ids.includes(previous) ? previous : ids[0])
    setRules(rulesResult.data as Rule[])
    setReports(reportsResult.data as Report[])
    setReportAppeals(reportAppealsResult.data as ReportAppeal[])
    setOutfitClaims(outfitClaimsResult.data as OutfitClaim[])
    if (adminResult.data) {
      const withPhotos = (reportsResult.data as Report[]).filter((report) => report.evidence_path).slice(0, 40)
      const missingEvidence = withPhotos.filter((report) => !evidenceCache.current[report.evidence_path!] || evidenceCache.current[report.evidence_path!].expiresAt < Date.now())
      if (missingEvidence.length) {
        const signed = await Promise.all(missingEvidence.map(async (report) => {
          const result = await supabase.storage.from('report-evidence').createSignedUrl(report.evidence_path!, 3600)
          return [report.evidence_path!, { url: result.data?.signedUrl ?? '', expiresAt: Date.now() + 50 * 60 * 1000 }] as const
        }))
        evidenceCache.current = { ...evidenceCache.current, ...Object.fromEntries(signed) }
      }
      setEvidenceUrls(Object.fromEntries(withPhotos.map((report) => [report.id, evidenceCache.current[report.evidence_path!]?.url ?? ''])))
    } else setEvidenceUrls({})
    const nextScores = scoresResult.data as Score[]
    const focusId = ids.includes(activeIdRef.current) ? activeIdRef.current : ids[0]
    const newestScore = nextScores.find((entry) => entry.player_id === focusId && entry.visibility === 'public')
    const previousScore = scoreFocusRef.current
    const samePlayer = previousScore?.playerId === focusId
    const scoreChanged = Boolean(samePlayer && newestScore && newestScore.created_at > previousScore.createdAt)
    if (!samePlayer || (newestScore?.created_at ?? '') >= previousScore.createdAt) scoreFocusRef.current = { playerId: focusId, createdAt: newestScore?.created_at ?? '' }
    if (scoreChanged && newestScore) { setScoreFlash({ id: newestScore.id, playerId: focusId, delta: newestScore.delta }); playCue(newestScore.delta > 0 ? 'bonus' : 'malus') }
    setScores(nextScores)
    setJokers(jokersResult.data as Joker[])
    setFeed(feedResult.data as Feed[])
    const nextNotifications = notificationsResult.data as AppNotification[]
    if (newestNotificationRef.current !== null && nextNotifications[0] && nextNotifications[0].id !== newestNotificationRef.current && !nextNotifications[0].read_at) {
      setNotificationToast(nextNotifications[0])
      if (!scoreChanged) playCue('notice')
    }
    newestNotificationRef.current = nextNotifications[0]?.id ?? ''
    setNotifications(nextNotifications)
    setMissions(missionsResult.data as Mission[])
    setMissionTemplates(missionTemplatesResult.data as MissionTemplate[])
    setWheelOutcomes(wheelOutcomesResult.data as WheelOutcome[])
    setWheelCredits(wheelCreditsResult.data as WheelCredit[])
    setWheelSpins(wheelSpinsResult.data as WheelSpin[])
    setFlashChallenges(flashChallengesResult.data as FlashChallenge[])
    setFlashClaims(flashClaimsResult.data as FlashClaim[])
    setFlashMembers(flashMembersResult.data as FlashMember[])
    setVoteCategories(voteCategoriesResult.data as VoteCategory[])
    setMyVotes(myVotesResult.data as VoteStatus[])
    setSecretRules(secretRulesResult.data as SecretRule[])
    setSecretAwards(secretAwardsResult.data as SecretAward[])
    if (gameData.voting_state === 'revealed') {
      const results = await supabase.rpc('vote_results', { p_game_id: currentGameId })
      if (results.error) throw results.error
      setVoteResults(results.data as VoteResult[])
    } else setVoteResults([])
    setIsAdmin(Boolean(adminResult.data))
    setAdminRole((adminResult.data?.role as 'owner' | 'admin' | undefined) ?? null)
    const missing = allPlayers.filter((p) => p.photo_path && (!photosCache.current[p.photo_path] || photosCache.current[p.photo_path].expiresAt < Date.now()))
    if (missing.length) {
      const signed = await Promise.all(missing.map(async (p) => {
        const result = await supabase.storage.from('profile-photos').createSignedUrl(p.photo_path!, 3600)
        return [p.photo_path!, { url: result.data?.signedUrl ?? '', expiresAt: Date.now() + 50 * 60 * 1000 }] as const
      }))
      photosCache.current = { ...photosCache.current, ...Object.fromEntries(signed) }
    }
    setPhotos(Object.fromEntries(allPlayers.map((p) => [p.id, p.photo_path ? photosCache.current[p.photo_path]?.url ?? '' : ''])))
    setLoading(false)
  }, [playCue])

  useEffect(() => {
    refresh().catch((err) => { setError(messageFrom(err)); setLoading(false) })
    const timer = window.setInterval(() => refresh().catch(() => undefined), 20000)
    return () => window.clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    const readInvite = () => {
      const next = new URLSearchParams(window.location.hash.slice(1)).get('code')
      if (next) {
        setCode(next.toUpperCase())
        setFormMode(new URLSearchParams(window.location.hash.slice(1)).get('division') === 'junior' ? 'junior' : 'main')
        setEntryMode('login')
      }
    }
    window.addEventListener('hashchange', readInvite)
    return () => window.removeEventListener('hashchange', readInvite)
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => { activeIdRef.current = activeId }, [activeId])

  useEffect(() => () => { if (audioContextRef.current) void audioContextRef.current.close() }, [])

  useEffect(() => {
    if (!scoreFlash) return
    const timer = window.setTimeout(() => setScoreFlash(null), 1600)
    return () => window.clearTimeout(timer)
  }, [scoreFlash])


  useEffect(() => {
    if (!notificationToast) return
    const timer = window.setTimeout(() => setNotificationToast(null), 6500)
    return () => window.clearTimeout(timer)
  }, [notificationToast])

  const gameId = game?.id
  useEffect(() => {
    if (!gameId || !isConfigured) return
    const channel = supabase.channel(`game-${gameId}`)
    for (const table of ['games', 'players', 'rules', 'reports', 'report_appeals', 'outfit_claims', 'score_entries', 'jokers', 'feed_events', 'notifications', 'mission_assignments', 'mission_templates', 'wheel_outcomes', 'wheel_credits', 'wheel_spins', 'flash_challenges', 'flash_claims', 'flash_claim_members', 'vote_categories', 'secret_rules', 'secret_awards']) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `${table === 'games' ? 'id' : 'game_id'}=eq.${gameId}` }, () => refresh().catch(() => undefined))
    }
    channel.subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [gameId, refresh])

  const activePlayer = players.find((p) => p.id === activeId)
  const unreadNotifications = notifications.filter((item) => !item.read_at).length
  const activeOutfitClaim = outfitClaims.find((claim) => claim.player_id === activeId)
  const outfitRules = rules.filter((rule) => rule.category === 'outfit' && rule.once_per_player && rule.active && activePlayer && (rule.applies_to === 'tutti' || rule.applies_to === activePlayer.division))
  const provisionalOutfitPoints = outfitRules.filter((rule) => outfitSelection.includes(rule.id)).reduce((total, rule) => total + rule.points, 0)
  const declaredOutfitPoints = rules.filter((rule) => activeOutfitClaim?.declared_rule_ids.includes(rule.id)).reduce((total, rule) => total + rule.points, 0)
  const approvedOutfitPoints = scores.filter((entry) => entry.player_id === activeId && entry.source_type === 'outfit').reduce((total, entry) => total + entry.delta, 0)
  const rankings = useMemo(() => {
    const totals = new Map<string, number>()
    for (const entry of scores.filter((item) => item.visibility === 'public')) totals.set(entry.player_id, (totals.get(entry.player_id) ?? 0) + entry.delta)
    return {
      adulti: players.filter((p) => p.division === 'adulti').sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0) || a.nickname.localeCompare(b.nickname)),
      junior: players.filter((p) => p.division === 'junior').sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0) || a.nickname.localeCompare(b.nickname)),
      totals,
    }
  }, [players, scores])
  const rankMovement = useMemo(() => {
    const latest = scores.find((entry) => entry.visibility === 'public')
    const movement = new Map<string, number>()
    if (!latest) return movement
    const previousTotals = new Map(rankings.totals)
    previousTotals.set(latest.player_id, (previousTotals.get(latest.player_id) ?? 0) - latest.delta)
    for (const group of [rankings.adulti, rankings.junior]) {
      const previous = [...group].sort((a, b) => (previousTotals.get(b.id) ?? 0) - (previousTotals.get(a.id) ?? 0) || a.nickname.localeCompare(b.nickname))
      group.forEach((player, index) => {
        const change = previous.findIndex((item) => item.id === player.id) - index
        if (change) movement.set(player.id, change)
      })
    }
    return movement
  }, [rankings, scores])
  const activeRank = activePlayer ? rankings[activePlayer.division].findIndex((p) => p.id === activePlayer.id) + 1 : 0
  const activeScore = activePlayer ? rankings.totals.get(activePlayer.id) ?? 0 : 0
  const availableJokers = jokers.filter((j) => j.player_id === activeId && j.status === 'available')
  const reversedIds = new Set(scores.filter((s) => s.reversal_of).map((s) => s.reversal_of))
  const jollyExpired = Boolean(game?.jolly_expires_at && new Date(game.jolly_expires_at).getTime() < clockNow)
  const openMalus = scores.filter((s) => s.delta < 0 && s.visibility === 'public' && !reversedIds.has(s.id))
  const cancellableMalus = openMalus.filter((s) => s.player_id === activeId && s.jolly_cancellable)
  const scoreDescription = (entry: Score) => entry.source_type === 'report'
    ? rules.find((rule) => rule.id === reports.find((report) => report.id === entry.source_id)?.rule_id)?.title ?? 'Segnalazione VAR'
    : entry.source_type === 'wheel' ? wheelSpins.find((spin) => spin.id === entry.source_id)?.title ?? 'Ruota della Sfortuna'
      : entry.source_type === 'outfit' ? 'Outfit' : entry.source_type === 'appeal' ? 'Contestazione VAR' : entry.source_type === 'manual' ? 'Correzione VAR' : 'Malus ' + entry.source_type
  const target = players.find((p) => p.id === targetId)
  const selectedRule = rules.find((rule) => rule.id === ruleId)
  const reportRules = rules.filter((rule) => rule.active)
  const activeOutcomes = wheelOutcomes.filter((outcome) => outcome.active)
  const totalWheelWeight = activeOutcomes.reduce((sum, outcome) => sum + outcome.weight, 0)
  const wheelSegments = activeOutcomes.map((outcome, index) => {
    const start = totalWheelWeight ? activeOutcomes.slice(0, index).reduce((sum, item) => sum + item.weight, 0) / totalWheelWeight * 360 : 0
    const end = start + (totalWheelWeight ? outcome.weight / totalWheelWeight * 360 : 0)
    return { ...outcome, start, end, color: ['#ffdf46', '#ed3b96', '#ff8b38', '#8f60e7', '#48cdb1'][index % 5] }
  })
  const wheelGradient = `conic-gradient(${wheelSegments.map((segment) => `${segment.color} ${segment.start}deg ${segment.end}deg`).join(',')})`
  const wheelRemaining = wheelCredits.find((credit) => credit.player_id === activeId)?.remaining ?? 0
  const displayedWheelResult = wheelResult && (wheelSpins.find((spin) => spin.id === wheelResult.id) ?? wheelResult)
  const visibleWheelSpins = wheelSpins.filter((spin) => !(wheelSpinning && spin.id === spinningSpinId))
  const activeFlashes = flashChallenges.filter((challenge) => challenge.status === 'active' && challenge.ends_at && new Date(challenge.ends_at).getTime() > clockNow)
  const selectedFlash = activeFlashes.find((challenge) => challenge.id === selectedFlashId) ?? activeFlashes[0]
  const flashSecondsLeft = (challenge: FlashChallenge) => Math.max(0, Math.ceil((new Date(challenge.ends_at ?? 0).getTime() - clockNow) / 1000))
  const flashTimeText = (challenge: FlashChallenge) => `${String(Math.floor(flashSecondsLeft(challenge) / 60)).padStart(2, '0')}:${String(flashSecondsLeft(challenge) % 60).padStart(2, '0')}`

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true); setError(''); setNotice('')
    try { await action(); await refresh(); if (success) setNotice(success) }
    catch (err) { setError(messageFrom(err)); try { await refresh() } catch { /* mostriamo l’errore originale */ } }
    finally { setBusy(false) }
  }

  async function resetPracticeAndEvidence() {
    if (!game) return
    const evidencePaths = [...new Set(reports.map((report) => report.evidence_path).filter((path): path is string => Boolean(path)))]
    const reset = await supabase.rpc('reset_test_data', { p_game_id: game.id })
    if (reset.error) throw reset.error
    setConfirmReset(false)
    for (let index = 0; index < evidencePaths.length; index += 50) {
      const removed = await supabase.storage.from('report-evidence').remove(evidencePaths.slice(index, index + 50))
      if (removed.error) throw new Error('Prova azzerata, ma alcune foto VAR di prova non sono state eliminate. Contatta l’organizzatrice.')
    }
    setNotificationToast(null)
    newestNotificationRef.current = null
  }

  function openOutfit(playerId = activeId) {
    setOutfitSelection(outfitClaims.find((claim) => claim.player_id === playerId)?.declared_rule_ids ?? [])
    setScreen('outfit')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function spinWheel() {
    if (!activePlayer || wheelSpinning || busy || wheelRemaining < 1) return
    setBusy(true); setWheelSpinning(true); setWheelResult(null); setError('')
    playCue('wheel-start')
    try {
      const result = await supabase.rpc('spin_wheel', { p_player_id: activePlayer.id })
      if (result.error) throw result.error
      setSpinningSpinId(result.data as string)
      const spinResult = await supabase.from('wheel_spins').select('id,player_id,outcome_id,title,action,points,status,claim_note,created_at').eq('id', result.data as string).single()
      if (spinResult.error) throw spinResult.error
      const spin = spinResult.data as WheelSpin
      const segment = wheelSegments.find((item) => item.id === spin.outcome_id)
      const center = segment ? (segment.start + segment.end) / 2 : 0
      setWheelRotation((previous) => previous + 2160 + ((360 - ((previous + center) % 360)) % 360))
      await refresh()
      window.setTimeout(() => { setWheelSpinning(false); setSpinningSpinId(null); setWheelResult(spin); playCue('wheel-end') }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 350 : 4400)
    } catch (err) { setError(messageFrom(err)); setWheelSpinning(false); setSpinningSpinId(null) }
    finally { setBusy(false) }
  }

  async function toggleTvMode() {
    if (!tvMode) {
      try { await document.documentElement.requestFullscreen() } catch { /* iPhone può non supportare fullscreen */ }
      setTvMode(true)
    } else {
      if (document.fullscreenElement) await document.exitFullscreen()
      setTvMode(false)
    }
  }

  async function join(event: React.FormEvent) {
    event.preventDefault()
    if (!isConfigured || !photoFile) { setError('Scegli una foto profilo.'); return }
    await run(async () => {
      const session = await supabase.auth.getSession()
      if (!session.data.session) {
        const signed = await supabase.auth.signInAnonymously()
        if (signed.error) throw signed.error
      }
      const result = await supabase.rpc('join_game', { p_code: code, p_nickname: nickname, p_holiday: holiday })
      if (result.error) throw result.error
      const player = await supabase.from('players').select('game_id').eq('id', result.data as string).single()
      if (player.error) throw player.error
      await uploadProfilePhoto(player.data.game_id, result.data as string, photoFile)
      setActiveId(result.data as string)
      setOutfitSelection([])
      setScreen('outfit')
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
      setCode(''); setNickname(''); setHoliday(''); setPhotoFile(null); setFormMode('main'); setEntryMode('login')
    }, 'Profilo creato. Benvenuta o benvenuto alla festa!')
  }

  async function login(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const session = await supabase.auth.getSession()
      if (session.error) throw session.error
      if (!session.data.session) {
        const signed = await supabase.auth.signInAnonymously()
        if (signed.error) throw signed.error
      }
      const result = await supabase.rpc('login_with_code', { p_code: code })
      if (result.error) {
        if (result.error.message.includes('CODICE_DA_REGISTRARE')) {
          setEntryMode('register')
          setNotice('Questo codice è nuovo. Completa l’iscrizione con nome, festa e foto.')
          return
        }
        throw result.error
      }
      setActiveId(result.data as string)
      setFormMode('main')
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
      setCode('')
      await refresh()
      setNotice('Bentornata o bentornato alla festa!')
    } catch (err) { setError(messageFrom(err)) }
    finally { setBusy(false) }
  }

  async function shareFeedEvent(message: string) {
    const text = `🎉 FantaVigilia\n${message}\nApri la partita: https://puccioludovica-png.github.io/fantavigilia/`
    try {
      if (navigator.share) await navigator.share({ text })
      else window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setError(messageFrom(err))
    }
  }

  function renderQuickVar() {
    const pendingReports = reports.filter((report) => report.status === 'pending')
    const pendingAppeals = reportAppeals.filter((appeal) => appeal.status === 'pending')
    const otherPending = outfitClaims.filter((claim) => claim.status === 'pending').length
      + missions.filter((mission) => mission.status === 'claimed').length
      + wheelSpins.filter((spin) => spin.status === 'pending').length
      + flashClaims.filter((claim) => claim.status === 'pending').length
    return <section className="screen-page quick-var-page">
      <span className="eyebrow">VERDETTI IN TEMPO REALE</span><h1>Verifiche<br />VAR<span>.</span></h1>
      <p>Qui decidi le segnalazioni e le contestazioni. Le impostazioni del gioco sono nella Regia.</p>
      <div className="quick-var-tools"><button type="button" onClick={() => setScreen('var')}>+ Fai una segnalazione</button><button type="button" onClick={() => setScreen('admin')}>⚙️ Apri la Regia</button></div>
      <section className="simple-card quick-var-queue"><h2>Segnalazioni <small>{pendingReports.length} in attesa</small></h2>
        {pendingReports.length ? pendingReports.map((report) => {
          const target = players.find((player) => player.id === report.target_player_id)
          const reporter = players.find((player) => player.id === report.reporter_player_id)
          const rule = rules.find((item) => item.id === report.rule_id)
          const isFalse = Boolean(falseReportFlags[report.id])
          const note = (varReviewNotes[report.id] ?? '').trim()
          const ownReport = ownedIds.includes(report.reporter_player_id)
          return <article className="quick-var-report" key={report.id}>
            <div className="quick-var-report-head"><span className="quick-var-avatar">{target && <Avatar player={target} photo={photos[target.id]} />}</span><div><strong>{target?.nickname ?? 'Invitato'}</strong><small>Segnalato da {reporter?.nickname ?? 'un invitato'}</small></div><b className={(rule?.points ?? 0) < 0 ? 'negative' : ''}>{pointsText(rule?.points ?? 0)} pt</b></div>
            <h3>{rule?.title ?? 'Regola'}</h3>
            {report.note && <p className="quick-var-note">“{report.note}”</p>}
            {evidenceUrls[report.id] && <a className="evidence-link" href={evidenceUrls[report.id]} target="_blank" rel="noreferrer">📷 Guarda la foto allegata</a>}
            <details className="quick-var-options"><summary>Motivazione e opzioni del rifiuto</summary><label>Motivazione <small>facoltativa; obbligatoria se la segnalazione è inventata</small><input type="text" maxLength={400} value={varReviewNotes[report.id] ?? ''} onChange={(event) => setVarReviewNotes((current) => ({ ...current, [report.id]: event.target.value }))} placeholder="Perché accetti o rifiuti?" /></label><label className="quick-var-false"><input type="checkbox" checked={isFalse} onChange={(event) => setFalseReportFlags((current) => ({ ...current, [report.id]: event.target.checked }))} /> Segnalazione inventata: −5 punti a chi l’ha inviata</label></details>
            {ownReport && <p className="quick-var-self">La tua segnalazione deve essere decisa dal co-amministratore.</p>}
            <div className="quick-var-decisions"><button type="button" disabled={busy || ownReport} onClick={() => void run(async () => {
              const result = await supabase.rpc('review_report_verdict', { p_report_id: report.id, p_verdict: 'approve', p_review_note: note || null })
              if (result.error) throw result.error
            }, 'Segnalazione accettata; punti aggiornati.')}>Accetta</button><button type="button" disabled={busy || ownReport || (isFalse && note.length < 5)} onClick={() => {
              if (isFalse && !window.confirm('Confermi che la segnalazione è inventata? Il segnalante perderà 5 punti.')) return
              void run(async () => {
                const result = await supabase.rpc('review_report_verdict', { p_report_id: report.id, p_verdict: isFalse ? 'false' : 'reject', p_review_note: note || null })
                if (result.error) throw result.error
              }, isFalse ? 'Segnalazione falsa: −5 punti al segnalante.' : 'Segnalazione rifiutata senza penalità.')
            }}>Rifiuta segnalazione</button></div>
          </article>
        }) : <p>Nessuna segnalazione da decidere.</p>}
      </section>
      {pendingAppeals.length > 0 && <section className="simple-card quick-var-queue"><h2>Contestazioni <small>{pendingAppeals.length} in attesa</small></h2>{pendingAppeals.map((appeal) => {
        const report = reports.find((item) => item.id === appeal.report_id)
        const involved = ownedIds.includes(appeal.player_id) || ownedIds.includes(report?.reporter_player_id ?? '')
        return <article className="quick-var-report" key={appeal.id}><strong>{players.find((player) => player.id === appeal.player_id)?.nickname} contesta: {rules.find((rule) => rule.id === report?.rule_id)?.title ?? 'segnalazione'}</strong><p>{appeal.note}</p><label className="var-review-label">Risposta <small>facoltativa</small><input type="text" maxLength={400} value={varReviewNotes[appeal.id] ?? ''} onChange={(event) => setVarReviewNotes((current) => ({ ...current, [appeal.id]: event.target.value }))} /></label>{involved && <p className="quick-var-self">Un amministratore coinvolto non può decidere questa contestazione.</p>}<div className="quick-var-decisions"><button type="button" disabled={busy || involved} onClick={() => void run(async () => { const result = await supabase.rpc('review_report_appeal', { p_appeal_id: appeal.id, p_accept: true, p_review_note: varReviewNotes[appeal.id] || null }); if (result.error) throw result.error }, 'Contestazione accolta; punti corretti.')}>Accogli</button><button type="button" disabled={busy || involved} onClick={() => void run(async () => { const result = await supabase.rpc('review_report_appeal', { p_appeal_id: appeal.id, p_accept: false, p_review_note: varReviewNotes[appeal.id] || null }); if (result.error) throw result.error }, 'Punteggio confermato.')}>Respingi</button></div></article>
      })}</section>}
      {otherPending > 0 && <button className="quick-var-other" type="button" onClick={() => setScreen('admin')}>Altre verifiche in Regia <strong>{otherPending}</strong><ChevronRight size={18} /></button>}
      {reports.some((report) => report.status !== 'pending') && <details className="simple-card quick-var-history"><summary>Segnalazioni già esaminate</summary>{reports.filter((report) => report.status !== 'pending').slice(0, 20).map((report) => <p key={report.id}><strong>{players.find((player) => player.id === report.target_player_id)?.nickname} · {rules.find((rule) => rule.id === report.rule_id)?.title}</strong><br />{report.status === 'approved' ? 'Accettata' : report.status === 'overturned' ? 'Annullata dopo contestazione' : report.rejection_kind === 'false' ? 'Inventata · −5' : 'Rifiutata'}{report.review_note ? ` · ${report.review_note}` : ''}</p>)}</details>}
    </section>
  }

  function renderAdmin() {
    if (!game) return null
    const pendingMissions = missions.filter((mission) => mission.status === 'claimed')
    const pendingOutfits = outfitClaims.filter((claim) => claim.status === 'pending')
    return <section className="screen-page admin-page">
      <span className="eyebrow">CONFIGURAZIONE DEL GIOCO</span><h1>La Regia<span>.</span></h1>
      <p>Qui prepari regole, Ruota, missioni e finale. Per le segnalazioni apri le verifiche rapide.</p>
      <button className="quick-var-other" type="button" onClick={() => setScreen('verifiche')}>Apri verifiche VAR <strong>{reports.filter((report) => report.status === 'pending').length}</strong><ChevronRight size={18} /></button>
      <section className="simple-card">
        <h2>Partita</h2><p>Stato: <strong>{game.practice_mode ? game.state === 'active' ? 'Prova in corso' : 'Prova conclusa' : game.state === 'setup' ? 'In preparazione' : game.state === 'active' ? 'Partita ufficiale in corso' : 'Partita conclusa'}</strong></p>
        {adminRole === 'owner' && game.state === 'setup' && (scores.length > 0 || outfitClaims.length > 0 || missions.length > 0 || reports.length > 0) && <p>Le attività già inserite entreranno nella prova. Quando azzererai la prova, saranno cancellati punti, outfit dichiarati, missioni e segnalazioni; profili e foto resteranno.</p>}
        <div className="admin-actions">
          {adminRole === 'owner' && game.state === 'setup' && !game.official_started_at && <>
            <button type="button" disabled={busy} onClick={() => void run(async () => {
              const result = await supabase.rpc('start_practice', { p_game_id: game.id })
              if (result.error) throw result.error
            }, 'Prova generale avviata. Potrai azzerarla dal pannello.')}>Avvia prova</button>
            <button type="button" disabled={busy} onClick={() => {
              if (window.prompt('Per avviare la partita ufficiale scrivi PARTITA. Dopo il via non potrai azzerare i punti.') === 'PARTITA') void run(async () => {
                const result = await supabase.rpc('start_official_game', { p_game_id: game.id })
                if (result.error) throw result.error
              }, 'Partita ufficiale avviata!')
            }}>Avvia partita ufficiale</button>
          </>}
          <button type="button" disabled={busy} onClick={() => void run(async () => {
            const result = await supabase.from('games').update({ leaderboard_hidden: !game.leaderboard_hidden }).eq('id', game.id)
            if (result.error) throw result.error
          })}>{game.leaderboard_hidden ? 'Mostra classifica' : 'Oscura classifica'}</button>
          <button type="button" disabled={busy || game.state !== 'active'} onClick={() => {
            if (window.confirm(game.practice_mode ? 'Concludere la simulazione? Potrai ancora azzerarla.' : 'Concludere definitivamente la partita?')) void run(async () => {
              const result = await supabase.rpc('finish_game', { p_game_id: game.id })
              if (result.error) throw result.error
            }, game.practice_mode ? 'Prova conclusa.' : 'Partita conclusa.')
          }}>{game.practice_mode ? 'Concludi prova' : 'Concludi partita'}</button>
          <button type="button" disabled={busy || game.presentation_active || game.state !== 'finished' || game.voting_state !== 'revealed' || !game.secrets_revealed} onClick={() => void run(async () => {
            const result = await supabase.rpc('start_presentation', { p_game_id: game.id })
            if (result.error) throw result.error
            setFinalStage(0)
            resetChampionReveal()
            setScreen('finale')
          }, 'Premiazione avviata!')}>Avvia premiazione</button>
        </div>
      </section>
      <section className="simple-card">
        <h2>Partecipanti <small>{players.length} / 18</small></h2>
        <p>Correggi nome o festività se qualcuno si è registrato con un errore.</p>
        {players.map((player) => <details className="rule-editor" key={player.id}><summary>{player.division === 'junior' ? '🧒' : '🎭'} {player.nickname} · {player.holiday}</summary>
          <form className="admin-form" onSubmit={(event) => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            const holidayValue = String(values.get('holiday')).trim()
            if (['natale', 'christmas', 'xmas'].includes(holidayValue.toLocaleLowerCase('it-IT'))) {
              setError('La festività non può essere Natale.'); return
            }
            void run(async () => {
              const result = await supabase.from('players').update({
                nickname: String(values.get('nickname')).trim(),
                holiday: holidayValue,
              }).eq('id', player.id)
              if (result.error) throw result.error
            }, 'Profilo aggiornato.')
          }}><label>Nome<input name="nickname" defaultValue={player.nickname} minLength={1} maxLength={32} required /></label>
            <label>Festività<input name="holiday" defaultValue={player.holiday} minLength={2} maxLength={50} required /></label>
            <button className="primary-button" type="submit" disabled={busy}>Salva profilo</button>
          </form>
        </details>)}
      </section>
      <section className="simple-card">
        <h2>Outfit da verificare <small>{pendingOutfits.length}</small></h2>
        <p>Controlla la foto e togli la spunta agli elementi non confermati. Il totale viene calcolato automaticamente; basta una conferma per profilo.</p>
        {pendingOutfits.length ? pendingOutfits.map((claim) => {
          const player = players.find((item) => item.id === claim.player_id)
          const selected = outfitReviewSelections[claim.id] ?? claim.declared_rule_ids
          const total = rules.filter((rule) => selected.includes(rule.id)).reduce((sum, rule) => sum + rule.points, 0)
          return <article className="admin-report outfit-review" key={claim.id}>
            <div className="outfit-review-head">{player && <Avatar player={player} photo={photos[player.id]} />}<div><strong>{player?.nickname ?? 'Profilo'} · {player?.division}</strong><span>Totale da convalidare: {pointsText(total)} punti</span></div></div>
            {player && photos[player.id] && <a className="evidence-link" href={photos[player.id]} target="_blank" rel="noreferrer">📷 Apri la foto profilo</a>}
            {claim.declared_rule_ids.length ? claim.declared_rule_ids.map((ruleId) => {
              const rule = rules.find((item) => item.id === ruleId)
              return <label className="outfit-review-choice" key={ruleId}><input type="checkbox" checked={selected.includes(ruleId)} onChange={() => setOutfitReviewSelections((previous) => {
                const current = previous[claim.id] ?? claim.declared_rule_ids
                return { ...previous, [claim.id]: current.includes(ruleId) ? current.filter((id) => id !== ruleId) : [...current, ruleId] }
              })} /><span>{rule?.title ?? 'Regola rimossa'} <b>{rule ? pointsText(rule.points) : '0'}</b></span></label>
            }) : <p>Nessun elemento selezionato.</p>}
            {ownedIds.includes(claim.player_id) && <p>Il tuo outfit deve essere verificato dall’altro amministratore.</p>}
            <div className="admin-actions"><button type="button" disabled={busy || ownedIds.includes(claim.player_id)} onClick={() => void run(async () => {
              const result = await supabase.rpc('review_outfit_claim', { p_claim_id: claim.id, p_approve: true, p_approved_rule_ids: selected })
              if (result.error) throw result.error
            }, 'Outfit convalidato.')}>Conferma {pointsText(total)} punti</button><button type="button" disabled={busy || ownedIds.includes(claim.player_id)} onClick={() => void run(async () => {
              const result = await supabase.rpc('review_outfit_claim', { p_claim_id: claim.id, p_approve: false })
              if (result.error) throw result.error
            }, 'Dichiarazione rimandata al giocatore.')}>Rimanda</button></div>
          </article>
        }) : <p>Nessun outfit in attesa.</p>}
      </section>
      <section className="simple-card">
        <h2>Missioni segrete</h2>
        <p>Assegna tre missioni casuali a ogni profilo quando gli invitati sono entrati. Ogni giocatore vede solo le proprie. Se vuoi simulare la serata, avvia prima la modalità prova: l’azzeramento cancellerà le missioni di test.</p>
        {players.some((player) => !missions.some((mission) => mission.player_id === player.id)) && <button className="primary-button admin-bulk-button" type="button" disabled={busy} onClick={() => void run(async () => {
          const result = await supabase.rpc('assign_missions_to_all', { p_game_id: game.id })
          if (result.error) throw result.error
        }, 'Tre missioni assegnate a tutti i profili ancora senza missioni.')}>Assegna a tutti i profili senza missioni</button>}
        {players.filter((player) => !missions.some((mission) => mission.player_id === player.id)).map((player) =>
          <button className="list-action" key={player.id} type="button" disabled={busy} onClick={() => void run(async () => {
            const result = await supabase.rpc('assign_missions', { p_player_id: player.id, p_count: 3 })
            if (result.error) throw result.error
          }, `Missioni assegnate a ${player.nickname}.`)}>Assegna a {player.nickname}<ChevronRight size={18} /></button>)}
        {pendingMissions.length > 0 && <h3>Da convalidare ({pendingMissions.length})</h3>}
        {pendingMissions.map((mission) => <article className="admin-report" key={mission.id}>
          <strong>{players.find((player) => player.id === mission.player_id)?.nickname} · {mission.title}</strong>
          {mission.claim_note && <p>Come è stata completata: {mission.claim_note}</p>}
          {ownedIds.includes(mission.player_id) && <p>La tua missione deve essere verificata dall’altro amministratore.</p>}
          <div className="admin-actions">
            <button type="button" disabled={busy || ownedIds.includes(mission.player_id)} onClick={() => void run(async () => {
              const result = await supabase.rpc('review_mission', { p_assignment_id: mission.id, p_approve: true })
              if (result.error) throw result.error
            }, 'Missione convalidata.')}>Approva</button>
            <button type="button" disabled={busy || ownedIds.includes(mission.player_id)} onClick={() => void run(async () => {
              const result = await supabase.rpc('review_mission', { p_assignment_id: mission.id, p_approve: false })
              if (result.error) throw result.error
            }, 'Missione rifiutata.')}>Rifiuta</button>
          </div>
        </article>)}
        {missions.length > 0 && <details className="rule-editor"><summary>Missioni assegnate ({missions.length})</summary>
          {missions.map((mission) => <article className="admin-report" key={mission.id}>
            <strong>{players.find((player) => player.id === mission.player_id)?.nickname} · {mission.title}</strong>
            <p>{mission.status === 'approved' ? 'Convalidata' : mission.status === 'claimed' ? 'In attesa del VAR' : mission.status === 'rejected' ? 'Rifiutata' : 'Da completare'} · +{mission.points} punti</p>
            {['assigned', 'rejected'].includes(mission.status) && <button type="button" disabled={busy || game.state === 'finished'} onClick={() => void run(async () => {
              const result = await supabase.rpc('replace_mission', { p_assignment_id: mission.id })
              if (result.error) throw result.error
            }, 'Missione sostituita.')}>Sostituisci con un’altra missione</button>}
          </article>)}
        </details>}
        <details className="rule-editor"><summary>Catalogo missioni ({missionTemplates.length})</summary>
          <p>Le modifiche al catalogo valgono per le prossime assegnazioni; le missioni già consegnate mantengono testo e punti.</p>
          {missionTemplates.map((template) => <form className="admin-form mission-template-editor" key={template.id} onSubmit={(event) => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            void run(async () => {
              const result = await supabase.from('mission_templates').update({
                title: String(values.get('title')), points: Number(values.get('points')),
                division: String(values.get('division')), active: values.has('active'),
              }).eq('id', template.id)
              if (result.error) throw result.error
            }, 'Missione aggiornata.')
          }}><strong>Missione {template.active ? 'attiva' : 'disattivata'}</strong>
            <input name="title" aria-label="Testo missione" defaultValue={template.title} maxLength={200} required />
            <input name="points" aria-label="Punti missione" type="number" min="1" max="100" defaultValue={template.points} required />
            <select name="division" aria-label="Classifica missione" defaultValue={template.division}><option value="adulti">Adulti</option><option value="junior">Junior</option><option value="tutti">Tutti</option></select>
            <label className="check-row"><input name="active" type="checkbox" defaultChecked={template.active} />Attiva</label>
            <button className="primary-button" type="submit" disabled={busy}>Salva missione</button>
          </form>)}
          <form className="admin-form mission-template-editor" onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const values = new FormData(form)
            void run(async () => {
              const result = await supabase.from('mission_templates').insert({
                game_id: game.id, title: String(values.get('title')),
                points: Number(values.get('points')), division: String(values.get('division')),
              })
              if (result.error) throw result.error
              form.reset()
            }, 'Missione aggiunta.')
          }}><strong>Nuova missione</strong><input name="title" aria-label="Testo nuova missione" placeholder="Che cosa deve fare il partecipante?" maxLength={200} required />
            <input name="points" aria-label="Punti nuova missione" type="number" min="1" max="100" defaultValue="20" required />
            <select name="division" aria-label="Classifica nuova missione"><option value="adulti">Adulti</option><option value="junior">Junior</option><option value="tutti">Tutti</option></select>
            <button className="primary-button" type="submit" disabled={busy}>Aggiungi missione</button>
          </form>
        </details>
      </section>
      <section className="simple-card">
        <h2>Bonus Lampo</h2>
        {flashChallenges.map((challenge) => <article className="admin-report" key={challenge.id}>
          <strong>{challenge.title} · +{challenge.points}</strong>
          <p>{challenge.status === 'draft' ? 'Pronto al lancio' : challenge.status === 'active' && flashSecondsLeft(challenge) > 0 ? `Attivo · ${flashTimeText(challenge)}` : 'Terminato'} · {challenge.group_mode ? 'Gruppo' : 'Individuale'}</p>
          <div className="admin-actions">
            {challenge.status === 'draft' && <button type="button" disabled={busy || game.state !== 'active'} onClick={() => void run(async () => {
              const result = await supabase.rpc('launch_flash', { p_challenge_id: challenge.id })
              if (result.error) throw result.error
            }, 'Bonus Lampo lanciato!')}>Lancia</button>}
            {challenge.status === 'active' && flashSecondsLeft(challenge) > 0 && <button type="button" disabled={busy} onClick={() => void run(async () => {
              const result = await supabase.rpc('close_flash', { p_challenge_id: challenge.id })
              if (result.error) throw result.error
            }, 'Bonus Lampo chiuso.')}>Chiudi ora</button>}
          </div>
        </article>)}
        {flashClaims.filter((claim) => claim.status === 'pending').map((claim) => <article className="admin-report" key={claim.id}>
          <strong>{flashChallenges.find((challenge) => challenge.id === claim.challenge_id)?.title} · {players.find((player) => player.id === claim.captain_player_id)?.nickname}</strong>
          <p>{flashMembers.filter((member) => member.claim_id === claim.id).map((member) => players.find((player) => player.id === member.player_id)?.nickname).join(', ')}{claim.note ? ` · ${claim.note}` : ''}</p>
          <div className="admin-actions"><button type="button" disabled={busy} onClick={() => void run(async () => {
            const result = await supabase.rpc('review_flash', { p_claim_id: claim.id, p_approve: true })
            if (result.error) throw result.error
          }, 'Bonus Lampo approvato.')}>Approva</button><button type="button" disabled={busy} onClick={() => void run(async () => {
            const result = await supabase.rpc('review_flash', { p_claim_id: claim.id, p_approve: false })
            if (result.error) throw result.error
          }, 'Richiesta rifiutata.')}>Rifiuta</button></div>
        </article>)}
        <details className="rule-editor"><summary>Crea un nuovo Bonus Lampo</summary>
          <form className="admin-form" onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const values = new FormData(form)
            void run(async () => {
              const result = await supabase.from('flash_challenges').insert({
                game_id: game.id, title: String(values.get('title')),
                description: String(values.get('description')),
                duration_seconds: Number(values.get('minutes')) * 60,
                points: Number(values.get('points')),
                max_winners: Number(values.get('winners')),
                group_mode: values.has('group'),
              })
              if (result.error) throw result.error
              form.reset()
            }, 'Bonus Lampo creato. Ora puoi lanciarlo.')
          }}><input name="title" aria-label="Nome del Bonus Lampo" placeholder="Nome della sfida" maxLength={120} required /><input name="description" aria-label="Descrizione del Bonus Lampo" placeholder="Che cosa devono fare?" maxLength={500} required /><label>Durata in minuti<input name="minutes" type="number" min="1" max="60" defaultValue="5" required /></label><label>Punti<input name="points" type="number" min="1" max="100" defaultValue="15" required /></label><label>Numero massimo di vincitori<input name="winners" type="number" min="1" max="18" defaultValue="1" required /></label><label className="check-row"><input name="group" type="checkbox" />Partecipazione di gruppo</label><button className="primary-button" disabled={busy} type="submit">Crea sfida</button></form>
        </details>
      </section>
      <section className="simple-card">
        <h2>Bonus e malus segreti</h2>
        <p>{game.secrets_revealed ? 'I segreti sono stati svelati.' : 'Solo il VAR conosce questi eventi fino alla rivelazione.'}</p>
        {!game.secrets_revealed && <form className="admin-form" onSubmit={(event) => { event.preventDefault(); void run(async () => {
          const result = await supabase.rpc('award_secret', { p_rule_id: selectedSecretRule, p_player_id: selectedSecretPlayer })
          if (result.error) throw result.error
          setSelectedSecretPlayer('')
        }, 'Bonus segreto registrato. Nessuno lo vede ancora.') }}>
          <select aria-label="Bonus segreto" value={selectedSecretRule} onChange={(event) => setSelectedSecretRule(event.target.value)} required><option value="">Scegli bonus segreto</option>{secretRules.filter((rule) => rule.active).map((rule) => <option value={rule.id} key={rule.id}>{rule.title} · {pointsText(rule.points)}</option>)}</select>
          <select aria-label="Destinatario bonus segreto" value={selectedSecretPlayer} onChange={(event) => setSelectedSecretPlayer(event.target.value)} required><option value="">Scegli partecipante</option>{players.map((player) => <option value={player.id} key={player.id}>{player.nickname}</option>)}</select>
          <button className="primary-button" disabled={busy} type="submit">Registra in segreto</button>
        </form>}
        {secretAwards.map((award) => <p key={award.id}>{players.find((player) => player.id === award.player_id)?.nickname} · {secretRules.find((rule) => rule.id === award.rule_id)?.title}</p>)}
        {!game.secrets_revealed && <div className="admin-actions"><button type="button" disabled={busy} onClick={() => {
          if (window.confirm('Svelare tutti i bonus segreti e aggiornare la classifica?')) void run(async () => {
            const result = await supabase.rpc('reveal_secrets', { p_game_id: game.id })
            if (result.error) throw result.error
          }, 'Bonus segreti svelati.')
        }}>Svela tutti i segreti</button></div>}
        <details className="rule-editor"><summary>Configura bonus e malus segreti</summary>
          {secretRules.map((rule) => <form className="admin-form secret-editor" key={rule.id} onSubmit={(event) => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            void run(async () => {
              const result = await supabase.from('secret_rules').update({ title: String(values.get('title')),
                description: String(values.get('description')), points: Number(values.get('points')),
                active: values.has('active') }).eq('id', rule.id)
              if (result.error) throw result.error
            }, 'Bonus segreto aggiornato.')
          }}><strong>{rule.title}</strong><input name="title" aria-label="Nome bonus segreto" defaultValue={rule.title} maxLength={100} required /><input name="description" aria-label="Descrizione bonus segreto" defaultValue={rule.description} maxLength={400} required /><input name="points" aria-label="Punti bonus segreto" type="number" min="-100" max="100" defaultValue={rule.points} required /><label className="check-row"><input name="active" type="checkbox" defaultChecked={rule.active} />Attivo</label><button className="primary-button" disabled={busy || game.secrets_revealed} type="submit">Salva</button></form>)}
          <form className="admin-form secret-editor" onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const values = new FormData(form)
            void run(async () => {
              const result = await supabase.from('secret_rules').insert({ game_id: game.id, title: String(values.get('title')),
                description: String(values.get('description')), points: Number(values.get('points')) })
              if (result.error) throw result.error
              form.reset()
            }, 'Bonus segreto creato.')
          }}><strong>Nuovo segreto</strong><input name="title" aria-label="Nome nuovo segreto" placeholder="Nome" maxLength={100} required /><input name="description" aria-label="Descrizione nuovo segreto" placeholder="Che cosa deve accadere?" maxLength={400} required /><input name="points" aria-label="Punti nuovo segreto" type="number" min="-100" max="100" defaultValue="10" required /><button className="primary-button" disabled={busy || game.secrets_revealed} type="submit">Aggiungi segreto</button></form>
        </details>
      </section>
      <section className="simple-card">
        <h2>Votazioni finali</h2><p>Stato: <strong>{game.voting_state === 'not_started' ? 'Non aperte' : game.voting_state === 'open' ? 'Aperte' : game.voting_state === 'closed' ? 'Chiuse, risultati segreti' : 'Risultati svelati'}</strong></p><p>Ogni premio aggiunge i punti indicati al vincitore nella classifica. I punti vengono assegnati una sola volta, quando premi <strong>Svela risultati</strong>. In caso di parità, ogni vincitore riceve il bonus.</p>
        <div className="admin-actions">
          {game.voting_state === 'not_started' && <button type="button" disabled={busy || game.state === 'setup'} onClick={() => void run(async () => { const result = await supabase.rpc('open_voting', { p_game_id: game.id }); if (result.error) throw result.error }, 'Votazioni aperte.')}>Apri votazioni</button>}
          {game.voting_state === 'open' && <button type="button" disabled={busy} onClick={() => void run(async () => { const result = await supabase.rpc('close_voting', { p_game_id: game.id }); if (result.error) throw result.error }, 'Votazioni chiuse.')}>Chiudi votazioni</button>}
          {game.voting_state === 'closed' && <button type="button" disabled={busy} onClick={() => { if (window.confirm('Svelare i premi e assegnare i punti previsti?')) void run(async () => { const result = await supabase.rpc('reveal_votes', { p_game_id: game.id }); if (result.error) throw result.error }, 'Premi svelati.') }}>Svela risultati</button>}
        </div>
        <details className="rule-editor"><summary>Configura categorie e punti</summary>
          {voteCategories.map((category) => <form className="admin-form vote-editor" key={category.id} onSubmit={(event) => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            void run(async () => {
              const result = await supabase.from('vote_categories').update({
                title: String(values.get('title')), division: String(values.get('division')),
                points_for_winner: Number(values.get('points')), active: values.has('active'),
              }).eq('id', category.id)
              if (result.error) throw result.error
            }, 'Categoria aggiornata.')
          }}><strong>{category.title}</strong><input name="title" aria-label="Nome premio" defaultValue={category.title} maxLength={100} required /><label>Votati<select name="division" defaultValue={category.division}><option value="adulti">Adulti</option><option value="junior">Junior</option><option value="tutti">Tutti</option></select></label><label>Punti al vincitore<input name="points" type="number" min="1" max="100" defaultValue={category.points_for_winner} required /></label><label className="check-row"><input name="active" type="checkbox" defaultChecked={category.active} />Categoria attiva</label><button className="primary-button" disabled={busy || game.voting_state !== 'not_started'} type="submit">Salva</button></form>)}
          <form className="admin-form vote-editor" onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const values = new FormData(form)
            void run(async () => {
              const result = await supabase.from('vote_categories').insert({ game_id: game.id,
                title: String(values.get('title')), division: String(values.get('division')),
                points_for_winner: Number(values.get('points')) })
              if (result.error) throw result.error
              form.reset()
            }, 'Categoria aggiunta.')
          }}><strong>Nuova categoria</strong><input name="title" aria-label="Nuovo premio" placeholder="Nome premio" maxLength={100} required /><select name="division" aria-label="Candidati"><option value="adulti">Adulti</option><option value="junior">Junior</option><option value="tutti">Tutti</option></select><input name="points" type="number" min="1" max="100" defaultValue="10" aria-label="Punti al vincitore" required /><button className="primary-button" disabled={busy || game.voting_state !== 'not_started'} type="submit">Aggiungi premio</button></form>
        </details>
      </section>
      <section className="simple-card">
        <h2>Ruota della Sfortuna</h2>
        <p>{game.wheel_enabled ? 'La Ruota è attiva.' : 'I giocatori vedono l’anteprima. I giri si aprono quando la attivi.'}</p>
        <ol className="wheel-howto"><li><strong>Attiva la Ruota</strong> quando vuoi aprire il gioco.</li><li><strong>Regala uno o più giri</strong> a un partecipante qui sotto.</li><li><strong>Il giocatore gira dal proprio telefono.</strong> I punti immediati si applicano da soli; una sfida richiede il tuo verdetto dopo che il giocatore la dichiara completata.</li></ol>
        <div className="admin-actions"><button type="button" disabled={busy || (!game.wheel_enabled && (game.state !== 'active' || totalWheelWeight < 1))} onClick={() => void run(async () => {
          const result = await supabase.from('games').update({ wheel_enabled: !game.wheel_enabled }).eq('id', game.id)
          if (result.error) throw result.error
        })}>{game.wheel_enabled ? 'Disattiva Ruota' : 'Attiva Ruota'}</button></div>
        {totalWheelWeight < 1 && <p>Attiva almeno un risultato per aprire la Ruota.</p>}
        <form className="admin-form" onSubmit={(event) => { event.preventDefault(); void run(async () => {
          const result = await supabase.rpc('grant_wheel_spins', { p_player_id: wheelTarget, p_count: Number(wheelGrantCount) })
          if (result.error) throw result.error
          setWheelTarget(''); setWheelGrantCount('1')
        }, 'Giri assegnati.') }}>
          <select aria-label="Destinatario del giro" value={wheelTarget} onChange={(event) => setWheelTarget(event.target.value)} required><option value="">Scegli partecipante</option>{players.map((player) => <option key={player.id} value={player.id}>{player.nickname}</option>)}</select>
          <label>Numero di giri<input type="number" min="1" max="10" value={wheelGrantCount} onChange={(event) => setWheelGrantCount(event.target.value)} required /></label>
          <button className="primary-button" disabled={busy} type="submit">Regala {Number(wheelGrantCount) === 1 ? 'un giro' : `${wheelGrantCount} giri`}</button>
        </form>
        {wheelSpins.filter((spin) => spin.status === 'pending').map((spin) => <article className="admin-report" key={spin.id}>
          <strong>{players.find((player) => player.id === spin.player_id)?.nickname} · {spin.title}</strong>
          {spin.claim_note && <p>Come è stata completata: {spin.claim_note}</p>}
          {ownedIds.includes(spin.player_id) && <p>La tua sfida deve essere verificata dall’altro amministratore.</p>}
          <div className="admin-actions"><button type="button" disabled={busy || ownedIds.includes(spin.player_id)} onClick={() => void run(async () => {
            const result = await supabase.rpc('review_wheel_challenge', { p_spin_id: spin.id, p_approve: true })
            if (result.error) throw result.error
          }, 'Sfida della Ruota approvata.')}>Approva</button><button type="button" disabled={busy || ownedIds.includes(spin.player_id)} onClick={() => void run(async () => {
            const result = await supabase.rpc('review_wheel_challenge', { p_spin_id: spin.id, p_approve: false })
            if (result.error) throw result.error
          }, 'Sfida della Ruota rifiutata.')}>Rifiuta</button></div>
        </article>)}
        <details className="rule-editor"><summary>Modifica risultati e probabilità</summary>
          {wheelOutcomes.map((outcome) => <form className="admin-form wheel-outcome-editor" key={outcome.id} onSubmit={(event) => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            void run(async () => {
              const result = await supabase.from('wheel_outcomes').update({
                title: String(values.get('title')), weight: Number(values.get('weight')),
                points: Number(values.get('points')), active: values.has('active'),
              }).eq('id', outcome.id)
              if (result.error) throw result.error
            }, 'Risultato aggiornato.')
          }}><strong>{outcome.title} · {outcome.active && totalWheelWeight ? Math.round(outcome.weight / totalWheelWeight * 100) : 0}%</strong><input name="title" aria-label="Risultato" defaultValue={outcome.title} maxLength={100} required /><label>Peso probabilità<input name="weight" type="number" min="1" max="100" defaultValue={outcome.weight} required /></label><label>Punti<input name="points" type="number" min="-100" max="100" defaultValue={outcome.points} required /></label><label className="check-row"><input name="active" type="checkbox" defaultChecked={outcome.active} />Attivo</label><div className="admin-actions"><button type="submit" disabled={busy}>Salva risultato</button><button type="button" disabled={busy} onClick={() => {
            if (window.confirm(`Eliminare “${outcome.title}”?`)) void run(async () => {
              const result = await supabase.from('wheel_outcomes').delete().eq('id', outcome.id)
              if (result.error) throw result.error
            }, 'Risultato eliminato.')
          }}>Elimina</button></div></form>)}
          <form className="admin-form wheel-outcome-editor" onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const values = new FormData(form)
            void run(async () => {
              const action = String(values.get('action'))
              const result = await supabase.from('wheel_outcomes').insert({
                game_id: game.id, title: String(values.get('title')),
                action, points: ['points', 'challenge'].includes(action) ? Number(values.get('points')) : 0,
                weight: Number(values.get('weight')),
              })
              if (result.error) throw result.error
              form.reset()
            }, 'Nuovo risultato aggiunto.')
          }}><strong>Nuovo risultato</strong><input name="title" aria-label="Titolo nuovo risultato" placeholder="Titolo" maxLength={100} required /><select name="action" aria-label="Tipo di risultato"><option value="points">Punti immediati</option><option value="challenge">Sfida da convalidare</option><option value="jolly">Jolly</option><option value="mission">Missione</option><option value="extra_spin">Giro extra</option><option value="safe">Salvo</option></select><input name="points" type="number" min="-100" max="100" defaultValue="10" aria-label="Punti risultato" required /><input name="weight" type="number" min="1" max="100" defaultValue="10" aria-label="Peso probabilità" required /><button className="primary-button" disabled={busy} type="submit">Aggiungi risultato</button></form>
        </details>
      </section>
      <form className="simple-card admin-form" onSubmit={(event) => { event.preventDefault(); void run(async () => {
        const result = await supabase.rpc('adjust_score', { p_player_id: manualTarget, p_delta: Number(manualPoints), p_reason: manualReason })
        if (result.error) throw result.error
        setManualPoints(''); setManualReason('')
      }, 'Punti aggiornati.') }}>
        <h2>Correggi punti</h2>
        <select aria-label="Partecipante" value={manualTarget} onChange={(e) => setManualTarget(e.target.value)} required><option value="">Scegli partecipante</option>{players.map((player) => <option key={player.id} value={player.id}>{player.nickname}</option>)}</select>
        <input aria-label="Punti, anche negativi" type="number" min="-200" max="200" placeholder="Punti: +10 o -5" value={manualPoints} onChange={(e) => setManualPoints(e.target.value)} required />
        <input aria-label="Motivazione" maxLength={200} placeholder="Motivazione" value={manualReason} onChange={(e) => setManualReason(e.target.value)} required />
        <button className="primary-button" disabled={busy} type="submit">Assegna punti</button>
      </form>
      <section className="simple-card">
        <h2>Storico punti</h2>
        <p>Ogni assegnazione e ogni annullamento resta registrato. Le motivazioni manuali sono nel feed.</p>
        <div className="score-history">{scores.slice(0, 60).map((entry) => <div key={entry.id}>
          <span>{new Date(entry.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</span>
          <strong>{players.find((player) => player.id === entry.player_id)?.nickname ?? 'Partecipante'}</strong>
          <small>{entry.source_type === 'appeal' ? 'Contestazione VAR' : entry.reversal_of ? 'Jolly' : entry.source_type === 'outfit' ? 'Outfit' : entry.source_type === 'report' ? 'VAR' : entry.source_type === 'mission' ? 'Missione' : entry.source_type === 'wheel' ? 'Ruota' : entry.source_type === 'flash' ? 'Lampo' : entry.source_type === 'secret' ? 'Segreto' : 'Manuale'}</small>
          <b className={entry.delta > 0 ? 'positive' : 'negative'}>{pointsText(entry.delta)}</b>
        </div>)}</div>
        {!scores.length && <p>Nessun punto assegnato.</p>}
      </section>
      <form className="simple-card admin-form" onSubmit={(event) => { event.preventDefault(); void run(async () => {
        const result = await supabase.rpc('post_announcement', { p_game_id: game.id, p_message: announcement })
        if (result.error) throw result.error
        setAnnouncement('')
      }, 'Annuncio pubblicato nel feed.') }}>
        <h2>Annuncio a tutti</h2>
        <input aria-label="Messaggio dell’annuncio" maxLength={400} placeholder="Il VAR ha qualcosa da dire…" value={announcement} onChange={(e) => setAnnouncement(e.target.value)} required />
        <button className="primary-button" disabled={busy} type="submit">Pubblica annuncio</button>
      </form>
      <form className="simple-card admin-form" key={game.whatsapp_group_url ?? ''} onSubmit={(event) => {
        event.preventDefault()
        const link = String(new FormData(event.currentTarget).get('whatsapp_group_url') ?? '').trim()
        if (link && !/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]+$/.test(link)) { setError('Inserisci un link d’invito valido di WhatsApp.'); return }
        void run(async () => {
          const result = await supabase.from('games').update({ whatsapp_group_url: link || null }).eq('id', game.id)
          if (result.error) throw result.error
        }, link ? 'Link del gruppo aggiornato.' : 'Link del gruppo rimosso.')
      }}>
        <h2>Gruppo WhatsApp</h2>
        <p>Il link è visibile solo agli invitati entrati nella partita. Se lo cambi su WhatsApp, aggiornalo anche qui.</p>
        <input aria-label="Link d’invito del gruppo WhatsApp" name="whatsapp_group_url" type="url" defaultValue={game.whatsapp_group_url ?? ''} placeholder="https://chat.whatsapp.com/…" />
        <button className="primary-button" disabled={busy} type="submit">Salva link del gruppo</button>
      </form>
      <form className="simple-card admin-form" onSubmit={(event) => { event.preventDefault(); void run(async () => {
        const result = await supabase.rpc('grant_jolly', { p_player_id: jollyTarget })
        if (result.error) throw result.error
        setJollyTarget('')
      }, 'Jolly extra assegnato.') }}>
        <h2>Regala un Jolly</h2>
        <select aria-label="Destinatario del Jolly" value={jollyTarget} onChange={(e) => setJollyTarget(e.target.value)} required><option value="">Scegli partecipante</option>{players.map((player) => <option key={player.id} value={player.id}>{player.nickname}</option>)}</select>
        <button className="primary-button" disabled={busy} type="submit">Assegna Jolly</button>
      </form>
      <section className="simple-card">
        <h2>Regole dei Jolly</h2>
        <p>Ogni partecipante parte con un Jolly. Puoi assegnarne altri, stabilire una scadenza e bloccare i malus non annullabili.</p>
        <form className="admin-form" key={game.jolly_expires_at ?? 'no-expiry'} onSubmit={(event) => {
          event.preventDefault()
          const value = String(new FormData(event.currentTarget).get('expiry') ?? '')
          void run(async () => {
            const result = await supabase.from('games').update({ jolly_expires_at: value ? new Date(value).toISOString() : null }).eq('id', game.id)
            if (result.error) throw result.error
          }, value ? 'Scadenza Jolly aggiornata.' : 'Scadenza Jolly rimossa.')
        }}>
          <label>Scadenza facoltativa<input name="expiry" type="datetime-local" defaultValue={game.jolly_expires_at ? new Date(new Date(game.jolly_expires_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''} /></label>
          <button type="submit" disabled={busy}>Salva scadenza</button>
        </form>
        {openMalus.length > 0 && <details className="rule-editor"><summary>Malus ricevuti ({openMalus.length})</summary>
          <p>Il blocco di un malus già assegnato vale subito. Le regole qui sotto decidono il valore iniziale per i malus futuri.</p>
          {openMalus.map((entry) => <article className="admin-report" key={entry.id}>
            <strong>{players.find((player) => player.id === entry.player_id)?.nickname} · {scoreDescription(entry)} · {entry.delta} pt</strong>
            <button type="button" disabled={busy} onClick={() => void run(async () => {
              const result = await supabase.rpc('set_jolly_cancellable', { p_score_entry_id: entry.id, p_cancellable: !entry.jolly_cancellable })
              if (result.error) throw result.error
            }, entry.jolly_cancellable ? 'Malus bloccato per il Jolly.' : 'Malus annullabile con Jolly.')}>{entry.jolly_cancellable ? 'Blocca Jolly su questo malus' : 'Consenti Jolly su questo malus'}</button>
          </article>)}
        </details>}
      </section>
      <section className="simple-card">
        <h2>Regole</h2>
        {rules.map((rule) => <details className="rule-editor" key={rule.id}><summary>{rule.active ? '● ' : '○ '}{rule.title} · {pointsText(rule.points)} pt</summary>
          <form className="admin-form" onSubmit={(event) => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            void run(async () => {
              const result = await supabase.from('rules').update({
                title: String(values.get('title')),
                points: Number(values.get('points')),
                category: String(values.get('category')),
                applies_to: String(values.get('applies_to')),
                once_per_player: values.has('once'),
                min_interval_seconds: Number(values.get('interval')) * 60,
                active: values.has('active'),
                jolly_cancellable: values.has('jolly'),
              }).eq('id', rule.id)
              if (result.error) throw result.error
            }, 'Regola aggiornata.')
          }}>
            <label>Nome<input name="title" defaultValue={rule.title} maxLength={120} required /></label>
            <label>Punti<input name="points" type="number" defaultValue={rule.points} min={-100} max={100} required /></label>
            <label>Categoria<select name="category" defaultValue={rule.category}>{['outfit', 'parole', 'comportamenti', 'speciale', 'junior'].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
            <label>Valida per<select name="applies_to" defaultValue={rule.applies_to}><option value="adulti">Adulti</option><option value="junior">Junior</option><option value="tutti">Tutti</option></select></label>
            <label>Minuti tra episodi ripetuti<input name="interval" type="number" min="0" max="1440" defaultValue={Math.round(rule.min_interval_seconds / 60)} /></label>
            <label className="check-row"><input name="once" type="checkbox" defaultChecked={rule.once_per_player} />Una sola volta per persona</label>
            <label className="check-row"><input name="active" type="checkbox" defaultChecked={rule.active} />Regola attiva</label>
            <label className="check-row"><input name="jolly" type="checkbox" defaultChecked={rule.jolly_cancellable} />Se è un malus, annullabile con Jolly</label>
            <div className="admin-actions"><button type="submit" disabled={busy}>Salva</button><button type="button" disabled={busy} onClick={() => {
              if (window.confirm(`Eliminare la regola “${rule.title}”?`)) void run(async () => {
                const result = await supabase.from('rules').delete().eq('id', rule.id)
                if (result.error) throw result.error
              }, 'Regola eliminata.')
            }}>Elimina</button></div>
          </form>
        </details>)}
      </section>
      <form className="simple-card admin-form" onSubmit={(event) => { event.preventDefault(); const values = new FormData(event.currentTarget); void run(async () => {
        const result = await supabase.from('rules').insert({ game_id: game.id, category: String(values.get('category')), title: newRuleTitle, points: Number(newRulePoints), applies_to: String(values.get('applies_to')), once_per_player: values.has('once'), jolly_cancellable: values.has('jolly') })
        if (result.error) throw result.error
        setNewRuleTitle('')
      }, 'Regola aggiunta.') }}>
        <h2>Nuova regola</h2>
        <p>Le regole nella categoria Outfit, attive e valide una sola volta, compaiono nella checklist iniziale.</p>
        <input aria-label="Titolo regola" maxLength={120} placeholder="Titolo" value={newRuleTitle} onChange={(e) => setNewRuleTitle(e.target.value)} required />
        <input aria-label="Punti regola" type="number" min="-100" max="100" value={newRulePoints} onChange={(e) => setNewRulePoints(e.target.value)} required />
        <label>Categoria<select name="category" defaultValue="outfit">{['outfit', 'parole', 'comportamenti', 'speciale', 'junior'].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label>Valida per<select name="applies_to" defaultValue="adulti"><option value="adulti">Adulti</option><option value="junior">Junior</option><option value="tutti">Tutti</option></select></label>
        <label className="check-row"><input name="once" type="checkbox" defaultChecked />Una sola volta per persona</label>
        <label className="check-row"><input name="jolly" type="checkbox" defaultChecked />Se è un malus, annullabile con Jolly</label>
        <button className="primary-button" disabled={busy} type="submit">Aggiungi regola</button>
      </form>
      {adminRole === 'owner' && !game.official_started_at && (game.state === 'setup' || game.practice_mode) && <section className="simple-card danger-card">
        <h2>{game.practice_mode ? 'Termina e azzera la prova' : 'Azzeramento prove'}</h2>
        <p>Riporta il gioco in preparazione e cancella i risultati della simulazione. Mantiene partecipanti, foto profilo e codici già usati. Non sarà disponibile dopo l’avvio ufficiale.</p>
        {confirmReset ? <div className="reset-confirm" role="group" aria-label="Conferma azzeramento prove">
          <strong>Vuoi cancellare i risultati della prova?</strong>
          <p>Verranno rimossi punti, feed, segnalazioni, missioni, outfit dichiarati e voti di prova. Profili, foto e codici d’ingresso rimarranno.</p>
          <div className="reset-confirm-actions">
            <button type="button" disabled={busy} onClick={() => setConfirmReset(false)}>Annulla</button>
            <button type="button" disabled={busy} onClick={() => void run(resetPracticeAndEvidence, 'Prova azzerata: tutti i punti e il feed sono vuoti. I profili restano pronti per la festa.')}>Conferma azzeramento</button>
          </div>
        </div> : <button type="button" disabled={busy} onClick={() => setConfirmReset(true)}>{game.practice_mode ? 'Azzera e torna in preparazione' : 'Azzera dati di prova'}</button>}
      </section>}
    </section>
  }

  if (!isConfigured) return <div className="game-shell"><header className="game-header"><AppMark /></header><main className="game-main"><p>Configurazione Supabase mancante.</p></main></div>
  if (loading) return <div className="game-shell"><header className="game-header"><AppMark /></header><main className="game-main"><p className="loading-copy">Caricamento della festa…</p></main></div>
  if (!game || formMode === 'junior') return <div className="game-shell join-shell">
    <header className="game-header"><AppMark /></header>
    <main className="game-main">
      <section className="party-hero"><span className="hero-kicker">24 DICEMBRE · LA PARTITA</span><h1>Tutte le feste.<br /><em>Tranne una.</em></h1><p>Entra con il tuo codice personale e preparati a far parlare di te.</p></section>
      {formMode === 'junior' && game && <button className="text-button" type="button" onClick={() => setFormMode('main')}>← Torna alla partita</button>}
      {formMode !== 'junior' && entryMode === 'login' ? <form className="var-form join-form" onSubmit={login}>
        <h2>Accedi alla partita</h2>
        <p>Hai già creato il profilo? Inserisci il tuo codice personale. Se hai scansionato il QR, è già compilato.</p>
        <label htmlFor="invite-code">Codice personale</label><input id="invite-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="FV••••••••••••" autoComplete="off" required />
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-notice" role="status">{notice}</p>}
        <button className="primary-button" disabled={busy} type="submit">{busy ? 'Accesso in corso…' : 'Accedi con il codice'} <ChevronRight size={18} /></button>
        <button className="text-button" type="button" onClick={() => { setEntryMode('register'); setError(''); setNotice('') }}>È la prima volta? Crea il profilo</button>
      </form> : <form className="var-form join-form" onSubmit={join}>
        <h2>{formMode === 'junior' && game ? 'Aggiungi un junior' : 'Crea il tuo profilo'}</h2>
        {formMode === 'junior' && !game && <p>Per registrare un junior, un adulto deve prima entrare con il proprio codice sullo stesso telefono.</p>}
        <label htmlFor="invite-code">Codice personale</label><input id="invite-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="FV••••••••••••" autoComplete="off" required />
        <label htmlFor="nickname">Nome o nickname</label><input id="nickname" value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={32} placeholder="Come ti chiami?" required />
        <label htmlFor="holiday">Festività rappresentata</label><input id="holiday" value={holiday} onChange={(e) => setHoliday(e.target.value)} maxLength={50} placeholder="Pasqua, Halloween, Carnevale…" required />
        <label htmlFor="photo">Foto profilo</label><input id="photo" type="file" accept="image/*" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} required />
        <details className="rules-details"><summary>Leggi il regolamento</summary><p>Vesti la tua festa preferita, escluso il Natale. Bonus e malus si ottengono solo dopo la convalida del VAR. Puoi segnalare gli altri, ma non te stesso. Il Jolly annulla un malus. Missioni e sorprese saranno rivelate durante la serata. Gioca con ironia e rispetto: nessuna prova deve mettere a disagio gli invitati.</p></details>
        <a className="guide-link" href="./guida.html" target="_blank" rel="noreferrer">📖 Guida rapida per gli invitati</a>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-notice" role="status">{notice}</p>}
        <button className="primary-button" disabled={busy} type="submit">{busy ? 'Ingresso in corso…' : 'Entra nella partita'} <ChevronRight size={18} /></button>
        {formMode !== 'junior' && <button className="text-button" type="button" onClick={() => { setEntryMode('login'); setError(''); setNotice('') }}>Hai già un profilo? Accedi con il codice</button>}
      </form>}
    </main>
  </div>

  const nav = [
    { id: 'gioca', label: 'Gioca', icon: House },
    { id: 'classifica', label: 'Classifica', icon: Trophy },
    { id: 'feed', label: 'Feed', icon: Radio },
    { id: 'var', label: 'VAR', icon: Flag },
    { id: 'profilo', label: 'Profilo', icon: UserRound },
  ] as const
  const pendingVarCount = isAdmin ? reports.filter((report) => report.status === 'pending').length : 0
  const board = rankings[division]
  const champion = rankings.adulti[0]
  return <div className={`game-shell ${(screen === 'finale' || screen === 'classifica') && tvMode ? 'game-shell--tv' : ''}`}>
    <header className="game-header"><AppMark /><div className="header-actions">{isAdmin && <button className="header-icon" type="button" aria-label="Pannello amministratore" onClick={() => setScreen('admin')}><Crown size={20} /></button>}<button className="header-icon notification-bell" type="button" aria-label={`Notifiche${unreadNotifications ? `, ${unreadNotifications} da leggere` : ''}`} onClick={() => { setNotificationToast(null); setScreen('notifiche') }}><Bell size={20} />{unreadNotifications > 0 && <span className="notification-badge">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>}</button></div></header>
    <main className="game-main">
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-notice" role="status">{notice}</p>}
      {game.practice_mode && <div className="practice-banner" role="status">🧪 MODALITÀ PROVA · I punti saranno azzerati prima della partita ufficiale</div>}
      {notificationToast && !(screen === 'ruota' && notificationToast.kind === 'wheel') && <button className="notification-toast" key={notificationToast.id} type="button" onClick={() => { setNotificationToast(null); setScreen('notifiche') }}><span>{notificationEmoji(notificationToast.kind)}</span><strong>{notificationToast.message}</strong><ChevronRight size={18} /></button>}
      {screen === 'gioca' && activePlayer && <>
        <section className="party-hero"><span className="hero-kicker"><span className="hero-dot" /> 24 DICEMBRE · {game.practice_mode ? 'PROVA GENERALE' : game.state === 'active' ? 'PARTITA IN CORSO' : game.state === 'setup' ? 'IN ATTESA DEL VIA' : 'PARTITA CONCLUSA'}</span><h1>Tutte le feste.<br /><em>Tranne una.</em></h1><p>La serata in cui ogni festività ha qualcosa da dimostrare.</p><span className="hero-spark hero-spark-a" aria-hidden="true">✳</span></section>
        {activeFlashes.length > 0 && <button className="flash-alert" type="button" onClick={() => setScreen('lampo')}><span>⚡</span><div><strong>Bonus Lampo attivo!</strong><small>{activeFlashes[0].title} · {flashTimeText(activeFlashes[0])}</small></div><ChevronRight size={20} /></button>}
        {game.voting_state !== 'not_started' && <button className="vote-alert" type="button" onClick={() => setScreen('vota')}><span>🗳️</span><div><strong>{game.voting_state === 'open' ? 'Votazioni aperte' : game.voting_state === 'revealed' ? 'Premi svelati' : 'Votazioni chiuse'}</strong><small>{game.voting_state === 'open' ? 'Scegli i tuoi preferiti' : 'Scopri i premi speciali'}</small></div><ChevronRight size={20} /></button>}
        {game.presentation_active && <button className="final-alert" type="button" onClick={() => { setFinalStage(0); resetChampionReveal(); setScreen('finale') }}><span>👑</span><div><strong>Premiazione finale</strong><small>Il vincitore sta per essere proclamato</small></div><ChevronRight size={20} /></button>}
        {ownedIds.length > 1 && <div className="profile-switch"><label htmlFor="profile-select">Profilo attivo</label><select id="profile-select" value={activeId} onChange={(e) => setActiveId(e.target.value)}>{players.filter((p) => ownedIds.includes(p.id)).map((p) => <option value={p.id} key={p.id}>{p.nickname} · {p.division}</option>)}</select></div>}
        <section className={`score-card ${scoreFlash?.playerId === activeId ? scoreFlash.delta > 0 ? 'score-card--up' : 'score-card--down' : ''}`}><div className="identity"><Avatar player={activePlayer} photo={photos[activePlayer.id]} /><div><span className="eyebrow">IL TUO PERSONAGGIO</span><h2>{activePlayer.nickname}</h2><p>{activePlayer.holiday} · {activePlayer.division === 'junior' ? 'Junior' : 'Adulti'}</p></div><span className="identity-rank">{activeRank}°</span></div><div className="score-top"><div><span className="eyebrow">PUNTEGGIO</span><strong>{activeScore} <small>pt</small></strong></div><span className="score-shift">{game.leaderboard_hidden ? 'Classifica oscurata' : `${rankings[activePlayer.division].length} giocatori`}</span></div>{scoreFlash?.playerId === activeId && <span className={`score-float ${scoreFlash.delta > 0 ? 'positive' : 'negative'}`} key={scoreFlash.id} aria-live="polite">{pointsText(scoreFlash.delta)} pt</span>}</section>
        {activeOutfitClaim?.status === 'approved' ? <div className="outfit-status">👗 Outfit convalidato dal VAR · {pointsText(approvedOutfitPoints)} punti iniziali</div> : <button className="outfit-cta" type="button" onClick={() => openOutfit()}><span>👗</span><div><strong>{activeOutfitClaim?.status === 'pending' ? 'Outfit in attesa del VAR' : activeOutfitClaim?.status === 'rejected' ? 'Rivedi la tua checklist' : 'Dichiara il tuo outfit'}</strong><small>{activeOutfitClaim?.status === 'pending' ? `${pointsText(declaredOutfitPoints)} punti provvisori · puoi ancora correggere` : 'Seleziona gli elementi e calcola i punti iniziali'}</small></div><ChevronRight size={20} /></button>}
        <button className="profile-link" type="button" onClick={() => setScreen('profilo')}><UserRound size={18} /> Modifica foto e dati del profilo <ChevronRight size={17} /></button>
        <a className="guide-link" href="./guida.html" target="_blank" rel="noreferrer">📖 Come si gioca: guida rapida</a>
        {game.whatsapp_group_url && <a className="whatsapp-group-link" href={game.whatsapp_group_url} target="_blank" rel="noopener noreferrer">💬 Apri il gruppo WhatsApp <ChevronRight size={18} /></a>}
        {!activePlayer.photo_path && <div className="photo-reminder"><strong>Manca la tua foto</strong><input type="file" accept="image/*" aria-label="Carica la foto profilo" onChange={(e) => { const file = e.target.files?.[0]; if (file) void run(() => uploadProfilePhoto(game.id, activePlayer.id, file), 'Foto caricata!') }} /></div>}
        <div className="section-title"><div><span className="eyebrow">IL TUO PIANO SEGRETO</span><h2>Missioni</h2></div><span className="round-count">{missions.filter((m) => m.player_id === activeId && m.status === 'approved').length} / {missions.filter((m) => m.player_id === activeId).length}</span></div>
        <div className="mission-list">{missions.filter((m) => m.player_id === activeId).length ? missions.filter((m) => m.player_id === activeId).map((mission, index) => <article className="mission" key={mission.id}><span className="mission-index">0{index + 1}</span><div><h3>{mission.title}</h3><span><LockKeyhole size={12} /> {mission.status === 'approved' ? 'Convalidata' : mission.status === 'claimed' ? 'In attesa del VAR' : mission.status === 'rejected' ? 'Rifiutata, puoi riprovare' : 'Solo tu puoi vederla'}</span>{game.state !== 'active' && ['assigned', 'rejected'].includes(mission.status) && <p className="mission-not-ready">Potrai segnalarla quando inizierà la prova o la partita.</p>}{game.state === 'active' && ['assigned', 'rejected'].includes(mission.status) && <form className="mission-claim-form" onSubmit={(event) => {
              event.preventDefault()
              const note = String(new FormData(event.currentTarget).get('note') ?? '')
              void run(async () => {
                const result = await supabase.rpc('claim_mission', { p_assignment_id: mission.id, p_note: note })
                if (result.error) throw result.error
              }, 'Missione inviata al VAR.')
            }}><label>Come ci sei riuscito? <small>Facoltativo, lo legge il VAR.</small><textarea name="note" maxLength={1000} rows={2} placeholder="Racconta in breve l’episodio" /></label><button className="mission-claim" type="submit" disabled={busy}>Ho completato la missione · Invia al VAR</button></form>}</div><strong>+{mission.points}</strong></article>) : <p className="empty-card">Il VAR non ti ha ancora assegnato le missioni segrete. Quando arriveranno, le troverai qui con il pulsante per dichiararle completate.</p>}</div>
        <div className="action-grid"><article className="action-card jolly"><Ticket size={26} /><span className="eyebrow">SALVACONDOTTO</span><h3>Il tuo Jolly</h3><p>{jollyExpired ? 'Scaduto.' : availableJokers.length ? `${availableJokers.length} disponibile${availableJokers.length > 1 ? 'i' : ''}. Annulla un malus.` : 'Già utilizzato.'}{game.jolly_expires_at && !jollyExpired ? ` Scade il ${new Date(game.jolly_expires_at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.` : ''}</p><span>{jollyExpired ? 'SCADUTO' : availableJokers.length ? 'PRONTO' : 'CONSUMATO'}</span></article><button className="action-card call-var" type="button" onClick={() => setScreen('var')}><Flag size={26} /><span className="eyebrow">HAI VISTO QUALCOSA?</span><h3>Chiama il VAR</h3><p>Infama un invitato con stile.</p><span>SEGNALA <ChevronRight size={15} /></span></button></div>
        <button className="wheel-launch" type="button" onClick={() => { setWheelResult(null); setScreen('ruota'); window.scrollTo({ top: 0, behavior: 'instant' }) }}><span>🎰</span><div><strong>Ruota della Sfortuna</strong><small>{!game.wheel_enabled ? 'Anteprima · Il VAR la attiverà a sorpresa' : wheelRemaining ? `${wheelRemaining} giro/i disponibili` : 'Attiva · In attesa di un giro dal VAR'}</small></div><ChevronRight size={20} /></button>
        {availableJokers.length > 0 && cancellableMalus.length > 0 && <section className="simple-card"><h2>Usa un Jolly</h2><p>Scegli il malus da annullare. L’azione è definitiva.{jollyExpired ? ' Il Jolly è scaduto.' : ''}</p>{cancellableMalus.map((entry) => <button className="list-action" type="button" key={entry.id} disabled={busy || game.state !== 'active' || jollyExpired} onClick={() => { if (window.confirm(`Annullare “${scoreDescription(entry)}” (${entry.delta} punti)?`)) void run(async () => { const result = await supabase.rpc('use_jolly', { p_score_entry_id: entry.id }); if (result.error) throw result.error }, 'Jolly giocato!') }}><span><strong>{scoreDescription(entry)}</strong><small>{entry.delta} punti · {new Date(entry.created_at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small></span><Ticket size={18} /></button>)}</section>}
        <button className="text-button" type="button" onClick={() => setFormMode('junior')}>+ Aggiungi un profilo junior con il suo codice</button>
      </>}
      {screen === 'profilo' && activePlayer && <section className="screen-page profile-page" key={activePlayer.id}>
        <span className="eyebrow">IL TUO PERSONAGGIO</span><h1>Il tuo<br />profilo<span>.</span></h1>
        <p>Puoi cambiare nome, festività e foto quando vuoi. I punti e le missioni restano sullo stesso profilo.</p>
        {ownedIds.length > 1 && <div className="profile-switch"><label htmlFor="edit-profile-select">Modifica</label><select id="edit-profile-select" value={activeId} onChange={(event) => setActiveId(event.target.value)}>{players.filter((player) => ownedIds.includes(player.id)).map((player) => <option value={player.id} key={player.id}>{player.nickname} · {player.division}</option>)}</select></div>}
        <div className="profile-preview"><Avatar player={activePlayer} photo={photos[activePlayer.id]} /><div><strong>{activePlayer.nickname}</strong><span>{activePlayer.holiday} · {activePlayer.division === 'junior' ? 'Classifica junior' : 'Classifica adulti'}</span></div></div>
        <form className="profile-form" key={`${activePlayer.id}:${activePlayer.nickname}:${activePlayer.holiday}:${activePlayer.photo_path ?? ''}`} onSubmit={(event) => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          const nextName = String(values.get('nickname') ?? '').trim()
          const nextHoliday = String(values.get('holiday') ?? '').trim()
          const chosenFile = values.get('photo')
          if (['natale', 'christmas', 'xmas'].includes(nextHoliday.toLocaleLowerCase('it-IT'))) { setError('Scegli una festività diversa dal Natale.'); return }
          void run(async () => {
            const result = await supabase.from('players').update({ nickname: nextName, holiday: nextHoliday }).eq('id', activePlayer.id)
            if (result.error) throw result.error
            if (chosenFile instanceof File && chosenFile.size > 0) await uploadProfilePhoto(game.id, activePlayer.id, chosenFile)
          }, 'Profilo aggiornato!')
        }}>
          <label htmlFor="profile-name">Nome o nickname</label><input id="profile-name" name="nickname" defaultValue={activePlayer.nickname} minLength={1} maxLength={32} required />
          <label htmlFor="profile-holiday">Festività rappresentata</label><input id="profile-holiday" name="holiday" defaultValue={activePlayer.holiday} minLength={2} maxLength={50} required />
          <label htmlFor="profile-photo">Nuova foto <small>facoltativa</small></label><input id="profile-photo" name="photo" type="file" accept="image/*" />
          <p>La foto attuale resta visibile finché non ne scegli un’altra.</p>
          <button className="primary-button" type="submit" disabled={busy}>Salva le modifiche</button>
        </form>
        <section className="simple-card sound-settings"><h2>Effetti della festa</h2><label><input type="checkbox" checked={soundEnabled} onChange={(event) => changeSound(event.target.checked)} /> Suoni attivi</label><p>Un breve suono per punti, avvisi e Ruota. Puoi disattivarlo quando vuoi.</p></section>
        <button className="outfit-cta" type="button" onClick={() => openOutfit()}><span>👗</span><div><strong>Checklist dell’outfit</strong><small>{activeOutfitClaim?.status === 'approved' ? `${pointsText(approvedOutfitPoints)} punti convalidati` : 'Dichiara gli elementi e vedi il totale provvisorio'}</small></div><ChevronRight size={20} /></button>
        <button className="text-button" type="button" disabled={busy} onClick={() => void run(async () => {
          const result = await supabase.auth.signOut()
          if (result.error) throw result.error
          setScreen('gioca'); setCode(''); setEntryMode('login')
        }, 'Sei uscita o uscito. Puoi rientrare con il tuo codice personale.')}>Esci e accedi con un altro codice</button>
      </section>}
      {screen === 'outfit' && activePlayer && <section className="screen-page outfit-page">
        <button className="text-button" type="button" onClick={() => setScreen('gioca')}>← Torna alla partita</button>
        <span className="eyebrow">PRIMA IMPRESSIONE</span><h1>Il tuo<br />outfit<span>.</span></h1>
        <p>Seleziona ciò che indossi. Il totale si calcola da solo, ma entra in classifica soltanto dopo il controllo del VAR. La foto profilo aiuta a verificare; per dettagli non visibili il VAR può chiederti una conferma dal vivo.</p>
        {ownedIds.length > 1 && <div className="profile-switch"><label htmlFor="outfit-profile-select">Profilo</label><select id="outfit-profile-select" value={activeId} onChange={(event) => {
          const nextId = event.target.value
          setActiveId(nextId)
          setOutfitSelection(outfitClaims.find((claim) => claim.player_id === nextId)?.declared_rule_ids ?? [])
        }}>{players.filter((player) => ownedIds.includes(player.id)).map((player) => <option value={player.id} key={player.id}>{player.nickname} · {player.division}</option>)}</select></div>}
        <div className="profile-preview"><Avatar player={activePlayer} photo={photos[activePlayer.id]} /><div><strong>{activePlayer.nickname}</strong><span>{activePlayer.holiday} · {activePlayer.division === 'junior' ? 'Junior' : 'Adulti'}</span></div></div>
        {activeOutfitClaim?.status === 'approved' ? <section className="simple-card"><h2>Outfit convalidato</h2><p>Il VAR ha confermato questi elementi. I punti sono già nella tua classifica.</p>{activeOutfitClaim.approved_rule_ids.map((ruleId) => {
          const rule = rules.find((item) => item.id === ruleId)
          const entry = scores.find((item) => item.player_id === activeId && item.source_type === 'outfit' && item.source_id === ruleId)
          return <p key={ruleId}>{rule?.title ?? 'Elemento outfit'} · {pointsText(entry?.delta ?? 0)} punti</p>
        })}<div className="outfit-total">Totale iniziale <strong>{pointsText(approvedOutfitPoints)} pt</strong></div></section> : <form className="outfit-form" onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            const result = await supabase.rpc('submit_outfit_claim', { p_player_id: activePlayer.id, p_rule_ids: outfitSelection })
            if (result.error) throw result.error
          }, 'Outfit inviato al VAR. Il totale è ancora provvisorio.')
        }}>
          {activeOutfitClaim?.status === 'pending' && <p className="outfit-pending">In attesa del VAR. Puoi correggere le scelte finché non vengono convalidate.</p>}
          {activeOutfitClaim?.status === 'rejected' && <p className="outfit-pending">Il VAR ti chiede di rivedere la checklist e inviarla di nuovo.</p>}
          <h2>Cosa indossi?</h2>
          {outfitRules.length ? outfitRules.map((rule) => <label className="outfit-choice" key={rule.id}><input type="checkbox" checked={outfitSelection.includes(rule.id)} onChange={() => setOutfitSelection((previous) => previous.includes(rule.id) ? previous.filter((id) => id !== rule.id) : [...previous, rule.id])} /><span>{rule.title}</span><b className={rule.points < 0 ? 'negative' : ''}>{pointsText(rule.points)}</b></label>) : <p>Nessun elemento disponibile per questa classifica.</p>}
          <div className="outfit-total">Totale provvisorio <strong>{pointsText(provisionalOutfitPoints)} pt</strong></div>
          <button className="primary-button" type="submit" disabled={busy || game.state === 'finished' || !outfitRules.length}>Invia la checklist al VAR</button>
        </form>}
      </section>}
      {screen === 'ruota' && <section className="screen-page wheel-page">
        <button className="text-button" type="button" onClick={() => setScreen('gioca')}>← Torna alla partita</button>
        <span className="eyebrow">IL CASO NON PERDONA</span><h1>Ruota della<br />Sfortuna<span>.</span></h1>
        <p>{game.state === 'setup' ? 'Questa è un’anteprima. La Ruota si può girare solo durante la partita, quando il VAR la attiva e assegna un giro.' : !game.wheel_enabled ? 'La Ruota è temporaneamente chiusa. Il VAR la attiverà a sorpresa.' : totalWheelWeight < 1 ? 'Il VAR sta preparando i risultati della Ruota.' : wheelRemaining < 1 ? 'La Ruota è attiva. Attendi che il VAR ti assegni un giro.' : 'Il risultato è estratto dal server. Buona fortuna!'}</p>
        <details className="simple-card wheel-help"><summary>Come funziona?</summary><p>Il VAR attiva la Ruota e ti assegna un giro. Premi <strong>Gira la Ruota</strong>: il risultato è casuale e il giro viene consumato. Punti, Jolly, missioni e giri extra si applicano subito. Se esce una sfida, completala e premi <strong>Ho completato la sfida</strong>: i punti arrivano dopo il controllo del VAR.</p></details>
        <div className="wheel-stage">
          <div className="wheel-pointer" aria-hidden="true">▼</div>
          <div className="wheel-disk" style={{ background: wheelSegments.length ? wheelGradient : '#d8c8e7', transform: `rotate(${wheelRotation}deg)` }} aria-hidden="true">
            {wheelSegments.map((segment) => <span className="wheel-wedge-label" key={segment.id} style={{ transform: `translate(-50%, -50%) rotate(${(segment.start + segment.end) / 2}deg) translateY(-112px) rotate(${-(segment.start + segment.end) / 2}deg)` }}>{segment.action === 'points' || segment.action === 'challenge' ? pointsText(segment.points) : segment.action === 'jolly' ? '🃏' : segment.action === 'mission' ? '🔒' : segment.action === 'extra_spin' ? '↻' : '✓'}</span>)}
          </div>
          <span className="wheel-hub" aria-hidden="true">✦</span>
        </div>
        <div className="wheel-controls"><strong>{wheelRemaining} giro/i disponibili</strong><button className="primary-button" type="button" disabled={busy || wheelSpinning || game.state !== 'active' || !game.wheel_enabled || totalWheelWeight < 1 || wheelRemaining < 1} onClick={() => void spinWheel()}>{wheelSpinning ? 'La Ruota gira…' : 'Gira la Ruota'}</button><label><input type="checkbox" checked={soundEnabled} onChange={(event) => changeSound(event.target.checked)} /> Effetti sonori</label></div>
        {displayedWheelResult && <div className="wheel-result" role="status"><span>🎰 RISULTATO</span><h2>{displayedWheelResult.title}</h2><p>{displayedWheelResult.status === 'offered' ? 'Completa la sfida, poi inviala al VAR qui sotto.' : displayedWheelResult.status === 'pending' ? 'Sfida inviata: attendi il VAR.' : displayedWheelResult.status === 'rejected' ? 'Sfida non convalidata.' : displayedWheelResult.action === 'challenge' && displayedWheelResult.status === 'approved' ? `${pointsText(displayedWheelResult.points)} punti convalidati.` : displayedWheelResult.points ? `${pointsText(displayedWheelResult.points)} punti applicati.` : 'Risultato registrato nello storico.'}</p></div>}
        {visibleWheelSpins.some((spin) => spin.player_id === activeId && spin.status === 'offered') && <section className="simple-card"><h2>Le tue sfide da completare</h2>{visibleWheelSpins.filter((spin) => spin.player_id === activeId && spin.status === 'offered').map((spin) => <form className="wheel-claim-form" key={spin.id} onSubmit={(event) => {
          event.preventDefault()
          const note = String(new FormData(event.currentTarget).get('note') ?? '')
          void run(async () => {
            const result = await supabase.rpc('claim_wheel_challenge', { p_spin_id: spin.id, p_note: note || null })
            if (result.error) throw result.error
          }, 'Sfida inviata al VAR.')
        }}><strong>{spin.title} · {pointsText(spin.points)} pt</strong><label>Come ci sei riuscito? <small>Facoltativo</small><textarea name="note" rows={2} maxLength={500} placeholder="Racconta in breve l’episodio" /></label><button type="submit" disabled={busy || game.state !== 'active'}>Ho completato la sfida</button></form>)}</section>}
        <section className="simple-card"><h2>Ultimi giri</h2>{visibleWheelSpins.filter((spin) => spin.player_id === activeId).slice(0, 5).map((spin) => <p key={spin.id}>{spin.title} · {spin.status === 'offered' ? 'Da completare' : spin.status === 'pending' ? 'In attesa del VAR' : spin.status === 'rejected' ? 'Non superata' : spin.status === 'approved' ? 'Convalidata' : 'Registrata'}</p>)}{!visibleWheelSpins.some((spin) => spin.player_id === activeId) && <p>Nessun giro ancora.</p>}</section>
      </section>}
      {screen === 'lampo' && <section className="screen-page flash-page">
        <button className="text-button" type="button" onClick={() => setScreen('gioca')}>← Torna alla partita</button>
        <span className="eyebrow">NON C’È TEMPO DA PERDERE</span><h1>Bonus<br />Lampo<span>.</span></h1>
        <p>La scadenza è controllata dal server. Invia la tua prova prima che il timer arrivi a zero.</p>
        {activeFlashes.length > 1 && <div className="flash-tabs">{activeFlashes.map((challenge) => <button className={selectedFlash?.id === challenge.id ? 'active' : ''} type="button" key={challenge.id} onClick={() => { setSelectedFlashId(challenge.id); setFlashGroupIds([]) }}>{challenge.title}</button>)}</div>}
        {selectedFlash ? <section className="flash-card"><span className="flash-tag">⚡ SFIDA ATTIVA</span><strong className="flash-timer" aria-live="off">{flashTimeText(selectedFlash)}</strong><h2>{selectedFlash.title}</h2><p>{selectedFlash.description}</p><div className="flash-meta"><span>+{selectedFlash.points} punti</span><span>{selectedFlash.max_winners} vincitore/i</span><span>{selectedFlash.group_mode ? 'In gruppo' : 'Individuale'}</span></div>
          {flashMembers.some((member) => member.challenge_id === selectedFlash.id && member.player_id === activeId) ? <p className="flash-sent">Partecipazione già inviata al VAR.</p> : <form className="flash-claim-form" onSubmit={(event) => { event.preventDefault(); if (!activePlayer) return; void run(async () => {
            const result = await supabase.rpc('claim_flash', { p_challenge_id: selectedFlash.id, p_captain_player_id: activePlayer.id, p_member_ids: selectedFlash.group_mode ? [activePlayer.id, ...flashGroupIds] : [activePlayer.id], p_note: flashNote || null })
            if (result.error) throw result.error
            setFlashNote(''); setFlashGroupIds([])
          }, 'Partecipazione inviata al VAR.') }}>
            {selectedFlash.group_mode && <fieldset><legend>Scegli da 1 a 4 compagni</legend>{players.filter((player) => player.id !== activeId).map((player) => <label key={player.id}><input type="checkbox" checked={flashGroupIds.includes(player.id)} onChange={(event) => setFlashGroupIds((current) => event.target.checked ? [...current, player.id] : current.filter((id) => id !== player.id))} />{player.nickname}</label>)}</fieldset>}
            <label htmlFor="flash-note">Come hai completato la sfida? <small>Facoltativo</small></label><textarea id="flash-note" value={flashNote} onChange={(event) => setFlashNote(event.target.value)} maxLength={1000} rows={3} placeholder="Racconta cosa è successo al VAR" />
            <button className="primary-button" type="submit" disabled={busy || (selectedFlash.group_mode && flashGroupIds.length < 1)}>Invia al VAR</button>
          </form>}
        </section> : <p className="empty-card">Nessun Bonus Lampo attivo in questo momento. Tieni d’occhio la dashboard.</p>}
        {flashClaims.filter((claim) => claim.captain_player_id === activeId).length > 0 && <section className="simple-card"><h2>Le tue richieste</h2>{flashClaims.filter((claim) => claim.captain_player_id === activeId).map((claim) => <p key={claim.id}>{flashChallenges.find((challenge) => challenge.id === claim.challenge_id)?.title} · {claim.status === 'pending' ? 'In attesa' : claim.status === 'approved' ? 'Approvata' : 'Rifiutata'}</p>)}</section>}
      </section>}
      {screen === 'vota' && <section className="screen-page vote-page">
        <button className="text-button" type="button" onClick={() => setScreen('gioca')}>← Torna alla partita</button>
        <span className="eyebrow">IL VERDETTO DEGLI INVITATI</span><h1>Premi<br />speciali<span>.</span></h1>
        <p>Un voto per categoria. Nessuno può votare se stesso o un profilo junior che gestisce. Ogni premio aggiunge i punti indicati alla classifica quando il VAR svela i risultati.</p>
        {game.voting_state === 'not_started' && <p className="empty-card">Le votazioni non sono ancora aperte.</p>}
        {game.voting_state === 'closed' && <p className="empty-card">Votazioni chiuse. I risultati restano segreti fino alla rivelazione.</p>}
        {game.voting_state === 'open' && activePlayer?.division === 'junior' && <p className="empty-card">Passa al tuo profilo adulto per votare.</p>}
        {game.voting_state === 'open' && voteCategories.filter((category) => category.active).map((category) => {
          const voted = myVotes.some((status) => status.category_id === category.id && status.voted)
          const candidates = players.filter((player) => (category.division === 'tutti' || player.division === category.division) && !ownedIds.includes(player.id))
          return <form className="vote-category" key={category.id} onSubmit={(event) => { event.preventDefault(); if (!activePlayer) return; void run(async () => {
            const result = await supabase.rpc('cast_vote', { p_category_id: category.id, p_voter_player_id: activePlayer.id, p_target_player_id: voteSelections[category.id] })
            if (result.error) throw result.error
          }, 'Voto registrato in modo anonimo.') }}>
            <h2>{category.title}</h2><p>{category.division === 'junior' ? 'Candidati junior' : 'Candidati adulti'} · +{category.points_for_winner} punti al vincitore</p>
            {voted ? <strong className="vote-done">✓ Hai votato</strong> : <><select aria-label={`Vota per ${category.title}`} value={voteSelections[category.id] ?? ''} onChange={(event) => setVoteSelections((current) => ({ ...current, [category.id]: event.target.value }))} disabled={activePlayer?.division !== 'adulti'} required><option value="">Scegli un partecipante</option>{candidates.map((player) => <option value={player.id} key={player.id}>{player.nickname} · {player.holiday}</option>)}</select><button className="primary-button" type="submit" disabled={busy || activePlayer?.division !== 'adulti' || !voteSelections[category.id]}>Conferma voto</button></>}
          </form>
        })}
        {game.voting_state === 'revealed' && voteCategories.filter((category) => category.active).map((category) => {
          const results = voteResults.filter((result) => result.category_id === category.id).sort((a, b) => b.votes_count - a.votes_count)
          const top = results[0]?.votes_count ?? 0
          const winners = results.filter((result) => result.votes_count === top)
          return <article className="vote-category" key={category.id}><span className="vote-crown">🏆</span><h2>{category.title}</h2>{results.length ? <><strong>{winners.map((result) => players.find((player) => player.id === result.target_player_id)?.nickname).join(' e ')} · {top} voti · +{category.points_for_winner} punti ciascuno</strong><p>{results.filter((result) => result.votes_count < top).map((result) => `${players.find((player) => player.id === result.target_player_id)?.nickname}: ${result.votes_count}`).join(' · ')}</p></> : <p>Nessun voto.</p>}</article>
        })}
      </section>}
      {screen === 'finale' && game.presentation_active && <section className="final-page">
        <div className="final-top"><button className="text-button" type="button" onClick={() => { resetChampionReveal(); if (tvMode) void toggleTvMode(); setScreen('gioca') }}>← Torna alla partita</button><label className="final-sound"><input type="checkbox" checked={soundEnabled} onChange={(event) => changeSound(event.target.checked)} /> Suoni</label><button className="tv-button" type="button" onClick={() => void toggleTvMode()}>{tvMode ? 'Esci da TV' : '⛶ Modalità TV'}</button></div>
        <span className="eyebrow">FANTAVIGILIA 2026 · GRAN FINALE</span>
        {finalStage === 0 && <div className="final-stage final-intro"><span className="final-emoji">🎉</span><h1>Che serata<br /><em>assurda.</em></h1><p>Tutte le feste hanno dato spettacolo. Prima del verdetto, riviviamo i momenti migliori.</p><div className="final-highlights">{feed.filter((event) => ['report', 'wheel', 'flash', 'jolly'].includes(event.kind)).slice(0, 5).map((event) => <p key={event.id}>✦ {event.message}</p>)}</div></div>}
        {finalStage === 1 && <div className="final-stage"><span className="final-emoji">🕵️</span><h1>I segreti<br /><em>svelati.</em></h1>{secretAwards.length ? secretAwards.map((award) => <article className="final-row" key={award.id}><strong>{players.find((player) => player.id === award.player_id)?.nickname}</strong><span>{secretRules.find((rule) => rule.id === award.rule_id)?.title} · {pointsText(secretRules.find((rule) => rule.id === award.rule_id)?.points ?? 0)} pt</span></article>) : <p>Nessun bonus segreto assegnato.</p>}</div>}
        {finalStage === 2 && <div className="final-stage"><span className="final-emoji">🔒</span><h1>Missioni<br /><em>impossibili.</em></h1>{missions.filter((mission) => mission.status === 'approved').length ? missions.filter((mission) => mission.status === 'approved').map((mission) => <article className="final-row" key={mission.id}><strong>{players.find((player) => player.id === mission.player_id)?.nickname}</strong><span>{mission.title} · +{mission.points} pt</span></article>) : <p>Nessuna missione convalidata.</p>}</div>}
        {finalStage === 3 && <div className="final-stage"><span className="final-emoji">🏆</span><h1>Premi<br /><em>speciali.</em></h1><p>Le votazioni hanno assegnato questi premi e i relativi punti.</p><div className="final-awards">{voteCategories.filter((category) => category.active).map((category) => {
          const results = voteResults.filter((result) => result.category_id === category.id).sort((a, b) => b.votes_count - a.votes_count)
          const top = results[0]?.votes_count ?? 0
          const winners = results.filter((result) => result.votes_count === top).map((result) => players.find((player) => player.id === result.target_player_id)).filter((player): player is Player => Boolean(player))
          return <article className="final-award" key={category.id}><span className="final-award-symbol" aria-hidden="true">✦</span><h2>{category.title}</h2>{winners.length ? <><div className="final-award-winners">{winners.map((player) => <div className="final-award-winner" key={player.id}><Avatar player={player} photo={photos[player.id]} /><strong>{player.nickname}</strong></div>)}</div><p>{top} {top === 1 ? 'voto' : 'voti'} · +{category.points_for_winner} pt {winners.length > 1 ? 'a testa' : ''}</p></> : <p>Nessun voto</p>}</article>
        })}</div></div>}
        {finalStage === 4 && <div className="final-stage"><span className="final-emoji">🥇</span><h1>Il podio<br /><em>finale.</em></h1><h2>Adulti</h2><FinalPodium contenders={rankings.adulti.slice(0, 3)} photos={photos} totals={rankings.totals} hideWinner /><h2>Junior</h2><FinalPodium contenders={rankings.junior.slice(0, 3)} photos={photos} totals={rankings.totals} /><p className="final-podium-hint">Il primo posto adulti si scopre girando la carta.</p></div>}
        {finalStage === 5 && <div className="final-stage champion-stage">{championRevealed && <div className="confetti" aria-hidden="true">{Array.from({ length: 28 }, (_, index) => <i key={index} style={{ left: `${(index * 37) % 100}%`, animationDelay: `${(index % 9) * .17}s`, background: ['#ffdf46','#ed3b96','#ff8b38','#8f60e7'][index % 4] }} />)}</div>}<span className="final-emoji" aria-hidden="true">👑</span><h1 aria-live="polite">{winnerNameVisible ? <>Il vincitore è<br /><em>{champion?.nickname ?? 'la festa'}!</em></> : <>È il momento<br /><em>del verdetto.</em></>}</h1><div className={`winner-card ${championRevealed ? 'winner-card--flipped' : ''}`}><div className="winner-card-inner"><div className="winner-card-back" aria-hidden={championRevealed}><span className="winner-card-spark" aria-hidden="true">✳</span><strong>FantaVigilia</strong><span>LA CARTA FINALE</span><b aria-hidden="true">?</b><small>Tutte le feste tranne Natale</small></div><div className="winner-card-front" aria-hidden={!championRevealed}>{championRevealed && <><span className="winner-card-edition">CAMPIONE · 2026</span>{champion && <><Avatar player={champion} photo={photos[champion.id]} /><strong>{champion.nickname}</strong><span>{champion.holiday}</span><b>{rankings.totals.get(champion.id) ?? 0} PUNTI</b></>}<small>👑 FANTAVIGILIA</small></>}</div></div></div>{!championRevealed ? <button className="winner-reveal" type="button" onClick={revealChampion}>✦ Svela vincitore</button> : winnerNameVisible ? <button className="winner-reveal winner-replay" type="button" onClick={resetChampionReveal}>Rivedi la rivelazione</button> : <span className="winner-reveal-wait" role="status">La carta si gira…</span>}<small>FantaVigilia · Tutte le feste tranne Natale</small></div>}
        <div className="final-controls"><button type="button" disabled={finalStage === 0} onClick={() => { if (finalStage === 5) resetChampionReveal(); setFinalStage((stage) => stage - 1) }}>Indietro</button><span>{finalStage + 1} / 6</span><button type="button" disabled={finalStage === 5} onClick={() => { if (finalStage === 4) resetChampionReveal(); setFinalStage((stage) => stage + 1) }}>Avanti →</button></div>
      </section>}
      {screen === 'classifica' && <section className="screen-page leaderboard-page">
        <div className="leaderboard-top"><div><span className="eyebrow">LA LOTTA PER IL PODIO</span><h1>Classifiche<span>.</span></h1></div><button className="tv-button" type="button" onClick={() => void toggleTvMode()}>{tvMode ? 'Esci da TV' : '⛶ Modalità TV'}</button></div>
        <p>Adulti e junior giocano in due classifiche separate.</p>
        <div className="division-switch" role="group" aria-label="Tipo di classifica"><button className={division === 'adulti' ? 'active' : ''} type="button" onClick={() => setDivision('adulti')}>Adulti</button><button className={division === 'junior' ? 'active' : ''} type="button" onClick={() => setDivision('junior')}>Junior</button></div>
        {(game.presentation_active && !winnerNameVisible) || (game.leaderboard_hidden && (!isAdmin || tvMode)) ? <p className="empty-card">La classifica sarà svelata con la carta del vincitore. Suspense!</p> : <>
          {board.length > 0 && <div className={`podium podium-count-${Math.min(board.length, 3)}`} aria-label="Podio">
            {[1, 0, 2].filter((index) => board[index]).map((index) => <div className={`podium-place podium-place-${index + 1}`} key={board[index].id}>
              <span>{['🥇', '🥈', '🥉'][index]}</span><Avatar player={board[index]} photo={photos[board[index].id]} /><strong>{board[index].nickname}</strong><small>{board[index].holiday}</small><b>{rankings.totals.get(board[index].id) ?? 0} pt</b>
            </div>)}
          </div>}
          <div className="leader-list">{board.map((p, index) => <div className="leader-row" key={p.id}><span>{index + 1}</span><Avatar player={p} photo={photos[p.id]} /><div><strong>{p.nickname}</strong><small>{p.holiday}</small></div><strong>{rankings.totals.get(p.id) ?? 0} <small>pt</small></strong><span className={`rank-shift ${rankMovement.get(p.id) ? rankMovement.get(p.id)! > 0 ? 'up' : 'down' : ''}`} aria-label={rankMovement.get(p.id) ? `${Math.abs(rankMovement.get(p.id)!)} posizioni ${rankMovement.get(p.id)! > 0 ? 'in salita' : 'in discesa'}` : 'Posizione invariata'}>{rankMovement.get(p.id) ? rankMovement.get(p.id)! > 0 ? '↑' : '↓' : '·'}</span></div>)}</div>
        </>}
      </section>}
      {screen === 'notifiche' && <section className="screen-page notifications-page"><span className="eyebrow">SE SUCCEDE QUALCOSA, LO SAI</span><h1>Notifiche<span>.</span></h1><p>Gli avvisi arrivano qui in tempo reale mentre l’app è aperta. Se la chiudi, li ritrovi quando torni.</p>
        {unreadNotifications > 0 && <button className="mark-read-button" type="button" disabled={busy} onClick={() => void run(async () => {
          const result = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('game_id', game.id).is('read_at', null)
          if (result.error) throw result.error
        }, 'Tutte le notifiche sono state lette.')}>Segna tutte come lette ({unreadNotifications})</button>}
        <div className="notifications-list">{notifications.length ? notifications.map((item) => <button className={`notification-item ${item.read_at ? '' : 'unread'}`} type="button" key={item.id} disabled={busy} onClick={() => void run(async () => {
          if (!item.read_at) {
            const result = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', item.id)
            if (result.error) throw result.error
          }
          setScreen(item.screen === 'admin' && isAdmin ? 'verifiche' : item.screen)
          window.scrollTo({ top: 0, behavior: 'smooth' })
        })}><span className="notification-emoji">{notificationEmoji(item.kind)}</span><span className="notification-copy"><small>{new Date(item.created_at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small><strong>{item.message}</strong></span><ChevronRight size={17} /></button>) : <p className="empty-card">Nessuna notifica per ora. La festa deve ancora scaldarsi.</p>}</div>
      </section>}
      {screen === 'feed' && <section className="screen-page"><span className="eyebrow">NESSUNO È AL SICURO</span><h1>Feed della<br />vergogna<span>.</span></h1><p>Eventi del gioco e messaggi degli invitati.</p>
        {game.whatsapp_group_url && <a className="whatsapp-group-link" href={game.whatsapp_group_url} target="_blank" rel="noopener noreferrer">💬 Apri il gruppo WhatsApp <ChevronRight size={18} /></a>}
        {activePlayer && <form className="feed-compose simple-card" onSubmit={(event) => { event.preventDefault(); void run(async () => {
          const result = await supabase.rpc('post_feed_message', { p_player_id: activeId, p_message: feedDraft })
          if (result.error) throw result.error
          setFeedDraft('')
        }, 'Messaggio pubblicato nel feed.') }}>
          <label htmlFor="feed-message">Scrivi nel feed come {activePlayer.nickname}</label>
          <textarea id="feed-message" value={feedDraft} onChange={(event) => setFeedDraft(event.target.value)} maxLength={280} minLength={2} placeholder="Racconta un momento della festa…" required />
          <button className="primary-button" type="submit" disabled={busy || feedDraft.trim().length < 2}>Pubblica</button>
        </form>}
        <p className="feed-share-help">📲 Per avvisare il gruppo, tocca “Condividi su WhatsApp” e scegli il gruppo della festa.</p>
        <div className="feed-list">{feed.length ? feed.map((event) => {
          const author = players.find((player) => player.id === event.author_player_id)
          return <article key={event.id}><span className={`feed-chip ${event.kind === 'jolly' ? 'drama' : 'good'}`}>{event.kind === 'player' ? '💬' : event.kind === 'jolly' ? '🃏' : '★'}</span><div>
            <small>{new Date(event.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}{author ? ` · ${author.nickname}` : ''}{event.visibility === 'hidden' ? ' · Nascosto' : ''}</small>
            <h2>{event.message}</h2>
            {event.visibility === 'public' && <div className="feed-actions"><button type="button" onClick={() => void shareFeedEvent(author ? `${author.nickname}: ${event.message}` : event.message)}>Condividi su WhatsApp</button>{isAdmin && event.kind === 'player' && <button type="button" disabled={busy} onClick={() => void run(async () => {
              const result = await supabase.rpc('hide_feed_message', { p_event_id: event.id })
              if (result.error) throw result.error
            }, 'Messaggio nascosto agli invitati.')}>Nascondi</button>}</div>}
          </div></article>
        }) : <p className="empty-card">La vergogna non ha ancora lasciato tracce.</p>}</div>
      </section>}
      {screen === 'var' && <section className="screen-page">
        <span className="eyebrow">VEDI, SEGNALA, SORRIDI</span><h1>Chiama<br />il VAR<span>.</span></h1>
        <p>Una segnalazione per episodio. Il VAR decide e aggiorna i punti.</p>
        <form className="var-form" onSubmit={(event) => {
          event.preventDefault()
          if (!activePlayer) return
          const form = event.currentTarget
          void run(async () => {
            let evidencePath: string | null = null
            try {
              if (reportPhotoFile) evidencePath = await uploadReportEvidence(game.id, activePlayer.id, reportPhotoFile)
              const result = await supabase.rpc('submit_report', {
                p_reporter_player_id: activePlayer.id, p_target_player_id: targetId,
                p_rule_id: ruleId, p_note: reportNote || null, p_evidence_path: evidencePath,
              })
              if (result.error) throw result.error
            } catch (error) {
              if (evidencePath) await supabase.storage.from('report-evidence').remove([evidencePath])
              throw error
            }
            setTargetId(''); setRuleId(''); setReportNote(''); setReportPhotoFile(null); form.reset()
          }, 'Segnalazione inviata al VAR.')
        }}>
          <label htmlFor="target">Chi hai beccato?</label>
          <select id="target" value={targetId} onChange={(event) => {
            const nextId = event.target.value
            const nextTarget = players.find((player) => player.id === nextId)
            setTargetId(nextId)
            if (selectedRule && nextTarget && !['tutti', nextTarget.division].includes(selectedRule.applies_to)) setRuleId('')
          }} required><option value="">Seleziona un invitato</option>{players.filter((player) => !ownedIds.includes(player.id)).map((player) => <option value={player.id} key={player.id}>{player.nickname} · {player.division}</option>)}</select>
          <label htmlFor="rule">Bonus o malus da segnalare</label>
          <p className="report-rule-help">Apri il menu per vedere tutte le regole e i relativi punti. Le voci non valide per l’invitato scelto restano visibili ma non selezionabili.</p>
          <select id="rule" value={ruleId} onChange={(event) => setRuleId(event.target.value)} required><option value="">Scegli dall’elenco completo</option>{reportCategories.map((category) => {
            const categoryRules = reportRules.filter((rule) => rule.category === category.id)
            return categoryRules.length ? <optgroup label={category.label} key={category.id}>{categoryRules.map((rule) => <option value={rule.id} key={rule.id} disabled={Boolean(target && !['tutti', target.division].includes(rule.applies_to))}>{pointsText(rule.points)} pt · {rule.title}</option>)}</optgroup> : null
          })}</select>
          {selectedRule && <div className="report-score-preview" aria-live="polite"><strong>{selectedRule.points > 0 ? 'Bonus' : 'Malus'}: {pointsText(selectedRule.points)} punti {target ? `a ${target.nickname}` : 'al partecipante segnalato'}</strong><span>Se il VAR conferma, tu ricevi +3 punti. Nessun punto cambia prima della convalida.</span></div>}
          <label htmlFor="note">Raccontaci di più <small>facoltativo</small></label><textarea id="note" value={reportNote} onChange={(e) => setReportNote(e.target.value)} maxLength={1000} rows={3} placeholder="Dove e quando è successo?" />
          <label htmlFor="report-photo">Foto dell’episodio <small>facoltativa, visibile a te e al VAR</small></label><input id="report-photo" type="file" accept="image/*" onChange={(event) => setReportPhotoFile(event.target.files?.[0] ?? null)} />
          <button className="primary-button" disabled={busy || game.state !== 'active' || activePlayer?.division === 'junior'} type="submit"><Flag size={18} /> {game.state !== 'active' ? 'Disponibile a partita attiva' : activePlayer?.division === 'junior' ? 'Passa al profilo adulto' : 'Invia al VAR'}</button>
        </form>
        {reports.filter((report) => report.reporter_player_id === activeId).length > 0 && <section className="simple-card"><h2>Le tue segnalazioni</h2>{reports.filter((report) => report.reporter_player_id === activeId).slice(0, 8).map((report) => <p key={report.id}>{players.find((player) => player.id === report.target_player_id)?.nickname} · {rules.find((rule) => rule.id === report.rule_id)?.title} · {report.status === 'pending' ? 'In attesa' : report.status === 'approved' ? 'Approvata' : report.status === 'overturned' ? 'Annullata dopo contestazione' : report.rejection_kind === 'false' ? 'Falsa · −5' : 'Non confermata'}{report.review_note ? ` · ${report.review_note}` : ''}</p>)}</section>}
        {reports.some((report) => report.target_player_id === activeId && ['approved','overturned'].includes(report.status)) && <section className="simple-card"><h2>Contesta un verdetto</h2><p>Se il VAR ha assegnato un episodio alla persona sbagliata, spiega cosa è successo. Il punteggio resta finché un amministratore decide.</p>{reports.filter((report) => report.target_player_id === activeId && ['approved','overturned'].includes(report.status)).map((report) => {
          const appeal = reportAppeals.find((item) => item.report_id === report.id)
          return <article className="var-appeal-item" key={report.id}><strong>{rules.find((rule) => rule.id === report.rule_id)?.title ?? 'Segnalazione VAR'} · {pointsText(rules.find((rule) => rule.id === report.rule_id)?.points ?? 0)} pt</strong>
            {appeal ? <p>{appeal.status === 'pending' ? 'Contestazione in attesa del VAR' : appeal.status === 'accepted' ? 'Contestazione accolta: punti corretti' : 'Punteggio confermato'}{appeal.review_note ? ` · ${appeal.review_note}` : ''}</p> : report.status === 'approved' && game.state === 'active' ? <form className="var-appeal-form" onSubmit={(event) => { event.preventDefault(); void run(async () => {
              const result = await supabase.rpc('appeal_report', { p_report_id: report.id, p_player_id: activeId, p_note: appealNotes[report.id] })
              if (result.error) throw result.error
              setAppealNotes((current) => ({ ...current, [report.id]: '' }))
            }, 'Contestazione inviata al VAR.') }}><textarea aria-label={`Motivo contestazione per ${rules.find((rule) => rule.id === report.rule_id)?.title ?? 'segnalazione'}`} value={appealNotes[report.id] ?? ''} onChange={(event) => setAppealNotes((current) => ({ ...current, [report.id]: event.target.value }))} maxLength={500} minLength={5} rows={2} placeholder="Perché contesti questo episodio?" required /><button type="submit" disabled={busy || (appealNotes[report.id] ?? '').trim().length < 5}>Invia contestazione</button></form> : null}
          </article>
        })}</section>}
      </section>}
      {screen === 'verifiche' && isAdmin && renderQuickVar()}
      {screen === 'admin' && isAdmin && renderAdmin()}
    </main>
    <nav className="bottom-nav" aria-label="Navigazione principale">{nav.map(({ id, label, icon: Icon }) => {
      const destination: Screen = id === 'var' && isAdmin ? 'verifiche' : id
      return <button key={id} type="button" className={`${screen === destination || (id === 'var' && screen === 'var') ? 'selected' : ''} ${id === 'var' ? 'var-nav-button' : ''}`} aria-label={id === 'var' && isAdmin ? `VAR, ${pendingVarCount} segnalazioni in attesa` : label} onClick={() => { if (tvMode) void toggleTvMode(); setScreen(destination); window.scrollTo({ top: 0, behavior: 'smooth' }) }}><Icon size={21} />{id === 'var' && isAdmin && pendingVarCount > 0 && <span className="var-nav-badge" aria-hidden="true">{pendingVarCount > 9 ? '9+' : pendingVarCount}</span>}<span>{label}</span></button>
    })}</nav>
    <span className="floating-spark" aria-hidden="true"><Sparkles size={16} /></span>
  </div>
}
