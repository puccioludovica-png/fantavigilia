-- OLD è una variabile implicita del trigger: usare un alias distinto.
create or replace function private.prevent_duplicate_report() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_interval integer;
begin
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
