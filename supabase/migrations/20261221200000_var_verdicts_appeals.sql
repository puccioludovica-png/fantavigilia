-- Un solo episodio entra in coda; il VAR distingue errore e segnalazione falsa.
alter table public.reports add column review_note text check (char_length(review_note) <= 400);
alter table public.reports add column rejection_kind text check (rejection_kind in ('unconfirmed','false'));
alter table public.reports drop constraint reports_status_check;
alter table public.reports add constraint reports_status_check
  check (status in ('pending','approved','rejected','overturned'));

drop policy reports_read on public.reports;
create policy reports_read on public.reports for select to authenticated
  using (private.is_admin(game_id) or private.controls_player(reporter_player_id)
    or (status in ('approved','overturned') and private.controls_player(target_player_id)));

create function private.prevent_duplicate_report() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_interval integer;
begin
  perform 1 from public.players where id = new.target_player_id for update;
  select min_interval_seconds into v_interval from public.rules where id = new.rule_id;
  if exists (select 1 from public.reports old
    where old.target_player_id = new.target_player_id and old.rule_id = new.rule_id
      and old.status in ('pending','approved')
      and old.created_at >= now() - make_interval(secs => greatest(coalesce(v_interval, 0), 120))) then
    raise exception 'Questo episodio è già stato segnalato al VAR. Riprova solo per un episodio successivo.';
  end if;
  return new;
end;
$$;
create trigger prevent_duplicate_report before insert on public.reports
  for each row execute function private.prevent_duplicate_report();
revoke all on function private.prevent_duplicate_report() from public, anon, authenticated;

create function public.review_report_verdict(p_report_id uuid, p_verdict text, p_review_note text default null)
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

