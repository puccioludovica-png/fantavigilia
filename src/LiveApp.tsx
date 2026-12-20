import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bell, ChevronRight, Crown, Flag, House, LockKeyhole, Radio, Sparkles, Ticket, Trophy } from 'lucide-react'
import { isConfigured, supabase, uploadProfilePhoto } from './lib/supabase'
import './game.css'
import './live.css'

type Screen = 'gioca' | 'classifica' | 'feed' | 'var' | 'admin'
type Division = 'adulti' | 'junior'
type Player = { id: string; game_id: string; nickname: string; holiday: string; division: Division; photo_path: string | null }
type Rule = { id: string; game_id: string; category: string; title: string; points: number; once_per_player: boolean; min_interval_seconds: number; applies_to: Division | 'tutti'; active: boolean }
type Report = { id: string; reporter_player_id: string; target_player_id: string; rule_id: string; note: string | null; status: string; created_at: string }
type Score = { id: string; player_id: string; delta: number; source_type: string; source_id: string; reversal_of: string | null; created_at: string }
type Joker = { id: string; player_id: string; status: string }
type Feed = { id: string; kind: string; message: string; created_at: string }
type Mission = { id: string; player_id: string; title: string; points: number; status: string }
type Game = { id: string; title: string; state: 'setup' | 'active' | 'finished'; leaderboard_hidden: boolean }
type FormMode = 'main' | 'junior'

const messageFrom = (error: unknown) => error instanceof Error ? error.message : String(error)
const pointsText = (points: number) => `${points > 0 ? '+' : ''}${points}`
const codeFromLink = new URLSearchParams(window.location.hash.slice(1)).get('code')?.toUpperCase() ?? ''

function Avatar({ player, photo }: { player: Player; photo?: string }) {
  return photo
    ? <img className="avatar avatar-photo" src={photo} alt={`Foto di ${player.nickname}`} />
    : <span className="avatar avatar--orange" aria-label={player.nickname}>{player.nickname.charAt(0).toUpperCase()}</span>
}

function AppMark() {
  return <div className="wordmark"><span className="wordmark-symbol" aria-hidden="true">✦</span>Fanta<span>Vigilia</span></div>
}

