-- La penalità per segnalazione falsa richiede sempre un motivo scritto dal VAR.
create or replace function public.review_report_verdict(p_report_id uuid, p_verdict text, p_review_note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_report public.reports%rowtype;
        v_rule public.rules%rowtype;
        v_target public.players%rowtype;
        v_reporter public.players%rowtype;
begin
  select * into v_report from public.reports where id = p_report_id for update;
  if v_report.id is null or not private.is_admin(v_report.game_id) then
    raise exception 'Operazione riservata al VAR.';
  end if;
  if private.controls_player(v_report.reporter_player_id) then
    raise exception 'L’altro amministratore deve verificare la tua segnalazione.';
  end if;
  if v_report.status <> 'pending' then raise exception 'La segnalazione è già stata esaminata.'; end if;
  if p_verdict not in ('approve','reject','false') or p_verdict is null then
    raise exception 'Verdetto VAR non valido.';
  end if;
  if p_review_note is not null and length(p_review_note) > 400 then
    raise exception 'Il motivo del verdetto è troppo lungo.';
  end if;
  if p_verdict = 'false' and length(btrim(coalesce(p_review_note,''))) < 5 then
    raise exception 'Scrivi il motivo della penalità per segnalazione falsa.';
  end if;
  if p_verdict <> 'approve' then
    update public.reports set status = 'rejected', reviewed_at = now(),
      reviewed_by = (select auth.uid()), review_note = nullif(btrim(p_review_note), ''),
      rejection_kind = case when p_verdict = 'false' then 'false' else 'unconfirmed' end
      where id = p_report_id;
    if p_verdict = 'false' then
      select * into v_reporter from public.players where id = v_report.reporter_player_id;
      insert into public.score_entries
        (game_id, player_id, delta, source_type, source_id, created_by)
        values (v_report.game_id, v_report.reporter_player_id, -5, 'manual', p_report_id, (select auth.uid()));
      insert into public.feed_events (game_id, kind, message)
        values (v_report.game_id, 'report', v_reporter.nickname || ' ha ricevuto -5 punti per una segnalazione falsa.');
    end if;
    return;
  end if;

  select * into v_target from public.players where id = v_report.target_player_id for update;
  select * into v_reporter from public.players where id = v_report.reporter_player_id;
  select * into v_rule from public.rules where id = v_report.rule_id;
  if v_rule.once_per_player and exists (
    select 1 from public.reports where target_player_id = v_target.id
      and rule_id = v_rule.id and status = 'approved'
  ) then raise exception 'Bonus o malus già assegnato: rifiuta il duplicato.'; end if;
  if not v_rule.once_per_player and exists (
    select 1 from public.reports where target_player_id = v_target.id
      and rule_id = v_rule.id and status = 'approved'
      and abs(extract(epoch from (created_at - v_report.created_at))) < v_rule.min_interval_seconds
  ) then raise exception 'Episodio troppo vicino a uno già approvato: rifiuta il duplicato.'; end if;
  update public.reports set status = 'approved', reviewed_at = now(),
    reviewed_by = (select auth.uid()), review_note = nullif(btrim(p_review_note), '')
    where id = p_report_id;
  insert into public.score_entries
    (game_id, player_id, delta, source_type, source_id, created_by)
    values (v_report.game_id, v_target.id, v_rule.points, 'report', p_report_id, (select auth.uid()));
  insert into public.score_entries
    (game_id, player_id, delta, source_type, source_id, created_by)
    values (v_report.game_id, v_reporter.id, 3, 'report', p_report_id, (select auth.uid()));
  insert into public.feed_events (game_id, kind, message)
    values (v_report.game_id, 'report', v_target.nickname || ': ' || v_rule.title || ' (' ||
      case when v_rule.points > 0 then '+' else '' end || v_rule.points || ' punti).');
end;
$$;
