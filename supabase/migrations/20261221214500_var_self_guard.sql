-- Niente +3 per un profilo junior gestito da chi segnala; niente appello deciso dal segnalante.
create or replace function private.prevent_duplicate_report() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_interval integer;
begin
  if private.controls_player(new.target_player_id) then
    raise exception 'Non puoi segnalare un profilo che gestisci.';
  end if;
  perform 1 from public.players where id = new.target_player_id for update;
  select min_interval_seconds into v_interval from public.rules where id = new.rule_id;
  if exists (select 1 from public.reports prior_report
    where prior_report.target_player_id = new.target_player_id
      and prior_report.rule_id = new.rule_id
      and prior_report.status in ('pending','approved')
      and prior_report.created_at >= now() - make_interval(secs => greatest(coalesce(v_interval, 0), 120))) then
    raise exception 'Questo episodio è già stato segnalato al VAR. Riprova solo per un episodio successivo.';
  end if;
  return new;
end;
$$;

create function private.prevent_reporter_appeal_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status <> 'pending'
    and exists (select 1 from public.reports r where r.id = new.report_id
      and private.controls_player(r.reporter_player_id)) then
    raise exception 'Il segnalante non può decidere la contestazione.';
  end if;
  return new;
end;
$$;
create trigger prevent_reporter_appeal_review before update of status on public.report_appeals
  for each row execute function private.prevent_reporter_appeal_review();
revoke all on function private.prevent_reporter_appeal_review() from public, anon, authenticated;
