insert into public.mission_templates (game_id, title, points, division)
select id, 'Fai inventare a un invitato un saluto per la tua festa', 15, 'junior'
from public.games where title = 'FantaVigilia 2026';

create function public.assign_missions(p_player_id uuid, p_count integer default 3)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_player public.players%rowtype;
  v_assigned integer;
begin
  select * into v_player from public.players where id = p_player_id for update;
  if v_player.id is null or not private.is_admin(v_player.game_id) then
    raise exception 'Solo il VAR può assegnare missioni.';
  end if;
  if p_count not between 1 and 3 then
    raise exception 'Assegna da una a tre missioni.';
  end if;
  if exists (select 1 from public.mission_assignments where player_id = p_player_id) then
    raise exception 'Questo partecipante ha già missioni assegnate.';
  end if;
  insert into public.mission_assignments
    (game_id, player_id, template_id, title, points)
  select v_player.game_id, v_player.id, t.id, t.title, t.points
  from public.mission_templates t
  where t.game_id = v_player.game_id and t.active
    and t.division in ('tutti', v_player.division)
  order by random() limit p_count;
  get diagnostics v_assigned = row_count;
  if v_assigned <> p_count then
    raise exception 'Non ci sono abbastanza missioni disponibili.';
  end if;
  return v_assigned;
end;
$$;

create function public.claim_mission(p_assignment_id uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_assignment public.mission_assignments%rowtype;
begin
  select * into v_assignment from public.mission_assignments
    where id = p_assignment_id for update;
  if v_assignment.id is null or not private.controls_player(v_assignment.player_id)
     or v_assignment.status not in ('assigned', 'rejected')
     or not exists (select 1 from public.games where id = v_assignment.game_id and state = 'active') then
    raise exception 'Questa missione non può essere inviata al VAR.';
  end if;
  if p_note is not null and pg_catalog.length(p_note) > 1000 then
    raise exception 'La descrizione è troppo lunga.';
  end if;
  update public.mission_assignments
    set status = 'claimed', claim_note = nullif(pg_catalog.btrim(p_note), ''),
        claimed_at = now(), reviewed_at = null, reviewed_by = null
    where id = p_assignment_id;
end;
$$;

create function public.review_mission(p_assignment_id uuid, p_approve boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_assignment public.mission_assignments%rowtype;
  v_player public.players%rowtype;
begin
  select * into v_assignment from public.mission_assignments
    where id = p_assignment_id for update;
  if v_assignment.id is null or not private.is_admin(v_assignment.game_id) then
    raise exception 'Solo il VAR può convalidare missioni.';
  end if;
  if v_assignment.status <> 'claimed' then
    raise exception 'Questa missione non è in attesa.';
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

revoke all on function public.assign_missions(uuid, integer),
  public.claim_mission(uuid, text), public.review_mission(uuid, boolean)
  from public, anon;
grant execute on function public.assign_missions(uuid, integer),
  public.claim_mission(uuid, text), public.review_mission(uuid, boolean)
  to authenticated;
