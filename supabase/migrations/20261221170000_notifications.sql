-- Avvisi privati e persistenti, leggibili anche dopo aver riaperto il sito.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (char_length(kind) between 2 and 40),
  message text not null check (char_length(message) between 2 and 500),
  screen text not null default 'gioca' check (screen in ('gioca','feed','var','outfit','ruota','lampo','vota','finale')),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index notifications_game_id_idx on public.notifications (game_id);
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select, update (read_at) on public.notifications to authenticated;
create policy notifications_own_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_own_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function private.notify_player(p_player_id uuid, p_kind text, p_message text, p_screen text)
returns void language sql security definer set search_path = ''
as $$
  insert into public.notifications (game_id, user_id, kind, message, screen)
  select p.game_id, c.user_id, p_kind, p_message, p_screen
  from public.players p join public.player_controls c on c.player_id = p.id
  where p.id = p_player_id;
$$;

create function private.notify_public_feed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.visibility = 'public' and new.kind in
    ('announcement','flash','vote','secret','final','wheel','game') then
    insert into public.notifications (game_id, user_id, kind, message, screen)
    select new.game_id, recipients.user_id, new.kind, new.message,
      case new.kind
        when 'announcement' then 'feed'
        when 'flash' then 'lampo'
        when 'vote' then 'vota'
        when 'final' then 'finale'
        when 'wheel' then 'ruota'
        else 'gioca'
      end
    from (select distinct c.user_id from public.player_controls c
      join public.players p on p.id = c.player_id where p.game_id = new.game_id) recipients;
  end if;
  return new;
end;
$$;
create trigger notify_public_feed after insert on public.feed_events
  for each row execute function private.notify_public_feed();

create function private.notify_report_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status in ('approved','rejected') then
    perform private.notify_player(new.reporter_player_id, 'var',
      case when new.status = 'approved'
        then 'Il VAR ha approvato la tua segnalazione: +3 punti per te.'
        else 'Il VAR ha rifiutato la tua segnalazione.' end, 'var');
  end if;
  return new;
end;
$$;
create trigger notify_report_review after update of status on public.reports
  for each row execute function private.notify_report_review();

create function private.notify_mission_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'claimed' and new.status in ('approved','rejected') then
    perform private.notify_player(new.player_id, 'mission',
      case when new.status = 'approved'
        then 'Missione convalidata dal VAR: +' || new.points || ' punti.'
        else 'Missione non convalidata. Puoi riprovare.' end, 'gioca');
  end if;
  return new;
end;
$$;
create trigger notify_mission_review after update of status on public.mission_assignments
  for each row execute function private.notify_mission_review();

create function private.notify_outfit_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status in ('approved','rejected') then
    perform private.notify_player(new.player_id, 'outfit',
      case when new.status = 'approved'
        then 'Il VAR ha convalidato il tuo outfit. I punti sono in classifica.'
        else 'Il VAR ti chiede di rivedere la checklist dell’outfit.' end, 'outfit');
  end if;
  return new;
end;
$$;
create trigger notify_outfit_review after update of status on public.outfit_claims
  for each row execute function private.notify_outfit_review();

create function private.notify_flash_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status in ('approved','rejected') then
    perform private.notify_player(new.captain_player_id, 'flash',
      case when new.status = 'approved'
        then 'Il VAR ha convalidato il tuo Bonus Lampo.'
        else 'Il VAR ha rifiutato il tuo Bonus Lampo.' end, 'lampo');
  end if;
  return new;
end;
$$;
create trigger notify_flash_review after update of status on public.flash_claims
  for each row execute function private.notify_flash_review();

create function private.notify_wheel_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status in ('approved','rejected') then
    perform private.notify_player(new.player_id, 'wheel',
      case when new.status = 'approved'
        then 'Sfida della Ruota convalidata: +' || new.points || ' punti.'
        else 'La sfida della Ruota non è stata convalidata.' end, 'ruota');
  end if;
  return new;
end;
$$;
create trigger notify_wheel_review after update of status on public.wheel_spins
  for each row execute function private.notify_wheel_review();

create function private.notify_wheel_opened() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.wheel_enabled = false and new.wheel_enabled = true and new.state = 'active' then
    insert into public.feed_events (game_id, kind, message)
      values (new.id, 'wheel', 'La Ruota della Sfortuna è stata attivata!');
  end if;
  return new;
end;
$$;
create trigger notify_wheel_opened after update of wheel_enabled on public.games
  for each row execute function private.notify_wheel_opened();

revoke all on function private.notify_player(uuid,text,text,text),
  private.notify_public_feed(), private.notify_report_review(),
  private.notify_mission_review(), private.notify_outfit_review(),
  private.notify_flash_review(), private.notify_wheel_review(),
  private.notify_wheel_opened() from public, anon, authenticated;

alter publication supabase_realtime add table public.notifications;
