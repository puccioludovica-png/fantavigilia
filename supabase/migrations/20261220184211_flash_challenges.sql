create table public.flash_challenges (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text not null check (char_length(btrim(description)) between 3 and 500),
  duration_seconds integer not null check (duration_seconds between 60 and 3600),
  points integer not null check (points between 1 and 100),
  max_winners integer not null default 1 check (max_winners between 1 and 18),
  group_mode boolean not null default false,
  status text not null default 'draft' check (status in ('draft','active','closed')),
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'draft' and starts_at is null and ends_at is null)
    or (status <> 'draft' and starts_at is not null and ends_at is not null))
);
create index flash_challenges_game_status_idx on public.flash_challenges (game_id, status, ends_at);

create table public.flash_claims (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  challenge_id uuid not null references public.flash_challenges(id),
  captain_player_id uuid not null references public.players(id),
  note text check (char_length(note) <= 1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);
create index flash_claims_challenge_status_idx on public.flash_claims (challenge_id, status, created_at);
create index flash_claims_captain_idx on public.flash_claims (captain_player_id);
create index flash_claims_reviewed_by_idx on public.flash_claims (reviewed_by);

create table public.flash_claim_members (
  claim_id uuid not null references public.flash_claims(id) on delete cascade,
  challenge_id uuid not null references public.flash_challenges(id),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id),
  primary key (claim_id, player_id),
  unique (challenge_id, player_id)
);
create index flash_claim_members_player_idx on public.flash_claim_members (player_id);

alter table public.flash_challenges enable row level security;
alter table public.flash_claims enable row level security;
alter table public.flash_claim_members enable row level security;
revoke all on public.flash_challenges, public.flash_claims, public.flash_claim_members
  from public, anon, authenticated;
grant select on public.flash_challenges, public.flash_claims, public.flash_claim_members
  to authenticated;
grant insert, update, delete on public.flash_challenges to authenticated;

create policy flash_challenges_read on public.flash_challenges for select to authenticated
  using (private.is_admin(game_id) or (status <> 'draft' and private.is_member(game_id)));
create policy flash_challenges_admin_insert on public.flash_challenges for insert to authenticated
  with check (private.is_admin(game_id));
create policy flash_challenges_admin_update on public.flash_challenges for update to authenticated
  using (private.is_admin(game_id)) with check (private.is_admin(game_id));
create policy flash_challenges_admin_delete on public.flash_challenges for delete to authenticated
  using (private.is_admin(game_id));
create policy flash_claims_read on public.flash_claims for select to authenticated
  using (private.is_admin(game_id) or private.controls_player(captain_player_id));
create policy flash_claim_members_read on public.flash_claim_members for select to authenticated
  using (private.is_admin(game_id) or private.controls_player(player_id));

