-- Jolly configurabili e missioni gestibili senza scorciatoie sul punteggio.
alter table public.games add column jolly_expires_at timestamptz;
grant update (jolly_expires_at) on public.games to authenticated;

alter table public.rules add column jolly_cancellable boolean not null default true;
alter table public.score_entries add column jolly_cancellable boolean not null default true;

create function private.inherit_jolly_rule() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.source_type = 'report' and new.delta < 0 then
    select r.jolly_cancellable into new.jolly_cancellable
    from public.reports report join public.rules r on r.id = report.rule_id
    where report.id = new.source_id;
  end if;
  return new;
end;
$$;
create trigger inherit_jolly_rule before insert on public.score_entries
  for each row execute function private.inherit_jolly_rule();
revoke all on function private.inherit_jolly_rule() from public, anon, authenticated;

create function public.set_jolly_cancellable(p_score_entry_id uuid, p_cancellable boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_entry public.score_entries%rowtype;
begin
  select * into v_entry from public.score_entries where id = p_score_entry_id for update;
  if v_entry.id is null or not private.is_admin(v_entry.game_id) then
    raise exception 'Solo il VAR può modificare i malus annullabili.';
  end if;
  if v_entry.delta >= 0 or v_entry.visibility <> 'public' or v_entry.reversal_of is not null
    or exists (select 1 from public.score_entries where reversal_of = v_entry.id) then
    raise exception 'Questo punteggio non è un malus disponibile.';
  end if;
  if p_cancellable is null then raise exception 'Scegli se il malus è annullabile.'; end if;
  update public.score_entries set jolly_cancellable = p_cancellable where id = p_score_entry_id;
end;
$$;

create or replace function public.use_jolly(p_score_entry_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_entry public.score_entries%rowtype;
  v_jolly public.jokers%rowtype;
  v_player public.players%rowtype;
begin
  select * into v_entry from public.score_entries where id = p_score_entry_id for update;
  if v_entry.id is null or v_entry.delta >= 0 or v_entry.visibility <> 'public'
     or not v_entry.jolly_cancellable
     or not private.controls_player(v_entry.player_id)
     or not exists (select 1 from public.games where id = v_entry.game_id and state = 'active'
       and (jolly_expires_at is null or now() <= jolly_expires_at)) then
    raise exception 'Questo malus non può essere annullato oppure il Jolly è scaduto.';
  end if;
  if exists (select 1 from public.score_entries where reversal_of = v_entry.id) then
    raise exception 'Questo malus è già stato annullato.';
  end if;
  select * into v_jolly from public.jokers
    where player_id = v_entry.player_id and status = 'available'
    order by granted_at limit 1 for update;
  if v_jolly.id is null then raise exception 'Non hai Jolly disponibili.'; end if;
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

create or replace function public.assign_missions(p_player_id uuid, p_count integer default 3)
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_player public.players%rowtype; v_assigned integer;
begin
  select * into v_player from public.players where id = p_player_id for update;
  if v_player.id is null or not private.is_admin(v_player.game_id) then
    raise exception 'Solo il VAR può assegnare missioni.';
  end if;
  if not exists (select 1 from public.games where id = v_player.game_id and state in ('setup','active')) then
    raise exception 'La partita è conclusa.';
  end if;
  if p_count not between 1 and 3 then raise exception 'Assegna da una a tre missioni.'; end if;
  if exists (select 1 from public.mission_assignments where player_id = p_player_id) then
    raise exception 'Questo partecipante ha già missioni assegnate.';
  end if;
  insert into public.mission_assignments (game_id, player_id, template_id, title, points)
  select v_player.game_id, v_player.id, t.id, t.title, t.points
  from public.mission_templates t
  where t.game_id = v_player.game_id and t.active
    and t.division in ('tutti', v_player.division)
  order by random() limit p_count;
  get diagnostics v_assigned = row_count;
  if v_assigned <> p_count then raise exception 'Non ci sono abbastanza missioni disponibili.'; end if;
  perform private.notify_player(p_player_id, 'mission',
    'Hai ricevuto ' || p_count || ' missioni segrete. Apri la tua dashboard!', 'gioca');
  return v_assigned;
end;
$$;

create function public.assign_missions_to_all(p_game_id uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare v_player record; v_count integer := 0;
begin
  if not private.is_admin(p_game_id) then raise exception 'Solo il VAR può assegnare missioni.'; end if;
  for v_player in select p.id from public.players p
    where p.game_id = p_game_id and not exists
      (select 1 from public.mission_assignments m where m.player_id = p.id)
    order by p.created_at
  loop
    perform public.assign_missions(v_player.id, 3);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create function public.replace_mission(p_assignment_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_assignment public.mission_assignments%rowtype;
        v_player public.players%rowtype;
        v_template public.mission_templates%rowtype;
begin
  select * into v_assignment from public.mission_assignments where id = p_assignment_id for update;
  if v_assignment.id is null or not private.is_admin(v_assignment.game_id) then
    raise exception 'Solo il VAR può cambiare una missione.';
  end if;
  if v_assignment.status not in ('assigned','rejected') then
    raise exception 'Una missione già reclamata o convalidata non può essere sostituita.';
  end if;
  if not exists (select 1 from public.games where id = v_assignment.game_id and state in ('setup','active')) then
    raise exception 'La partita è conclusa.';
  end if;
  select * into v_player from public.players where id = v_assignment.player_id;
  select * into v_template from public.mission_templates t
    where t.game_id = v_assignment.game_id and t.active
      and t.division in ('tutti', v_player.division)
      and t.id is distinct from v_assignment.template_id
      and not exists (select 1 from public.mission_assignments other
        where other.player_id = v_assignment.player_id and other.template_id = t.id)
    order by random() limit 1;
  if v_template.id is null then raise exception 'Non ci sono altre missioni disponibili.'; end if;
  update public.mission_assignments set template_id = v_template.id,
    title = v_template.title, points = v_template.points, status = 'assigned',
    claim_note = null, claimed_at = null, reviewed_at = null, reviewed_by = null
    where id = p_assignment_id;
  perform private.notify_player(v_assignment.player_id, 'mission',
    'Il VAR ha sostituito una tua missione segreta. Guarda la dashboard.', 'gioca');
end;
$$;

create or replace function public.review_mission(p_assignment_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_assignment public.mission_assignments%rowtype; v_player public.players%rowtype;
begin
  select * into v_assignment from public.mission_assignments where id = p_assignment_id for update;
  if v_assignment.id is null or not private.is_admin(v_assignment.game_id) then
    raise exception 'Solo il VAR può convalidare missioni.';
  end if;
  if private.controls_player(v_assignment.player_id) then
    raise exception 'Un altro amministratore deve verificare questa missione.';
  end if;
  if v_assignment.status <> 'claimed' then raise exception 'Questa missione non è in attesa.'; end if;
  if not exists (select 1 from public.games where id = v_assignment.game_id and state = 'active') then
    raise exception 'La partita non è in corso.';
  end if;
  if p_approve is null then raise exception 'Scegli approva o rifiuta.'; end if;
  update public.mission_assignments
    set status = case when p_approve then 'approved' else 'rejected' end,
        reviewed_at = now(), reviewed_by = (select auth.uid())
    where id = p_assignment_id;
  if p_approve then
    select * into v_player from public.players where id = v_assignment.player_id;
    insert into public.score_entries
      (game_id, player_id, delta, source_type, source_id, created_by)
      values (v_assignment.game_id, v_assignment.player_id,
              v_assignment.points, 'mission', v_assignment.id, (select auth.uid()));
    insert into public.feed_events (game_id, kind, message)
      values (v_assignment.game_id, 'mission',
        v_player.nickname || ' ha completato una missione segreta. +' ||
        v_assignment.points || ' punti!');
  end if;
end;
$$;

revoke all on function public.set_jolly_cancellable(uuid,boolean),
  public.assign_missions_to_all(uuid), public.replace_mission(uuid) from public, anon;
grant execute on function public.set_jolly_cancellable(uuid,boolean),
  public.assign_missions_to_all(uuid), public.replace_mission(uuid) to authenticated;
