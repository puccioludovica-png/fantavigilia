alter table public.games add column presentation_active boolean not null default false;

drop policy mission_assignments_read on public.mission_assignments;
create policy mission_assignments_read on public.mission_assignments for select to authenticated
  using (
    private.controls_player(player_id) or private.is_admin(game_id) or
    (private.is_member(game_id) and exists
      (select 1 from public.games g where g.id = mission_assignments.game_id
        and g.presentation_active))
  );

create function public.start_presentation(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin(p_game_id) then
    raise exception 'Solo il VAR può avviare la premiazione.';
  end if;
  update public.games set presentation_active = true, leaderboard_hidden = false
    where id = p_game_id and state = 'finished'
      and voting_state = 'revealed' and secrets_revealed
      and not presentation_active;
  if not found then
    raise exception 'Concludi la partita e svela votazioni e bonus segreti prima della premiazione.';
  end if;
  insert into public.feed_events (game_id, kind, message)
    values (p_game_id, 'final', 'È iniziata la premiazione finale!');
end;
$$;

revoke all on function public.start_presentation(uuid) from public, anon;
grant execute on function public.start_presentation(uuid) to authenticated;

create or replace function public.reset_test_data(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.admin_memberships
    where game_id = p_game_id and user_id = (select auth.uid()) and role = 'owner'
  ) then raise exception 'Solo l’organizzatrice può azzerare le prove.'; end if;
  if not exists (select 1 from public.games where id = p_game_id and state = 'setup') then
    raise exception 'Puoi azzerare le prove solo prima di avviare la partita.';
  end if;
  delete from private.votes where game_id = p_game_id;
  delete from public.flash_claims where game_id = p_game_id;
  update public.flash_challenges set status = 'draft', starts_at = null, ends_at = null
    where game_id = p_game_id;
  delete from public.wheel_spins where game_id = p_game_id;
  update public.wheel_credits set remaining = 0 where game_id = p_game_id;
  delete from public.secret_awards where game_id = p_game_id;
  delete from public.reports where game_id = p_game_id;
  delete from public.jokers where game_id = p_game_id;
  delete from public.score_entries where game_id = p_game_id and reversal_of is not null;
  delete from public.score_entries where game_id = p_game_id;
  delete from public.mission_assignments where game_id = p_game_id;
  delete from public.feed_events where game_id = p_game_id;
  insert into public.jokers (game_id, player_id)
    select p_game_id, id from public.players where game_id = p_game_id;
  update public.games set leaderboard_hidden = false, wheel_enabled = false,
    voting_state = 'not_started', secrets_revealed = false,
    presentation_active = false where id = p_game_id;
end;
$$;
