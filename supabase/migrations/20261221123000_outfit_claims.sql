-- La checklist iniziale produce un totale provvisorio; il VAR convalida i singoli elementi.
alter table public.score_entries drop constraint score_entries_source_type_check;
alter table public.score_entries add constraint score_entries_source_type_check
  check (source_type in ('report', 'mission', 'jolly', 'manual', 'wheel', 'flash', 'secret', 'outfit'));

create table public.outfit_claims (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null unique references public.players(id) on delete cascade,
  declared_rule_ids uuid[] not null default '{}'::uuid[] check (cardinality(declared_rule_ids) <= 20),
  approved_rule_ids uuid[] not null default '{}'::uuid[] check (cardinality(approved_rule_ids) <= 20),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);
create index outfit_claims_game_status_idx on public.outfit_claims (game_id, status, created_at);
alter table public.outfit_claims enable row level security;
revoke all on public.outfit_claims from public, anon, authenticated;
grant select on public.outfit_claims to authenticated;
create policy outfit_claims_read on public.outfit_claims for select to authenticated
  using (private.controls_player(player_id) or private.is_admin(game_id));

create function public.submit_outfit_claim(p_player_id uuid, p_rule_ids uuid[])
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_player public.players%rowtype;
  v_claim_id uuid;
begin
  select * into v_player from public.players where id = p_player_id for update;
  if v_player.id is null or not private.controls_player(p_player_id) then
    raise exception 'Puoi dichiarare solo il tuo outfit.';
  end if;
  if not exists (select 1 from public.games where id = v_player.game_id and state <> 'finished') then
    raise exception 'La partita è terminata.';
  end if;
  if p_rule_ids is null or cardinality(p_rule_ids) > 20 or
     cardinality(p_rule_ids) <> (select count(distinct item.id) from unnest(p_rule_ids) as item(id)) then
    raise exception 'Controlla gli elementi selezionati.';
  end if;
  if exists (
    select 1 from unnest(p_rule_ids) as item(id)
    left join public.rules r on r.id = item.id
    where r.id is null or r.game_id <> v_player.game_id or r.category <> 'outfit'
      or not r.once_per_player or not r.active
      or r.applies_to not in ('tutti', v_player.division)
  ) then raise exception 'Uno degli elementi non è disponibile per questo profilo.'; end if;

  insert into public.outfit_claims (game_id, player_id, declared_rule_ids)
    values (v_player.game_id, p_player_id, p_rule_ids)
    on conflict (player_id) do update set
      declared_rule_ids = excluded.declared_rule_ids,
      approved_rule_ids = '{}'::uuid[], status = 'pending',
      reviewed_at = null, reviewed_by = null
    where public.outfit_claims.status <> 'approved'
    returning id into v_claim_id;
  if v_claim_id is null then raise exception 'Questo outfit è già stato convalidato.'; end if;
  return v_claim_id;
end;
$$;

create function public.review_outfit_claim(
  p_claim_id uuid, p_approve boolean, p_approved_rule_ids uuid[] default null
) returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_claim public.outfit_claims%rowtype;
  v_player public.players%rowtype;
  v_ids uuid[];
  v_rule public.rules%rowtype;
  v_total integer := 0;