export default function LiveApp() {
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [screen, setScreen] = useState<Screen>('gioca')
  const [division, setDivision] = useState<Division>('adulti')
  const [game, setGame] = useState<Game | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [ownedIds, setOwnedIds] = useState<string[]>([])
  const [activeId, setActiveId] = useState('')
  const [rules, setRules] = useState<Rule[]>([])
  const [reports, setReports] = useState<Report[]>([])
  const [scores, setScores] = useState<Score[]>([])
  const [jokers, setJokers] = useState<Joker[]>([])
  const [feed, setFeed] = useState<Feed[]>([])
  const [missions, setMissions] = useState<Mission[]>([])
  const [isAdmin, setIsAdmin] = useState(false)
  const [adminRole, setAdminRole] = useState<'owner' | 'admin' | null>(null)
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const [formMode, setFormMode] = useState<FormMode>(codeFromLink ? 'junior' : 'main')
  const [code, setCode] = useState(codeFromLink)
  const [nickname, setNickname] = useState('')
  const [holiday, setHoliday] = useState('')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [targetId, setTargetId] = useState('')
  const [ruleId, setRuleId] = useState('')
  const [reportNote, setReportNote] = useState('')
  const [newRuleTitle, setNewRuleTitle] = useState('')
  const [newRulePoints, setNewRulePoints] = useState('5')
  const [manualTarget, setManualTarget] = useState('')
  const [manualPoints, setManualPoints] = useState('')
  const [manualReason, setManualReason] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [jollyTarget, setJollyTarget] = useState('')
  const photosCache = useRef<Record<string, { url: string; expiresAt: number }>>({})

  const refresh = useCallback(async () => {
    if (!isConfigured) { setLoading(false); return }
    const session = await supabase.auth.getSession()
    if (session.error) throw session.error
    if (!session.data.session) {
      setGame(null); setPlayers([]); setOwnedIds([]); setLoading(false); return
    }
    const controls = await supabase.from('player_controls').select('player_id')
    if (controls.error) throw controls.error
    const ids = (controls.data ?? []).map((item) => item.player_id as string)
    setOwnedIds(ids)
    if (!ids.length) { setGame(null); setLoading(false); return }

    const playerResult = await supabase.from('players').select('id,game_id,nickname,holiday,division,photo_path')
    if (playerResult.error) throw playerResult.error
    const allPlayers = playerResult.data as Player[]
    const currentGameId = allPlayers.find((p) => ids.includes(p.id))?.game_id
    if (!currentGameId) { setLoading(false); return }
    const [gameResult, rulesResult, reportsResult, scoresResult, jokersResult, feedResult, missionsResult, adminResult] = await Promise.all([
      supabase.from('games').select('id,title,state,leaderboard_hidden').eq('id', currentGameId).single(),
      supabase.from('rules').select('id,game_id,category,title,points,once_per_player,min_interval_seconds,applies_to,active').eq('game_id', currentGameId).order('category').order('title'),
      supabase.from('reports').select('id,reporter_player_id,target_player_id,rule_id,note,status,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }),
      supabase.from('score_entries').select('id,player_id,delta,source_type,source_id,reversal_of,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }),
      supabase.from('jokers').select('id,player_id,status').eq('game_id', currentGameId),
      supabase.from('feed_events').select('id,kind,message,created_at').eq('game_id', currentGameId).order('created_at', { ascending: false }).limit(80),
      supabase.from('mission_assignments').select('id,player_id,title,points,status').eq('game_id', currentGameId),
      supabase.from('admin_memberships').select('role').eq('game_id', currentGameId).maybeSingle(),
    ])
    for (const result of [gameResult, rulesResult, reportsResult, scoresResult, jokersResult, feedResult, missionsResult, adminResult]) {
      if (result.error) throw result.error
    }
    setGame(gameResult.data as Game)
    setPlayers(allPlayers)
    setActiveId((previous) => ids.includes(previous) ? previous : ids[0])
    setRules(rulesResult.data as Rule[])
    setReports(reportsResult.data as Report[])
    setScores(scoresResult.data as Score[])
    setJokers(jokersResult.data as Joker[])
    setFeed(feedResult.data as Feed[])
    setMissions(missionsResult.data as Mission[])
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
  }, [])

  useEffect(() => {
    refresh().catch((err) => { setError(messageFrom(err)); setLoading(false) })
    const timer = window.setInterval(() => refresh().catch(() => undefined), 20000)
    return () => window.clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    const readInvite = () => {
      const next = new URLSearchParams(window.location.hash.slice(1)).get('code')
      if (next) { setCode(next.toUpperCase()); setFormMode('junior') }
    }
    window.addEventListener('hashchange', readInvite)
    return () => window.removeEventListener('hashchange', readInvite)
  }, [])

  const gameId = game?.id
  useEffect(() => {
    if (!gameId || !isConfigured) return
    const channel = supabase.channel(`game-${gameId}`)
    for (const table of ['games', 'players', 'rules', 'reports', 'score_entries', 'jokers', 'feed_events', 'mission_assignments']) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `${table === 'games' ? 'id' : 'game_id'}=eq.${gameId}` }, () => refresh().catch(() => undefined))
    }
    channel.subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [gameId, refresh])

  const activePlayer = players.find((p) => p.id === activeId)
  const rankings = useMemo(() => {
    const totals = new Map<string, number>()
    for (const entry of scores) totals.set(entry.player_id, (totals.get(entry.player_id) ?? 0) + entry.delta)
    return {
      adulti: players.filter((p) => p.division === 'adulti').sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0) || a.nickname.localeCompare(b.nickname)),
      junior: players.filter((p) => p.division === 'junior').sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0) || a.nickname.localeCompare(b.nickname)),
      totals,
    }
  }, [players, scores])
  const activeRank = activePlayer ? rankings[activePlayer.division].findIndex((p) => p.id === activePlayer.id) + 1 : 0
  const activeScore = activePlayer ? rankings.totals.get(activePlayer.id) ?? 0 : 0
  const availableJokers = jokers.filter((j) => j.player_id === activeId && j.status === 'available')
  const reversedIds = new Set(scores.filter((s) => s.reversal_of).map((s) => s.reversal_of))
  const cancellableMalus = scores.filter((s) => s.player_id === activeId && s.delta < 0 && !reversedIds.has(s.id))
  const target = players.find((p) => p.id === targetId)
  const reportableRules = rules.filter((r) => r.active && target && (r.applies_to === 'tutti' || r.applies_to === target.division))

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true); setError(''); setNotice('')
    try { await action(); await refresh(); if (success) setNotice(success) }
    catch (err) { setError(messageFrom(err)); try { await refresh() } catch { /* mostriamo l’errore originale */ } }
    finally { setBusy(false) }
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
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
      setCode(''); setNickname(''); setHoliday(''); setPhotoFile(null); setFormMode('main')
    }, 'Profilo creato. Benvenuta o benvenuto alla festa!')
  }

  function renderAdmin() {
    if (!game) return null
    const pendingReports = reports.filter((report) => report.status === 'pending')
    const pendingMissions = missions.filter((mission) => mission.status === 'claimed')
    return <section className="screen-page admin-page">
      <span className="eyebrow">CABINA DI REGIA</span><h1>Pannello<br />VAR<span>.</span></h1>
      <p>Le richieste sono già in coda. Approva solo quando hai verificato l’episodio.</p>
      <section className="simple-card">
        <h2>Partita</h2><p>Stato: <strong>{game.state}</strong></p>
        <div className="admin-actions">
          <button type="button" disabled={busy || game.state !== 'setup'} onClick={() => void run(async () => {
            const result = await supabase.from('games').update({ state: 'active' }).eq('id', game.id)
            if (result.error) throw result.error
          }, 'Partita avviata!')}>Avvia partita</button>
          <button type="button" disabled={busy} onClick={() => void run(async () => {
            const result = await supabase.from('games').update({ leaderboard_hidden: !game.leaderboard_hidden }).eq('id', game.id)
            if (result.error) throw result.error
          })}>{game.leaderboard_hidden ? 'Mostra classifica' : 'Oscura classifica'}</button>
          <button type="button" disabled={busy || game.state !== 'active'} onClick={() => {
            if (window.confirm('Chiudere definitivamente la partita?')) void run(async () => {
              const result = await supabase.from('games').update({ state: 'finished' }).eq('id', game.id)
              if (result.error) throw result.error
            }, 'Partita conclusa.')
          }}>Concludi partita</button>
        </div>
      </section>
      <section className="simple-card">
        <h2>Segnalazioni in attesa <small>{pendingReports.length}</small></h2>
        {pendingReports.length ? pendingReports.map((report) => <article className="admin-report" key={report.id}>
          <strong>{players.find((p) => p.id === report.target_player_id)?.nickname} · {rules.find((rule) => rule.id === report.rule_id)?.title}</strong>
          <p>Segnala {players.find((p) => p.id === report.reporter_player_id)?.nickname}{report.note ? `: ${report.note}` : ''}</p>
          <div className="admin-actions">
            <button type="button" disabled={busy} onClick={() => void run(async () => {
              const result = await supabase.rpc('review_report', { p_report_id: report.id, p_approve: true })
              if (result.error) throw result.error
            }, 'Segnalazione approvata.')}>Approva</button>
            <button type="button" disabled={busy} onClick={() => void run(async () => {
              const result = await supabase.rpc('review_report', { p_report_id: report.id, p_approve: false })
              if (result.error) throw result.error
            }, 'Segnalazione rifiutata.')}>Rifiuta</button>
          </div>
        </article>) : <p>Nessuna segnalazione in attesa.</p>}
      </section>
      <section className="simple-card">
        <h2>Missioni segrete</h2>
        <p>Assegna tre missioni casuali a ogni profilo quando gli invitati sono entrati.</p>
        {players.filter((player) => !missions.some((mission) => mission.player_id === player.id)).map((player) =>
          <button className="list-action" key={player.id} type="button" disabled={busy} onClick={() => void run(async () => {
            const result = await supabase.rpc('assign_missions', { p_player_id: player.id, p_count: 3 })
            if (result.error) throw result.error
          }, `Missioni assegnate a ${player.nickname}.`)}>Assegna a {player.nickname}<ChevronRight size={18} /></button>)}
        {pendingMissions.map((mission) => <article className="admin-report" key={mission.id}>
          <strong>{players.find((player) => player.id === mission.player_id)?.nickname} · {mission.title}</strong>
          <div className="admin-actions">
            <button type="button" disabled={busy} onClick={() => void run(async () => {
              const result = await supabase.rpc('review_mission', { p_assignment_id: mission.id, p_approve: true })
              if (result.error) throw result.error
            }, 'Missione convalidata.')}>Approva</button>
            <button type="button" disabled={busy} onClick={() => void run(async () => {
              const result = await supabase.rpc('review_mission', { p_assignment_id: mission.id, p_approve: false })
              if (result.error) throw result.error
            }, 'Missione rifiutata.')}>Rifiuta</button>
          </div>
        </article>)}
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
      <form className="simple-card admin-form" onSubmit={(event) => { event.preventDefault(); void run(async () => {
        const result = await supabase.rpc('post_announcement', { p_game_id: game.id, p_message: announcement })
        if (result.error) throw result.error
        setAnnouncement('')
      }, 'Annuncio pubblicato nel feed.') }}>
        <h2>Annuncio a tutti</h2>
        <input aria-label="Messaggio dell’annuncio" maxLength={400} placeholder="Il VAR ha qualcosa da dire…" value={announcement} onChange={(e) => setAnnouncement(e.target.value)} required />
        <button className="primary-button" disabled={busy} type="submit">Pubblica annuncio</button>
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
            <div className="admin-actions"><button type="submit" disabled={busy}>Salva</button><button type="button" disabled={busy} onClick={() => {
              if (window.confirm(`Eliminare la regola “${rule.title}”?`)) void run(async () => {
                const result = await supabase.from('rules').delete().eq('id', rule.id)
                if (result.error) throw result.error
              }, 'Regola eliminata.')
            }}>Elimina</button></div>
          </form>
        </details>)}
      </section>
      <form className="simple-card admin-form" onSubmit={(event) => { event.preventDefault(); void run(async () => {
        const result = await supabase.from('rules').insert({ game_id: game.id, category: 'speciale', title: newRuleTitle, points: Number(newRulePoints), applies_to: 'adulti' })
        if (result.error) throw result.error
        setNewRuleTitle('')
      }, 'Regola aggiunta.') }}>
        <h2>Nuova regola</h2>
        <input aria-label="Titolo regola" maxLength={120} placeholder="Titolo" value={newRuleTitle} onChange={(e) => setNewRuleTitle(e.target.value)} required />
        <input aria-label="Punti regola" type="number" min="-100" max="100" value={newRulePoints} onChange={(e) => setNewRulePoints(e.target.value)} required />
        <button className="primary-button" disabled={busy} type="submit">Aggiungi regola</button>
      </form>
      {adminRole === 'owner' && game.state === 'setup' && <section className="simple-card danger-card">
        <h2>Azzeramento prove</h2>
        <p>Rimette punti, Jolly, missioni e feed a zero. Mantiene partecipanti, foto e codici già usati.</p>
        <button type="button" disabled={busy} onClick={() => {
          if (window.prompt('Per azzerare le prove scrivi AZZERA') === 'AZZERA') void run(async () => {
            const result = await supabase.rpc('reset_test_data', { p_game_id: game.id })
            if (result.error) throw result.error
          }, 'Dati di prova azzerati.')
        }}>Azzera prove</button>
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
      <form className="var-form join-form" onSubmit={join}>
        <h2>{formMode === 'junior' && game ? 'Aggiungi un junior' : 'Entra nella festa'}</h2>
        <label htmlFor="invite-code">Codice personale</label><input id="invite-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="FV••••••••••••" autoComplete="off" required />
        <label htmlFor="nickname">Nome o nickname</label><input id="nickname" value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={32} placeholder="Come ti chiami?" required />
        <label htmlFor="holiday">Festività rappresentata</label><input id="holiday" value={holiday} onChange={(e) => setHoliday(e.target.value)} maxLength={50} placeholder="Pasqua, Halloween, Carnevale…" required />
        <label htmlFor="photo">Foto profilo</label><input id="photo" type="file" accept="image/*" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} required />
        <details className="rules-details"><summary>Leggi il regolamento</summary><p>Vesti la tua festa preferita, escluso il Natale. Bonus e malus si ottengono solo dopo la convalida del VAR. Puoi segnalare gli altri, ma non te stesso. Il Jolly annulla un malus. Missioni e sorprese saranno rivelate durante la serata. Gioca con ironia e rispetto: nessuna prova deve mettere a disagio gli invitati.</p></details>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy} type="submit">{busy ? 'Ingresso in corso…' : 'Entra nella partita'} <ChevronRight size={18} /></button>
      </form>
    </main>
  </div>

  const nav = [
    { id: 'gioca', label: 'Gioca', icon: House },
    { id: 'classifica', label: 'Classifica', icon: Trophy },
    { id: 'feed', label: 'Feed', icon: Radio },
    { id: 'var', label: 'VAR', icon: Flag },
  ] as const
  const board = rankings[division]
  return <div className="game-shell">
    <header className="game-header"><AppMark /><div className="header-actions">{isAdmin && <button className="header-icon" type="button" aria-label="Pannello amministratore" onClick={() => setScreen('admin')}><Crown size={20} /></button>}<button className="header-icon" type="button" aria-label="Vai al feed" onClick={() => setScreen('feed')}><Bell size={20} /></button></div></header>
    <main className="game-main">
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-notice" role="status">{notice}</p>}
      {screen === 'gioca' && activePlayer && <>
        <section className="party-hero"><span className="hero-kicker"><span className="hero-dot" /> 24 DICEMBRE · {game.state === 'active' ? 'PARTITA IN CORSO' : game.state === 'setup' ? 'IN ATTESA DEL VIA' : 'PARTITA CONCLUSA'}</span><h1>Tutte le feste.<br /><em>Tranne una.</em></h1><p>La serata in cui ogni festività ha qualcosa da dimostrare.</p><span className="hero-spark hero-spark-a" aria-hidden="true">✳</span></section>
        {ownedIds.length > 1 && <div className="profile-switch"><label htmlFor="profile-select">Profilo attivo</label><select id="profile-select" value={activeId} onChange={(e) => setActiveId(e.target.value)}>{players.filter((p) => ownedIds.includes(p.id)).map((p) => <option value={p.id} key={p.id}>{p.nickname} · {p.division}</option>)}</select></div>}
        <section className="score-card"><div className="identity"><Avatar player={activePlayer} photo={photos[activePlayer.id]} /><div><span className="eyebrow">IL TUO PERSONAGGIO</span><h2>{activePlayer.nickname}</h2><p>{activePlayer.holiday} · {activePlayer.division === 'junior' ? 'Junior' : 'Adulti'}</p></div><span className="identity-rank">{activeRank}°</span></div><div className="score-top"><div><span className="eyebrow">PUNTEGGIO</span><strong>{activeScore} <small>pt</small></strong></div><span className="score-shift">{game.leaderboard_hidden ? 'Classifica oscurata' : `${rankings[activePlayer.division].length} giocatori`}</span></div></section>
        {!activePlayer.photo_path && <div className="photo-reminder"><strong>Manca la tua foto</strong><input type="file" accept="image/*" aria-label="Carica la foto profilo" onChange={(e) => { const file = e.target.files?.[0]; if (file) void run(() => uploadProfilePhoto(game.id, activePlayer.id, file), 'Foto caricata!') }} /></div>}
        <div className="section-title"><div><span className="eyebrow">IL TUO PIANO SEGRETO</span><h2>Missioni</h2></div><span className="round-count">{missions.filter((m) => m.player_id === activeId && m.status === 'approved').length} / {missions.filter((m) => m.player_id === activeId).length}</span></div>
        <div className="mission-list">{missions.filter((m) => m.player_id === activeId).length ? missions.filter((m) => m.player_id === activeId).map((mission, index) => <article className="mission" key={mission.id}><span className="mission-index">0{index + 1}</span><div><h3>{mission.title}</h3><span><LockKeyhole size={12} /> {mission.status === 'approved' ? 'Convalidata' : mission.status === 'claimed' ? 'In attesa del VAR' : mission.status === 'rejected' ? 'Rifiutata, puoi riprovare' : 'Solo tu puoi vederla'}</span>{game.state === 'active' && ['assigned', 'rejected'].includes(mission.status) && <button className="mission-claim" type="button" disabled={busy} onClick={() => void run(async () => { const result = await supabase.rpc('claim_mission', { p_assignment_id: mission.id }); if (result.error) throw result.error }, 'Missione inviata al VAR.')}>Ho completato la missione</button>}</div><strong>+{mission.points}</strong></article>) : <p className="empty-card">Le missioni segrete arriveranno prima della partita.</p>}</div>
        <div className="action-grid"><article className="action-card jolly"><Ticket size={26} /><span className="eyebrow">SALVACONDOTTO</span><h3>Il tuo Jolly</h3><p>{availableJokers.length ? `${availableJokers.length} disponibile${availableJokers.length > 1 ? 'i' : ''}. Annulla un malus.` : 'Già utilizzato.'}</p><span>{availableJokers.length ? 'PRONTO' : 'CONSUMATO'}</span></article><button className="action-card call-var" type="button" onClick={() => setScreen('var')}><Flag size={26} /><span className="eyebrow">HAI VISTO QUALCOSA?</span><h3>Chiama il VAR</h3><p>Infama un invitato con stile.</p><span>SEGNALA <ChevronRight size={15} /></span></button></div>
        {availableJokers.length > 0 && cancellableMalus.length > 0 && <section className="simple-card"><h2>Usa un Jolly</h2><p>Scegli il malus da annullare. L’azione è definitiva.</p>{cancellableMalus.map((entry) => <button className="list-action" type="button" key={entry.id} disabled={busy || game.state !== 'active'} onClick={() => { if (window.confirm(`Annullare il malus di ${entry.delta} punti?`)) void run(async () => { const result = await supabase.rpc('use_jolly', { p_score_entry_id: entry.id }); if (result.error) throw result.error }, 'Jolly giocato!') }}>−{Math.abs(entry.delta)} punti · {new Date(entry.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}<Ticket size={18} /></button>)}</section>}
        <button className="text-button" type="button" onClick={() => setFormMode('junior')}>+ Aggiungi un profilo junior con il suo codice</button>
      </>}
      {screen === 'classifica' && <section className="screen-page"><span className="eyebrow">LA LOTTA PER IL PODIO</span><h1>Classifiche<span>.</span></h1><p>Adulti e junior giocano in due classifiche separate.</p><div className="division-switch" role="group" aria-label="Tipo di classifica"><button className={division === 'adulti' ? 'active' : ''} type="button" onClick={() => setDivision('adulti')}>Adulti</button><button className={division === 'junior' ? 'active' : ''} type="button" onClick={() => setDivision('junior')}>Junior</button></div>{game.leaderboard_hidden && !isAdmin ? <p className="empty-card">La classifica è stata oscurata per la premiazione. Suspense!</p> : <>{board[0] && <div className="leader-card"><Crown size={24} /><Avatar player={board[0]} photo={photos[board[0].id]} /><div><span className="eyebrow">IN TESTA</span><h2>{board[0].nickname}</h2><p>{board[0].holiday}</p></div><strong>{rankings.totals.get(board[0].id) ?? 0} pt</strong></div>}<div className="leader-list">{board.map((p, index) => <div className="leader-row" key={p.id}><span>{index + 1}</span><Avatar player={p} photo={photos[p.id]} /><div><strong>{p.nickname}</strong><small>{p.holiday}</small></div><strong>{rankings.totals.get(p.id) ?? 0} <small>pt</small></strong></div>)}</div></>}</section>}
      {screen === 'feed' && <section className="screen-page"><span className="eyebrow">NESSUNO È AL SICURO</span><h1>Feed della<br />vergogna<span>.</span></h1><p>Solo eventi convalidati dal VAR.</p><div className="feed-list">{feed.length ? feed.map((event) => <article key={event.id}><span className={`feed-chip ${event.kind === 'jolly' ? 'drama' : 'good'}`}>{event.kind === 'jolly' ? '🃏' : '★'}</span><div><small>{new Date(event.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</small><h2>{event.message}</h2></div></article>) : <p className="empty-card">La vergogna non ha ancora lasciato tracce.</p>}</div></section>}
      {screen === 'var' && <section className="screen-page"><span className="eyebrow">VEDI, SEGNALA, SORRIDI</span><h1>Chiama<br />il VAR<span>.</span></h1><p>Una segnalazione per episodio. Il VAR decide e aggiorna i punti.</p><form className="var-form" onSubmit={(event) => { event.preventDefault(); if (!activePlayer) return; void run(async () => { const result = await supabase.rpc('submit_report', { p_reporter_player_id: activePlayer.id, p_target_player_id: targetId, p_rule_id: ruleId, p_note: reportNote || null }); if (result.error) throw result.error; setTargetId(''); setRuleId(''); setReportNote('') }, 'Segnalazione inviata al VAR.') }}><label htmlFor="target">Chi hai beccato?</label><select id="target" value={targetId} onChange={(e) => { setTargetId(e.target.value); setRuleId('') }} required><option value="">Seleziona un invitato</option>{players.filter((p) => p.id !== activeId).map((p) => <option value={p.id} key={p.id}>{p.nickname} · {p.division}</option>)}</select><label htmlFor="rule">Che cosa è successo?</label><select id="rule" value={ruleId} onChange={(e) => setRuleId(e.target.value)} required><option value="">Seleziona bonus o malus</option>{reportableRules.map((r) => <option value={r.id} key={r.id}>{r.title} · {pointsText(r.points)}</option>)}</select><label htmlFor="note">Raccontaci di più <small>facoltativo</small></label><textarea id="note" value={reportNote} onChange={(e) => setReportNote(e.target.value)} maxLength={1000} rows={3} placeholder="Dove e quando è successo?" /><button className="primary-button" disabled={busy || game.state !== 'active' || activePlayer?.division === 'junior'} type="submit"><Flag size={18} /> {game.state !== 'active' ? 'Disponibile a partita attiva' : activePlayer?.division === 'junior' ? 'Passa al profilo adulto' : 'Invia al VAR'}</button></form>{reports.filter((r) => r.reporter_player_id === activeId).length > 0 && <section className="simple-card"><h2>Le tue segnalazioni</h2>{reports.filter((r) => r.reporter_player_id === activeId).slice(0, 8).map((r) => <p key={r.id}>{players.find((p) => p.id === r.target_player_id)?.nickname} · {rules.find((rule) => rule.id === r.rule_id)?.title} · {r.status === 'pending' ? 'In attesa' : r.status === 'approved' ? 'Approvata' : 'Rifiutata'}</p>)}</section>}</section>}
      {screen === 'admin' && isAdmin && renderAdmin()}
    </main>
    <nav className="bottom-nav" aria-label="Navigazione principale">{nav.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={screen === id ? 'selected' : ''} onClick={() => { setScreen(id); window.scrollTo({ top: 0, behavior: 'smooth' }) }}><Icon size={21} /><span>{label}</span></button>)}</nav>
    <span className="floating-spark" aria-hidden="true"><Sparkles size={16} /></span>
  </div>
}
