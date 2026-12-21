-- Le attività inserite in preparazione possono far parte della prova.
-- Solo l'organizzatrice può avviarla; l'azzeramento resta un'azione separata.
create or replace function public.start_practice(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.admin_memberships
    where game_id = p_game_id and user_id = (select auth.uid()) and role = 'owner'
  ) then
    raise exception 'Solo l’organizzatrice può avviare la prova.';
  end if;

  update public.games set state = 'active', practice_mode = true
    where id = p_game_id and state = 'setup' and not practice_mode
      and official_started_at is null;
  if not found then
    raise exception 'La prova non può essere avviata in questo momento.';
  end if;

  insert into public.feed_events (game_id, kind, message)
    values (p_game_id, 'game',
      'Prova generale avviata. Anche le attività già presenti fanno parte della simulazione e saranno azzerate con essa.');
end;
$$;

revoke all on function public.start_practice(uuid) from public, anon;
grant execute on function public.start_practice(uuid) to authenticated;