create or replace function public.review_report(p_report_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_approve is null then raise exception 'Scegli approva o rifiuta.'; end if;
  perform public.review_report_verdict(p_report_id,
    case when p_approve then 'approve' else 'reject' end, null);
end;
$$;
revoke all on function public.review_report_verdict(uuid,text,text) from public, anon;
grant execute on function public.review_report_verdict(uuid,text,text) to authenticated;

create table public.report_appeals (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  report_id uuid not null unique references public.reports(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  note text not null check (char_length(btrim(note)) between 5 and 500),
  status text not null default 'pending' check (status in ('pending','accepted','upheld')),
  review_note text check (char_length(review_note) <= 400),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);
create index report_appeals_game_status_idx on public.report_appeals (game_id,status,created_at);
alter table public.report_appeals enable row level security;
revoke all on public.report_appeals from public, anon, authenticated;
grant select on public.report_appeals to authenticated;
create policy report_appeals_read on public.report_appeals for select to authenticated
  using (private.controls_player(player_id) or private.is_admin(game_id));

alter table public.score_entries drop constraint score_entries_source_type_check;
alter table public.score_entries add constraint score_entries_source_type_check
  check (source_type in ('report','mission','jolly','manual','wheel','flash','secret','vote','outfit','appeal'));

create function public.appeal_report(p_report_id uuid, p_player_id uuid, p_note text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_report public.reports%rowtype; v_id uuid;
begin
  select * into v_report from public.reports where id = p_report_id;
  if v_report.id is null or v_report.target_player_id <> p_player_id
    or not private.controls_player(p_player_id) or v_report.status <> 'approved'
    or not exists (select 1 from public.games where id = v_report.game_id and state = 'active') then
    raise exception 'Questa segnalazione non può essere contestata.';
  end if;
  if p_note is null or length(btrim(p_note)) not between 5 and 500 then
    raise exception 'Spiega brevemente la contestazione.';
  end if;
  insert into public.report_appeals (game_id,report_id,player_id,note)
    values (v_report.game_id,p_report_id,p_player_id,btrim(p_note)) returning id into v_id;
  return v_id;
end;
$$;

create function public.review_report_appeal(p_appeal_id uuid, p_accept boolean, p_review_note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_appeal public.report_appeals%rowtype;
        v_report public.reports%rowtype;
        v_score public.score_entries%rowtype;
        v_jolly_score public.score_entries%rowtype;
        v_target public.players%rowtype;
        v_used_jolly boolean := false;
begin
  select * into v_appeal from public.report_appeals where id = p_appeal_id for update;
  if v_appeal.id is null or not private.is_admin(v_appeal.game_id) then
    raise exception 'Solo il VAR può decidere la contestazione.';
  end if;
  if private.controls_player(v_appeal.player_id) then
    raise exception 'L’altro amministratore deve valutare la tua contestazione.';
  end if;
  if v_appeal.status <> 'pending' or p_accept is null then
    raise exception 'La contestazione è già stata esaminata.';
  end if;
  if p_review_note is not null and length(p_review_note) > 400 then
    raise exception 'Il motivo del verdetto è troppo lungo.';
  end if;
  select * into v_report from public.reports where id = v_appeal.report_id for update;
  if v_report.status <> 'approved' then raise exception 'La segnalazione non è più attiva.'; end if;
  update public.report_appeals set status = case when p_accept then 'accepted' else 'upheld' end,
    review_note = nullif(btrim(p_review_note), ''), reviewed_at = now(),
    reviewed_by = (select auth.uid()) where id = p_appeal_id;
  if not p_accept then
    perform private.notify_player(v_appeal.player_id, 'var',
      'Il VAR ha confermato il punteggio contestato.', 'var');
    return;
  end if;

  update public.reports set status = 'overturned' where id = v_report.id;
  for v_score in select * from public.score_entries
    where source_type = 'report' and source_id = v_report.id
  loop
    insert into public.score_entries
      (game_id,player_id,delta,source_type,source_id,reversal_of,created_by)
      values (v_report.game_id,v_score.player_id,-v_score.delta,'appeal',v_score.id,v_score.id,(select auth.uid()));
    if v_score.player_id = v_report.target_player_id then
      select * into v_jolly_score from public.score_entries
        where reversal_of = v_score.id and source_type = 'jolly' limit 1;
      if v_jolly_score.id is not null then
        insert into public.score_entries
          (game_id,player_id,delta,source_type,source_id,reversal_of,created_by)
          values (v_report.game_id,v_score.player_id,-v_jolly_score.delta,
            'appeal',v_jolly_score.id,v_jolly_score.id,(select auth.uid()));
        v_used_jolly := true;
      end if;
    end if;
  end loop;
  select * into v_target from public.players where id = v_report.target_player_id;
  if v_used_jolly then
    insert into public.jokers (game_id,player_id) values (v_report.game_id,v_target.id);
  end if;
  insert into public.feed_events (game_id,kind,message)
    values (v_report.game_id,'report',
      'Il VAR ha accolto la contestazione di ' || v_target.nickname || '. Punteggi corretti.' ||
      case when v_used_jolly then ' Jolly restituito.' else '' end);
  perform private.notify_player(v_target.id, 'var',
    'Contestazione accolta: punteggio corretto' || case when v_used_jolly then ' e Jolly restituito.' else '.' end,
    'var');
  perform private.notify_player(v_report.reporter_player_id, 'var',
    'Una tua segnalazione è stata annullata dal VAR. Il bonus di 3 punti è stato rimosso.', 'var');
end;
$$;
revoke all on function public.appeal_report(uuid,uuid,text),
  public.review_report_appeal(uuid,boolean,text) from public, anon;
grant execute on function public.appeal_report(uuid,uuid,text),
  public.review_report_appeal(uuid,boolean,text) to authenticated;

create or replace function private.notify_report_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status in ('approved','rejected') then
    perform private.notify_player(new.reporter_player_id, 'var',
      case when new.status = 'approved'
        then 'Il VAR ha approvato la tua segnalazione: +3 punti per te.'
        when new.rejection_kind = 'false'
        then 'Il VAR ha giudicato falsa la tua segnalazione: -5 punti.'
        else 'Il VAR non ha confermato la tua segnalazione.' end, 'var');
  end if;
  return new;
end;
$$;

alter publication supabase_realtime add table public.report_appeals;
