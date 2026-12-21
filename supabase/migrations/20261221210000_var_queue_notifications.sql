-- La campanella porta direttamente al Pannello VAR quando arriva una richiesta.
alter table public.notifications drop constraint notifications_screen_check;
alter table public.notifications add constraint notifications_screen_check
  check (screen in ('gioca','feed','var','outfit','ruota','lampo','vota','finale','admin'));

create function private.notify_admin_queue(p_game_id uuid, p_message text)
returns void language sql security definer set search_path = ''
as $$
  insert into public.notifications (game_id,user_id,kind,message,screen)
  select p_game_id, a.user_id, 'var', p_message, 'admin'
  from public.admin_memberships a where a.game_id = p_game_id;
$$;

create function private.notify_new_report() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.notify_admin_queue(new.game_id, 'Nuova segnalazione da verificare nel VAR.');
  return new;
end;
$$;
create trigger notify_new_report after insert on public.reports
  for each row execute function private.notify_new_report();

create function private.notify_new_appeal() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.notify_admin_queue(new.game_id, 'Nuova contestazione da decidere nel VAR.');
  return new;
end;
$$;
create trigger notify_new_appeal after insert on public.report_appeals
  for each row execute function private.notify_new_appeal();

create function private.notify_wheel_claim() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'offered' and new.status = 'pending' then
    perform private.notify_admin_queue(new.game_id, 'Una sfida della Ruota è pronta per il VAR.');
  end if;
  return new;
end;
$$;
create trigger notify_wheel_claim after update of status on public.wheel_spins
  for each row execute function private.notify_wheel_claim();

revoke all on function private.notify_admin_queue(uuid,text),
  private.notify_new_report(), private.notify_new_appeal(),
  private.notify_wheel_claim() from public, anon, authenticated;
