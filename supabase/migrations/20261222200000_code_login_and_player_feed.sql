-- Il codice adulto resta la chiave personale per recuperare il profilo su un altro browser.
create or replace function public.login_with_code(p_code text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_code text := upper(pg_catalog.regexp_replace(pg_catalog.btrim(p_code), '[^A-Za-z0-9]', '', 'g'));
  v_invitation record;
  v_player_id uuid;
begin
  if v_user_id is null then raise exception 'Accedi prima di usare il codice.'; end if;
  if pg_catalog.length(v_code) <> 14 then raise exception 'Il codice deve avere 14 caratteri.'; end if;
  select id, game_id, used_by, division, revoked_at into v_invitation
  from private.invitation_codes
  where code_hash = pg_catalog.encode(extensions.digest(v_code::bytea, 'sha256'), 'hex')
  for update;
  if not found or v_invitation.revoked_at is not null then
    raise exception 'Codice non valido.';
  end if;
  if v_invitation.division <> 'adulti' then
    raise exception 'Il profilo junior si apre dal telefono dell’adulto che lo gestisce.';
  end if;
  if v_invitation.used_by is null then
    raise exception 'CODICE_DA_REGISTRARE';
  end if;
  select p.id into v_player_id
  from public.players p join public.player_controls c on c.player_id = p.id
  where p.game_id = v_invitation.game_id and p.division = 'adulti'
    and c.user_id = v_invitation.used_by;
  if v_player_id is null then raise exception 'Profilo non trovato per questo codice.'; end if;
  if v_invitation.used_by = v_user_id then return v_player_id; end if;
  if exists (
    select 1 from public.player_controls c join public.players p on p.id = c.player_id
    where c.user_id = v_user_id and p.game_id = v_invitation.game_id
  ) then raise exception 'Su questo dispositivo è già aperto un altro profilo della partita.'; end if;

  update public.player_controls set user_id = v_user_id
  where user_id = v_invitation.used_by and player_id in
    (select id from public.players where game_id = v_invitation.game_id);
  update public.admin_memberships set user_id = v_user_id
  where game_id = v_invitation.game_id and user_id = v_invitation.used_by;
  update public.notifications set user_id = v_user_id
  where game_id = v_invitation.game_id and user_id = v_invitation.used_by;
  update private.invitation_codes set used_by = v_user_id
  where game_id = v_invitation.game_id and used_by = v_invitation.used_by;
  return v_player_id;
end;
$$;
revoke all on function public.login_with_code(text) from public, anon;
grant execute on function public.login_with_code(text) to authenticated;

-- I messaggi degli invitati usano lo stesso feed, ma soltanto le funzioni qui sotto
-- possono scriverli o nasconderli. Nessun partecipante può creare eventi di punteggio.
alter table public.feed_events add column author_player_id uuid references public.players(id);

create function public.post_feed_message(p_player_id uuid, p_message text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_game_id uuid;
  v_body text := pg_catalog.btrim(p_message);
  v_id uuid;
begin
  select p.game_id into v_game_id from public.players p
  join public.player_controls c on c.player_id = p.id
  where p.id = p_player_id and c.user_id = (select auth.uid());
  if v_game_id is null then raise exception 'Non puoi scrivere per questo profilo.'; end if;
  if pg_catalog.char_length(v_body) not between 2 and 280 then
    raise exception 'Scrivi un messaggio tra 2 e 280 caratteri.';
  end if;
  if exists (select 1 from public.feed_events
    where author_player_id = p_player_id and created_at > now() - interval '15 seconds') then
    raise exception 'Aspetta qualche secondo prima di scrivere di nuovo.';
  end if;
  insert into public.feed_events (game_id, kind, message, author_player_id)
    values (v_game_id, 'player', v_body, p_player_id) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.post_feed_message(uuid, text) from public, anon;
grant execute on function public.post_feed_message(uuid, text) to authenticated;

create function public.hide_feed_message(p_event_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.feed_events set visibility = 'hidden'
  where id = p_event_id and kind = 'player'
    and exists (select 1 from public.admin_memberships a
      where a.game_id = feed_events.game_id and a.user_id = (select auth.uid()));
  if not found then raise exception 'Messaggio non trovato o accesso negato.'; end if;
end;
$$;
revoke all on function public.hide_feed_message(uuid) from public, anon;
grant execute on function public.hide_feed_message(uuid) to authenticated;
