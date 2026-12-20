-- Solo funzioni transazionali possono modificare punteggi e stati del VAR.
revoke insert on public.reports from authenticated;

create function public.submit_report(
  p_reporter_player_id uuid,
  p_target_player_id uuid,
  p_rule_id uuid,
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_reporter public.players%rowtype;
  v_target public.players%rowtype;
  v_rule public.rules%rowtype;
  v_report_id uuid;
begin
  if not private.controls_player(p_reporter_player_id) then
    raise exception 'Puoi segnalare solo dal tuo profilo.';
  end if;
  select * into v_reporter from public.players where id = p_reporter_player_id;
  select * into v_target from public.players where id = p_target_player_id;
  select * into v_rule from public.rules where id = p_rule_id;
  if v_reporter.id is null or v_target.id is null or v_rule.id is null
     or v_reporter.game_id <> v_target.game_id or v_reporter.game_id <> v_rule.game_id
     or v_reporter.id = v_target.id or v_reporter.division <> 'adulti'
     or not v_rule.active
     or v_rule.applies_to not in ('tutti', v_target.division)
     or not exists (select 1 from public.games where id = v_reporter.game_id and state = 'active') then
    raise exception 'Segnalazione non valida.';
  end if;
  if p_note is not null and pg_catalog.length(p_note) > 1000 then
    raise exception 'La descrizione è troppo lunga.';
  end if;
  if (select count(*) from public.reports
      where reporter_player_id = p_reporter_player_id and status = 'pending') >= 6 then
    raise exception 'Hai già sei segnalazioni in attesa del VAR.';
  end if;
  if exists (
    select 1 from public.reports
    where reporter_player_id = p_reporter_player_id
      and target_player_id = p_target_player_id and rule_id = p_rule_id
      and status = 'pending'
  ) then
    raise exception 'Hai già segnalato questo episodio.';
  end if;
  if v_rule.once_per_player and exists (
    select 1 from public.reports
    where target_player_id = p_target_player_id and rule_id = p_rule_id
      and status = 'approved'
  ) then
    raise exception 'Questa regola è già stata assegnata al partecipante.';
  end if;
  insert into public.reports
    (game_id, reporter_player_id, target_player_id, rule_id, note)
    values (v_reporter.game_id, p_reporter_player_id, p_target_player_id,
            p_rule_id, nullif(pg_catalog.btrim(p_note), ''))
    returning id into v_report_id;
  return v_report_id;
end;
$$;

create function public.review_report(p_report_id uuid, p_approve boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_report public.reports%rowtype;
  v_rule public.rules%rowtype;
  v_target public.players%rowtype;
  v_reporter public.players%rowtype;
begin
  select * into v_report from public.reports where id = p_report_id for update;
  if v_report.id is null or not private.is_admin(v_report.game_id) then
    raise exception 'Operazione riservata al VAR.';
  end if;
  if v_report.status <> 'pending' then
    raise exception 'La segnalazione è già stata esaminata.';
  end if;
  if not p_approve then
    update public.reports set status = 'rejected', reviewed_at = now(),
      reviewed_by = (select auth.uid()) where id = p_report_id;
    return;
  end if;

  -- Il lock sul partecipante serializza due approvazioni simultanee.
  select * into v_target from public.players where id = v_report.target_player_id for update;
  select * into v_reporter from public.players where id = v_report.reporter_player_id;
  select * into v_rule from public.rules where id = v_report.rule_id;
  if v_rule.once_per_player and exists (
    select 1 from public.reports where target_player_id = v_target.id
      and rule_id = v_rule.id and status = 'approved'
  ) then
    raise exception 'Bonus o malus già assegnato: rifiuta il duplicato.';
  end if;
  if not v_rule.once_per_player and exists (
    select 1 from public.reports where target_player_id = v_target.id
      and rule_id = v_rule.id and status = 'approved'
      and pg_catalog.abs(extract(epoch from (created_at - v_report.created_at)))
          < v_rule.min_interval_seconds
  ) then
    raise exception 'Episodio troppo vicino a uno già approvato: rifiuta il duplicato.';
  end if;
  update public.reports set status = 'approved', reviewed_at = now(),
    reviewed_by = (select auth.uid()) where id = p_report_id;
  insert into public.score_entries
    (game_id, player_id, delta, source_type, source_id, created_by)
    values (v_report.game_id, v_target.id, v_rule.points, 'report',
            p_report_id, (select auth.uid()));
  insert into public.score_entries
    (game_id, player_id, delta, source_type, source_id, created_by)
    values (v_report.game_id, v_reporter.id, 3, 'report',
            p_report_id, (select auth.uid()));
  insert into public.feed_events (game_id, kind, message)
    values (v_report.game_id, 'report',
      v_target.nickname || ': ' || v_rule.title || ' (' ||
      case when v_rule.points > 0 then '+' else '' end || v_rule.points || ' punti).');
end;
$$;

create function public.use_jolly(p_score_entry_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_entry public.score_entries%rowtype;
  v_jolly public.jokers%rowtype;
  v_player public.players%rowtype;
begin
  select * into v_entry from public.score_entries where id = p_score_entry_id for update;
  if v_entry.id is null or v_entry.delta >= 0 or v_entry.visibility <> 'public'
     or not private.controls_player(v_entry.player_id)
     or not exists (select 1 from public.games where id = v_entry.game_id and state = 'active') then
    raise exception 'Questo malus non può essere annullato.';
  end if;
  if exists (select 1 from public.score_entries where reversal_of = v_entry.id) then
    raise exception 'Questo malus è già stato annullato.';
  end if;
  select * into v_jolly from public.jokers
    where player_id = v_entry.player_id and status = 'available'
    order by granted_at limit 1 for update;
  if v_jolly.id is null then
    raise exception 'Non hai Jolly disponibili.';
  end if;
  select * into v_player from public.players where id = v_entry.player_id;
  update public.jokers set status = 'used', used_on_entry_id = v_entry.id,
    used_at = now() where id = v_jolly.id;
  insert into public.score_entries
    (game_id, player_id, delta, source_type, source_id, reversal_of, created_by)
    values (v_entry.game_id, v_entry.player_id, -v_entry.delta, 'jolly',
            v_jolly.id, v_entry.id, (select auth.uid()));
  insert into public.feed_events (game_id, kind, message)
    values (v_entry.game_id, 'jolly', v_player.nickname || ' ha giocato il suo Jolly!');
end;
$$;

create function public.adjust_score(p_player_id uuid, p_delta integer, p_reason text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_player public.players%rowtype;
  v_source_id uuid := gen_random_uuid();
begin
  select * into v_player from public.players where id = p_player_id;
  if v_player.id is null or not private.is_admin(v_player.game_id) then
    raise exception 'Operazione riservata agli amministratori.';
  end if;
  if p_delta = 0 or p_delta not between -200 and 200
     or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 3 and 200 then
    raise exception 'Inserisci punti e motivazione validi.';
  end if;
  insert into public.score_entries
    (game_id, player_id, delta, source_type, source_id, created_by)
    values (v_player.game_id, p_player_id, p_delta, 'manual', v_source_id,
            (select auth.uid()));
  insert into public.feed_events (game_id, kind, message)
    values (v_player.game_id, 'manual', v_player.nickname || ': ' ||
      p_reason || ' (' || case when p_delta > 0 then '+' else '' end ||
      p_delta || ' punti).');
  return v_source_id;
end;
$$;

revoke all on function public.submit_report(uuid, uuid, uuid, text),
  public.review_report(uuid, boolean), public.use_jolly(uuid),
  public.adjust_score(uuid, integer, text) from public, anon;
grant execute on function public.submit_report(uuid, uuid, uuid, text),
  public.review_report(uuid, boolean), public.use_jolly(uuid),
  public.adjust_score(uuid, integer, text) to authenticated;

alter publication supabase_realtime add table public.games, public.players,
  public.rules, public.reports, public.mission_assignments,
  public.score_entries, public.jokers, public.feed_events;
