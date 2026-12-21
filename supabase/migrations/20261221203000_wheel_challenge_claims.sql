-- Le sfide della Ruota entrano nel VAR soltanto dopo la dichiarazione del giocatore.
alter table public.wheel_spins drop constraint wheel_spins_status_check;
alter table public.wheel_spins add constraint wheel_spins_status_check
  check (status in ('applied','offered','pending','approved','rejected'));
alter table public.wheel_spins add column claim_note text check (char_length(claim_note) <= 500);

create function private.offer_wheel_challenge() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.action = 'challenge' and new.status = 'pending' then new.status := 'offered'; end if;
  return new;
end;
$$;
create trigger offer_wheel_challenge before insert on public.wheel_spins
  for each row execute function private.offer_wheel_challenge();
revoke all on function private.offer_wheel_challenge() from public, anon, authenticated;

create function public.claim_wheel_challenge(p_spin_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_spin public.wheel_spins%rowtype;
begin
  select * into v_spin from public.wheel_spins where id = p_spin_id for update;
  if v_spin.id is null or not private.controls_player(v_spin.player_id)
    or v_spin.action <> 'challenge' or v_spin.status <> 'offered'
    or not exists (select 1 from public.games where id = v_spin.game_id and state = 'active') then
    raise exception 'Questa sfida non può essere inviata al VAR.';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'La descrizione è troppo lunga.';
  end if;
  update public.wheel_spins set status = 'pending', claim_note = nullif(btrim(p_note), '')
    where id = p_spin_id;
end;
$$;

create or replace function public.review_wheel_challenge(p_spin_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_spin public.wheel_spins%rowtype; v_player public.players%rowtype;
begin
  select * into v_spin from public.wheel_spins where id = p_spin_id for update;
  if v_spin.id is null or not private.is_admin(v_spin.game_id) then
    raise exception 'Solo il VAR può convalidare la sfida.';
  end if;
  if private.controls_player(v_spin.player_id) then
    raise exception 'L’altro amministratore deve verificare la tua sfida.';
  end if;
  if v_spin.action <> 'challenge' or v_spin.status <> 'pending' or p_approve is null then
    raise exception 'Questa sfida non è in attesa.';
  end if;
  if not exists (select 1 from public.games where id = v_spin.game_id and state = 'active') then
    raise exception 'La partita non è in corso.';
  end if;
  update public.wheel_spins
    set status = case when p_approve then 'approved' else 'rejected' end,
        reviewed_at = now(), reviewed_by = (select auth.uid())
    where id = p_spin_id;
  if p_approve then
    select * into v_player from public.players where id = v_spin.player_id;
    insert into public.score_entries
      (game_id,player_id,delta,source_type,source_id,created_by)
      values (v_spin.game_id,v_spin.player_id,v_spin.points,'wheel',p_spin_id,(select auth.uid()));
    insert into public.feed_events (game_id,kind,message)
      values (v_spin.game_id,'wheel',v_player.nickname || ' ha superato la sfida della Ruota: ' ||
        v_spin.title || ' (' || v_spin.points || ' punti).');
  end if;
end;
$$;
revoke all on function public.claim_wheel_challenge(uuid,text) from public, anon;
grant execute on function public.claim_wheel_challenge(uuid,text) to authenticated;
