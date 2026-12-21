-- Prova completa azzerabile; la partita ufficiale non può essere ripristinata.
alter table public.games
  add column practice_mode boolean not null default false,
  add column official_started_at timestamptz,
  add constraint games_practice_not_official check (not practice_mode or official_started_at is null);

revoke update (state) on public.games from authenticated;

create function public.start_practice(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.admin_memberships
    where game_id = p_game_id and user_id = (select auth.uid()) and role = 'owner') then
    raise exception 'Solo l’organizzatrice può avviare la prova.';
  end if;
  if exists (select 1 from public.score_entries where game_id = p_game_id)
    or exists (select 1 from public.outfit_claims where game_id = p_game_id)
    or exists (select 1 from public.mission_assignments where game_id = p_game_id)
    or exists (select 1 from public.reports where game_id = p_game_id) then
    raise exception 'Sono già presenti punti o dichiarazioni: azzera le prove prima di iniziare una nuova simulazione.';
  end if;
  update public.games set state = 'active', practice_mode = true
    where id = p_game_id and state = 'setup' and not practice_mode
      and official_started_at is null;
  if not found then raise exception 'La prova non può essere avviata in questo momento.'; end if;
  insert into public.feed_events (game_id, kind, message)
    values (p_game_id, 'game', 'Prova generale avviata. I punti di questa simulazione saranno azzerati.');
end;
$$;

create function public.start_official_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.admin_memberships
    where game_id = p_game_id and user_id = (select auth.uid()) and role = 'owner') then
    raise exception 'Solo l’organizzatrice può avviare la partita ufficiale.';
  end if;
  update public.games set state = 'active', official_started_at = now()
    where id = p_game_id and state = 'setup' and not practice_mode
      and official_started_at is null;
  if not found then raise exception 'La partita ufficiale è già iniziata o la prova è ancora attiva.'; end if;
  insert into public.feed_events (game_id, kind, message)
    values (p_game_id, 'game', 'La partita ufficiale di FantaVigilia è iniziata!');
end;
$$;

create function public.finish_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin(p_game_id) then
    raise exception 'Solo il VAR può concludere la partita.';
  end if;
  update public.games set state = 'finished'
    where id = p_game_id and state = 'active';
  if not found then raise exception 'La partita non è in corso.'; end if;
  insert into public.feed_events (game_id, kind, message)
    values (p_game_id, 'game', 'La partita è conclusa. È il momento del verdetto!');
end;
$$;

revoke all on function public.start_practice(uuid), public.start_official_game(uuid),
  public.finish_game(uuid) from public, anon;
grant execute on function public.start_practice(uuid), public.start_official_game(uuid),
  public.finish_game(uuid) to authenticated;

create policy report_evidence_admin_delete on storage.objects
for delete to authenticated using (
  bucket_id = 'report-evidence' and exists (
    select 1 from public.players p
    where p.id = ((storage.foldername(name))[2])::uuid
      and p.game_id = ((storage.foldername(name))[1])::uuid
      and private.is_admin(p.game_id)
  )
);

create or replace function public.reset_test_data(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.admin_memberships
    where game_id = p_game_id and user_id = (select auth.uid()) and role = 'owner') then
    raise exception 'Solo l’organizzatrice può azzerare le prove.';
  end if;
  perform 1 from public.games where id = p_game_id for update;
  if not exists (select 1 from public.games where id = p_game_id
    and official_started_at is null and (state = 'setup' or practice_mode)) then
    raise exception 'La partita ufficiale non può essere azzerata.';
  end if;
  delete from private.votes where game_id = p_game_id;
  delete from public.flash_claims where game_id = p_game_id;
  update public.flash_challenges set status = 'draft', starts_at = null, ends_at = null
    where game_id = p_game_id;
  delete from public.wheel_spins where game_id = p_game_id;
  update public.wheel_credits set remaining = 0 where game_id = p_game_id;
  delete from public.secret_awards where game_id = p_game_id;
  delete from public.reports where game_id = p_game_id;
  delete from public.outfit_claims where game_id = p_game_id;
  delete from public.jokers where game_id = p_game_id;
  delete from public.score_entries where game_id = p_game_id and reversal_of is not null;
  delete from public.score_entries where game_id = p_game_id;
  delete from public.mission_assignments where game_id = p_game_id;
  delete from public.feed_events where game_id = p_game_id;
  delete from public.notifications where game_id = p_game_id;
  insert into public.jokers (game_id, player_id)
    select p_game_id, id from public.players where game_id = p_game_id;
  update public.games set state = 'setup', practice_mode = false,
    leaderboard_hidden = false, wheel_enabled = false,
    voting_state = 'not_started', secrets_revealed = false,
    presentation_active = false where id = p_game_id;
end;
$$;
