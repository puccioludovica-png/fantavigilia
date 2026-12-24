-- Il cambio di costume è un episodio della serata, non un elemento iniziale.
update public.rules
set category = 'comportamenti'
where category = 'outfit' and title = 'Cambio di costume';

-- Le altre regole di outfit passano solo dalla checklist convalidata dal VAR.
create or replace function public.submit_report(
  p_reporter_player_id uuid,
  p_target_player_id uuid,
  p_rule_id uuid,
  p_note text default null,
  p_evidence_path text default null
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
     or not v_rule.active or v_rule.category = 'outfit'
     or v_rule.applies_to not in ('tutti', v_target.division)
     or not exists (select 1 from public.games where id = v_reporter.game_id and state = 'active') then
    raise exception 'Segnalazione non valida.';
  end if;
  if p_note is not null and pg_catalog.length(p_note) > 1000 then
    raise exception 'La descrizione è troppo lunga.';
  end if;
  if p_evidence_path is not null and (
    not pg_catalog.starts_with(p_evidence_path, v_reporter.game_id::text || '/' || v_reporter.id::text || '/')
    or not exists (select 1 from storage.objects
      where bucket_id = 'report-evidence' and name = p_evidence_path)
  ) then
    raise exception 'Foto della segnalazione non valida.';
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
    (game_id, reporter_player_id, target_player_id, rule_id, note, evidence_path)
    values (v_reporter.game_id, p_reporter_player_id, p_target_player_id,
            p_rule_id, nullif(pg_catalog.btrim(p_note), ''), p_evidence_path)
    returning id into v_report_id;
  return v_report_id;
end;
$$;

revoke all on function public.submit_report(uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.submit_report(uuid, uuid, uuid, text, text) to authenticated;