create function public.launch_flash(p_challenge_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge public.flash_challenges%rowtype;
begin
  select * into v_challenge from public.flash_challenges where id = p_challenge_id for update;
  if v_challenge.id is null or not private.is_admin(v_challenge.game_id) then
    raise exception 'Solo il VAR può lanciare un Bonus Lampo.';
  end if;
  if v_challenge.status <> 'draft' or not exists (
    select 1 from public.games where id = v_challenge.game_id and state = 'active'
  ) then raise exception 'La sfida non può iniziare ora.'; end if;
  update public.flash_challenges set status = 'active', starts_at = now(),
    ends_at = now() + pg_catalog.make_interval(secs => v_challenge.duration_seconds)
    where id = p_challenge_id;
  insert into public.feed_events (game_id, kind, message)
    values (v_challenge.game_id, 'flash', 'Bonus Lampo: ' || v_challenge.title || '!');
end;
$$;

create function public.close_flash(p_challenge_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge public.flash_challenges%rowtype;
begin
  select * into v_challenge from public.flash_challenges where id = p_challenge_id for update;
  if v_challenge.id is null or not private.is_admin(v_challenge.game_id) then
    raise exception 'Solo il VAR può chiudere un Bonus Lampo.';
  end if;
  if v_challenge.status <> 'active' then raise exception 'La sfida non è attiva.'; end if;
  update public.flash_challenges set status = 'closed', ends_at = pg_catalog.least(ends_at, now())
    where id = p_challenge_id;
end;
$$;

create function public.claim_flash(
  p_challenge_id uuid,
  p_captain_player_id uuid,
  p_member_ids uuid[] default null,
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge public.flash_challenges%rowtype;
  v_members uuid[] := coalesce(p_member_ids, array[p_captain_player_id]);
  v_member_id uuid;
  v_claim_id uuid;
  v_count integer;
begin
  if not private.controls_player(p_captain_player_id) then
    raise exception 'Puoi partecipare solo dal tuo profilo.';
  end if;
  select * into v_challenge from public.flash_challenges where id = p_challenge_id;
  if v_challenge.id is null or v_challenge.status <> 'active'
     or now() < v_challenge.starts_at or now() >= v_challenge.ends_at
     or not exists (select 1 from public.games where id = v_challenge.game_id and state = 'active') then
    raise exception 'Questo Bonus Lampo è scaduto o non è attivo.';
  end if;
  if p_note is not null and pg_catalog.length(p_note) > 1000 then
    raise exception 'La descrizione è troppo lunga.';
  end if;
  select count(distinct id) into v_count from unnest(v_members) as members(id);
  if v_count <> pg_catalog.array_length(v_members, 1)
     or not p_captain_player_id = any(v_members)
     or (v_challenge.group_mode and v_count not between 2 and 5)
     or (not v_challenge.group_mode and v_count <> 1) then
    raise exception 'Partecipanti della sfida non validi.';
  end if;
  foreach v_member_id in array v_members loop
    if not exists (select 1 from public.players
        where id = v_member_id and game_id = v_challenge.game_id) then
      raise exception 'Un membro del gruppo non appartiene alla partita.';
    end if;
  end loop;
  insert into public.flash_claims (game_id, challenge_id, captain_player_id, note)
    values (v_challenge.game_id, p_challenge_id, p_captain_player_id,
      nullif(pg_catalog.btrim(p_note), '')) returning id into v_claim_id;
  foreach v_member_id in array v_members loop
    insert into public.flash_claim_members (claim_id, challenge_id, game_id, player_id)
      values (v_claim_id, p_challenge_id, v_challenge.game_id, v_member_id);
  end loop;
  return v_claim_id;
end;
$$;

create function public.review_flash(p_claim_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_claim public.flash_claims%rowtype;
  v_challenge public.flash_challenges%rowtype;
  v_member_id uuid;
  v_captain public.players%rowtype;
begin
  select * into v_claim from public.flash_claims where id = p_claim_id for update;
  if v_claim.id is null or not private.is_admin(v_claim.game_id) then
    raise exception 'Solo il VAR può convalidare il Bonus Lampo.';
  end if;
  if v_claim.status <> 'pending' or p_approve is null then
    raise exception 'Questa richiesta non è in attesa.';
  end if;
  select * into v_challenge from public.flash_challenges
    where id = v_claim.challenge_id for update;
  if p_approve and (select count(*) from public.flash_claims
      where challenge_id = v_challenge.id and status = 'approved') >= v_challenge.max_winners then
    raise exception 'Numero massimo di vincitori raggiunto.';
  end if;
  update public.flash_claims
    set status = case when p_approve then 'approved' else 'rejected' end,
        reviewed_at = now(), reviewed_by = (select auth.uid())
    where id = p_claim_id;
  if p_approve then
    for v_member_id in select player_id from public.flash_claim_members where claim_id = p_claim_id loop
      insert into public.score_entries
        (game_id, player_id, delta, source_type, source_id, created_by)
        values (v_claim.game_id, v_member_id, v_challenge.points, 'flash',
          p_claim_id, (select auth.uid()));
    end loop;
    select * into v_captain from public.players where id = v_claim.captain_player_id;
    insert into public.feed_events (game_id, kind, message)
      values (v_claim.game_id, 'flash',
        v_captain.nickname || ' ha vinto il Bonus Lampo: ' ||
        v_challenge.title || ' (+' || v_challenge.points || ' punti)!');
  end if;
end;
$$;

revoke all on function public.launch_flash(uuid), public.close_flash(uuid),
  public.claim_flash(uuid, uuid, uuid[], text), public.review_flash(uuid, boolean)
  from public, anon;
grant execute on function public.launch_flash(uuid), public.close_flash(uuid),
  public.claim_flash(uuid, uuid, uuid[], text), public.review_flash(uuid, boolean)
  to authenticated;

insert into public.flash_challenges
  (game_id, title, description, duration_seconds, points, max_winners, group_mode)
select g.id, c.title, c.description, c.seconds, c.points, c.winners, c.group_mode
from public.games g
cross join (values
  ('Buona Pasqua!', 'Convinci qualcuno a dirti Buona Pasqua.', 300, 15, 3, false),
  ('Foto di gruppo', 'Organizza una foto di gruppo con almeno cinque invitati.', 600, 20, 1, true),
  ('Trenino improvviso', 'Fai partire un trenino entro cinque minuti.', 300, 20, 1, true),
  ('Discorso presidenziale', 'Improvvisa un discorso da Presidente della Repubblica.', 300, 15, 1, false)
) as c(title, description, seconds, points, winners, group_mode)
where g.title = 'FantaVigilia 2026';

alter publication supabase_realtime add table public.flash_challenges,
  public.flash_claims, public.flash_claim_members;
