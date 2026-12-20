-- Un codice personale consente di creare un profilo senza email.
alter table private.invitation_codes
  add column division text not null default 'adulti'
    check (division in ('adulti', 'junior')),
  add column label text check (char_length(label) <= 80);

create or replace function public.join_game(
  p_code text,
  p_nickname text,
  p_holiday text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation record;
  v_player_id uuid;
  v_user_id uuid := (select auth.uid());
  v_code text := upper(pg_catalog.regexp_replace(pg_catalog.btrim(p_code), '[^A-Za-z0-9]', '', 'g'));
begin
  if v_user_id is null then
    raise exception 'Accedi prima di usare il codice.';
  end if;
  if pg_catalog.length(v_code) <> 14 then
    raise exception 'Il codice deve avere 14 caratteri.';
  end if;
  if pg_catalog.length(pg_catalog.btrim(p_nickname)) not between 1 and 32
     or pg_catalog.length(pg_catalog.btrim(p_holiday)) not between 2 and 50 then
    raise exception 'Controlla nome e festività.';
  end if;
  if pg_catalog.lower(pg_catalog.btrim(p_holiday)) in ('natale', 'christmas', 'xmas') then
    raise exception 'Scegli una festa diversa dal Natale.';
  end if;

  select i.id, i.game_id, i.division, i.used_by, i.revoked_at, g.state
    into v_invitation
  from private.invitation_codes i
  join public.games g on g.id = i.game_id
  where i.code_hash = pg_catalog.encode(extensions.digest(v_code::bytea, 'sha256'), 'hex')
  for update of i;

  if not found or v_invitation.used_by is not null or v_invitation.revoked_at is not null then
    raise exception 'Codice non valido o già utilizzato.';
  end if;
  if v_invitation.state = 'finished' then
    raise exception 'La partita è terminata.';
  end if;
  if v_invitation.division = 'junior'
     and not private.is_member(v_invitation.game_id) then
    raise exception 'Un adulto deve entrare prima di registrare un junior.';
  end if;
  if v_invitation.division = 'adulti' and exists (
    select 1 from public.player_controls c
    join public.players p on p.id = c.player_id
    where c.user_id = v_user_id and p.game_id = v_invitation.game_id
      and p.division = 'adulti'
  ) then
    raise exception 'Hai già un profilo adulto in questa partita.';
  end if;

  insert into public.players (game_id, nickname, holiday, division)
    values (v_invitation.game_id, pg_catalog.btrim(p_nickname),
            pg_catalog.btrim(p_holiday), v_invitation.division)
    returning id into v_player_id;
  insert into public.player_controls (player_id, user_id)
    values (v_player_id, v_user_id);
  insert into public.jokers (game_id, player_id)
    values (v_invitation.game_id, v_player_id);
  update private.invitation_codes
    set used_by = v_user_id, used_at = now()
    where id = v_invitation.id;
  return v_player_id;
end;
$$;

revoke all on function public.join_game(text, text, text) from public, anon;
grant execute on function public.join_game(text, text, text) to authenticated;

do $$
declare
  v_game_id uuid;
begin
  insert into public.games (title, state, starts_at)
    values ('FantaVigilia 2026', 'setup', '2026-12-24 19:00:00+01')
    returning id into v_game_id;

  insert into public.rules
    (game_id, category, title, points, once_per_player, applies_to)
  values
    (v_game_id, 'outfit', 'Maglione', -5, true, 'adulti'),
    (v_game_id, 'outfit', 'Cappello brutto', 5, true, 'adulti'),
    (v_game_id, 'outfit', 'Lenti a contatto', 10, true, 'adulti'),
    (v_game_id, 'outfit', 'Parrucca', 10, true, 'adulti'),
    (v_game_id, 'outfit', 'Costume gonfiabile', 20, true, 'adulti'),
    (v_game_id, 'outfit', 'Outfit fatto a mano', 15, true, 'adulti'),
    (v_game_id, 'outfit', 'Maglione natalizio', -20, true, 'adulti'),
    (v_game_id, 'outfit', 'Cambio di costume', 15, false, 'adulti'),
    (v_game_id, 'parole', 'Pronuncia la parola Natale', -5, false, 'adulti'),
    (v_game_id, 'parole', 'Dice Buon Natale', -15, false, 'adulti'),
    (v_game_id, 'parole', 'Da gennaio mi metto a dieta', -10, false, 'adulti'),
    (v_game_id, 'parole', 'Augura buona Pasqua', 10, false, 'adulti'),
    (v_game_id, 'parole', 'Ma quando ti sposi?', -20, false, 'adulti'),
    (v_game_id, 'comportamenti', 'Fa partire una canzone natalizia', -15, false, 'adulti'),
    (v_game_id, 'comportamenti', 'Organizza un trenino', 10, false, 'adulti'),
    (v_game_id, 'comportamenti', 'Brindisi alla propria festività', 10, false, 'adulti'),
    (v_game_id, 'comportamenti', 'Parla di lavoro', -10, false, 'adulti'),
    (v_game_id, 'comportamenti', 'Fa cantare Tanti auguri fuori compleanno', 20, false, 'adulti'),
    (v_game_id, 'junior', 'Interpreta il proprio personaggio', 10, false, 'junior'),
    (v_game_id, 'junior', 'Fa ridere tre invitati', 10, false, 'junior'),
    (v_game_id, 'junior', 'Partecipa a un ballo di gruppo', 10, false, 'junior');

  insert into public.mission_templates (game_id, title, points, division)
  values
    (v_game_id, 'Fai dire a qualcuno la parola ornitorinco', 20, 'adulti'),
    (v_game_id, 'Fatti offrire un mandarino senza chiederlo', 20, 'adulti'),
    (v_game_id, 'Fai partire un applauso senza spiegarne il motivo', 20, 'adulti'),
    (v_game_id, 'Convinci qualcuno a farsi una foto in posa imbarazzante', 20, 'adulti'),
    (v_game_id, 'Scambia un accessorio del costume con un altro invitato', 20, 'adulti'),
    (v_game_id, 'Nomina un Teletubbies in una conversazione seria', 20, 'adulti'),
    (v_game_id, 'Fatti chiedere da tre persone diverse: Ma stai bene?', 20, 'adulti'),
    (v_game_id, 'Fai inventare un nome per una nuova festa', 15, 'junior'),
    (v_game_id, 'Convinci un adulto a fare un ballo buffo', 15, 'junior');
end;
$$;
