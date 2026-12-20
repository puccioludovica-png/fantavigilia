create unique index reports_one_pending_per_reporter_target_rule
  on public.reports (reporter_player_id, target_player_id, rule_id)
  where status = 'pending';

create function public.post_announcement(p_game_id uuid, p_message text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_event_id uuid;
begin
  if not private.is_admin(p_game_id) then
    raise exception 'Solo il VAR può pubblicare annunci.';
  end if;
  if pg_catalog.length(pg_catalog.btrim(p_message)) not between 3 and 400 then
    raise exception 'Scrivi un annuncio da 3 a 400 caratteri.';
  end if;
  insert into public.feed_events (game_id, kind, message)
    values (p_game_id, 'announcement', pg_catalog.btrim(p_message))
    returning id into v_event_id;
  return v_event_id;
end;
$$;

create function public.grant_jolly(p_player_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_player public.players%rowtype;
  v_jolly_id uuid;
begin
  select * into v_player from public.players where id = p_player_id;
  if v_player.id is null or not private.is_admin(v_player.game_id) then
    raise exception 'Solo il VAR può regalare Jolly.';
  end if;
  insert into public.jokers (game_id, player_id)
    values (v_player.game_id, p_player_id) returning id into v_jolly_id;
  insert into public.feed_events (game_id, kind, message)
    values (v_player.game_id, 'jolly', v_player.nickname || ' ha ricevuto un Jolly extra!');
  return v_jolly_id;
end;
$$;

create function public.reset_test_data(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.admin_memberships
    where game_id = p_game_id and user_id = (select auth.uid()) and role = 'owner'
  ) then
    raise exception 'Solo l’organizzatrice può azzerare le prove.';
  end if;
  if not exists (select 1 from public.games where id = p_game_id and state = 'setup') then
    raise exception 'Puoi azzerare le prove solo prima di avviare la partita.';
  end if;
  delete from public.reports where game_id = p_game_id;
  delete from public.jokers where game_id = p_game_id;
  delete from public.score_entries where game_id = p_game_id and reversal_of is not null;
  delete from public.score_entries where game_id = p_game_id;
  delete from public.mission_assignments where game_id = p_game_id;
  delete from public.feed_events where game_id = p_game_id;
  insert into public.jokers (game_id, player_id)
    select p_game_id, id from public.players where game_id = p_game_id;
  update public.games set leaderboard_hidden = false where id = p_game_id;
end;
$$;

revoke all on function public.post_announcement(uuid, text),
  public.grant_jolly(uuid), public.reset_test_data(uuid) from public, anon;
grant execute on function public.post_announcement(uuid, text),
  public.grant_jolly(uuid), public.reset_test_data(uuid) to authenticated;