begin
  select * into v_claim from public.outfit_claims where id = p_claim_id for update;
  if v_claim.id is null or not private.is_admin(v_claim.game_id) then
    raise exception 'Solo il VAR può convalidare l’outfit.';
  end if;
  if private.controls_player(v_claim.player_id) then
    raise exception 'Un altro amministratore deve convalidare il tuo outfit.';
  end if;
  if v_claim.status <> 'pending' or p_approve is null then
    raise exception 'La dichiarazione è già stata esaminata.';
  end if;
  if not p_approve then
    update public.outfit_claims set status = 'rejected', approved_rule_ids = '{}'::uuid[],
      reviewed_at = now(), reviewed_by = (select auth.uid()) where id = p_claim_id;
    return;
  end if;
  v_ids := coalesce(p_approved_rule_ids, v_claim.declared_rule_ids);
  if cardinality(v_ids) > 20 or
     cardinality(v_ids) <> (select count(distinct item.id) from unnest(v_ids) as item(id)) or
     exists (select 1 from unnest(v_ids) as item(id)
       where item.id is null or not item.id = any(v_claim.declared_rule_ids)) then
    raise exception 'Puoi confermare solo elementi dichiarati, senza duplicati.';
  end if;
  select * into v_player from public.players where id = v_claim.player_id;
  for v_rule in select * from public.rules where id = any(v_ids) order by id loop
    if v_rule.game_id <> v_claim.game_id or v_rule.category <> 'outfit'
       or not v_rule.once_per_player or not v_rule.active
       or v_rule.applies_to not in ('tutti', v_player.division) then
      raise exception 'Un elemento della checklist non è più valido.';
    end if;
    if exists (select 1 from public.reports r where r.target_player_id = v_player.id
        and r.rule_id = v_rule.id and r.status = 'approved') then
      raise exception 'Un elemento è già stato assegnato dal VAR: togli la spunta.';
    end if;
    insert into public.score_entries
      (game_id, player_id, delta, source_type, source_id, created_by)
      values (v_claim.game_id, v_player.id, v_rule.points, 'outfit', v_rule.id,
        (select auth.uid()));
    v_total := v_total + v_rule.points;
  end loop;
  if (select count(*) from public.rules where id = any(v_ids)) <> cardinality(v_ids) then
    raise exception 'Un elemento della checklist non esiste più.';
  end if;
  update public.outfit_claims set status = 'approved', approved_rule_ids = v_ids,
    reviewed_at = now(), reviewed_by = (select auth.uid()) where id = p_claim_id;
  insert into public.feed_events (game_id, kind, message)
    values (v_claim.game_id, 'outfit',
      'Il VAR ha verificato l’outfit di ' || v_player.nickname || ': ' ||
      case when v_total > 0 then '+' else '' end || v_total || ' punti.');
end;
$$;

-- Anche una segnalazione successiva non può riapplicare un elemento iniziale.
create function private.prevent_outfit_double_score() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_rule_id uuid;
begin
  if new.source_type = 'report' then
    select r.rule_id into v_rule_id from public.reports r
      where r.id = new.source_id and r.target_player_id = new.player_id;
    if v_rule_id is not null and exists (
      select 1 from public.score_entries s where s.player_id = new.player_id
        and s.source_type = 'outfit' and s.source_id = v_rule_id
    ) then raise exception 'Questo elemento è già stato conteggiato nell’outfit iniziale.'; end if;
  end if;
  return new;
end;
$$;
create trigger prevent_outfit_double_score before insert on public.score_entries
  for each row execute function private.prevent_outfit_double_score();
revoke all on function private.prevent_outfit_double_score() from public, anon, authenticated;

revoke all on function public.submit_outfit_claim(uuid, uuid[]),
  public.review_outfit_claim(uuid, boolean, uuid[]) from public, anon;
grant execute on function public.submit_outfit_claim(uuid, uuid[]),
  public.review_outfit_claim(uuid, boolean, uuid[]) to authenticated;

-- Tre bonus semplici per la classifica junior separata.
insert into public.rules (game_id, category, title, points, once_per_player, applies_to)
select g.id, item.category, item.title, item.points, true, 'junior'
from public.games g
cross join (values
  ('outfit', 'Accessorio a tema', 5),
  ('outfit', 'Trucco o maschera', 5),
  ('outfit', 'Costume creato insieme a un adulto', 10)
) as item(category, title, points)
where g.title = 'FantaVigilia 2026';

alter publication supabase_realtime add table public.outfit_claims;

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
  delete from public.outfit_claims where game_id = p_game_id;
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
