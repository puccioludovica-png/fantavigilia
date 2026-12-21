-- Avvisa solo gli amministratori che possono convalidare la missione.
create function private.notify_mission_claim() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status in ('assigned', 'rejected') and new.status = 'claimed' then
    insert into public.notifications (game_id, user_id, kind, message, screen)
    select new.game_id, a.user_id, 'mission',
      'Una missione segreta è pronta per la convalida nel VAR.', 'admin'
    from public.admin_memberships a
    where a.game_id = new.game_id
      and not exists (
        select 1 from public.player_controls c
        where c.player_id = new.player_id and c.user_id = a.user_id
      );
  end if;
  return new;
end;
$$;

create trigger notify_mission_claim after update of status on public.mission_assignments
for each row execute function private.notify_mission_claim();

revoke all on function private.notify_mission_claim() from public, anon, authenticated;
