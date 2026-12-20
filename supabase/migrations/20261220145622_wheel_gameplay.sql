alter table public.games add column wheel_enabled boolean not null default false;
grant update (wheel_enabled) on public.games to authenticated;

create table public.wheel_outcomes (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 100),
  action text not null check (action in ('points','jolly','mission','challenge','extra_spin','safe')),
  points integer not null default 0 check (points between -100 and 100),
  weight integer not null default 10 check (weight between 1 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((action in ('points','challenge') and points <> 0) or
         (action not in ('points','challenge') and points = 0))
);
create index wheel_outcomes_game_id_idx on public.wheel_outcomes (game_id);

create table public.wheel_credits (
  player_id uuid primary key references public.players(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  remaining integer not null default 0 check (remaining between 0 and 20)
);
create index wheel_credits_game_id_idx on public.wheel_credits (game_id);

create table public.wheel_spins (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id),
  outcome_id uuid not null references public.wheel_outcomes(id),
  title text not null,
  action text not null,
  points integer not null,
  status text not null check (status in ('applied','pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);
create index wheel_spins_game_created_idx on public.wheel_spins (game_id, created_at desc);
create index wheel_spins_player_id_idx on public.wheel_spins (player_id);
create index wheel_spins_outcome_id_idx on public.wheel_spins (outcome_id);
create index wheel_spins_reviewed_by_idx on public.wheel_spins (reviewed_by);

alter table public.wheel_outcomes enable row level security;
alter table public.wheel_credits enable row level security;
alter table public.wheel_spins enable row level security;
revoke all on public.wheel_outcomes, public.wheel_credits, public.wheel_spins
  from public, anon, authenticated;
grant select on public.wheel_outcomes, public.wheel_credits, public.wheel_spins to authenticated;
grant insert, update, delete on public.wheel_outcomes to authenticated;

create policy wheel_outcomes_read on public.wheel_outcomes for select to authenticated
  using (private.is_member(game_id));
create policy wheel_outcomes_admin_insert on public.wheel_outcomes for insert to authenticated
  with check (private.is_admin(game_id));
create policy wheel_outcomes_admin_update on public.wheel_outcomes for update to authenticated
  using (private.is_admin(game_id)) with check (private.is_admin(game_id));
create policy wheel_outcomes_admin_delete on public.wheel_outcomes for delete to authenticated
  using (private.is_admin(game_id));
create policy wheel_credits_read on public.wheel_credits for select to authenticated
  using (private.controls_player(player_id) or private.is_admin(game_id));
create policy wheel_spins_read on public.wheel_spins for select to authenticated
  using (private.is_member(game_id));

create function public.grant_wheel_spins(p_player_id uuid, p_count integer default 1)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_player public.players%rowtype;
begin
  select * into v_player from public.players where id = p_player_id;
  if v_player.id is null or not private.is_admin(v_player.game_id) then
    raise exception 'Solo il VAR può assegnare giri.';
  end if;
  if p_count not between 1 and 10 then raise exception 'Assegna da 1 a 10 giri.'; end if;
  insert into public.wheel_credits (player_id, game_id, remaining)
    values (p_player_id, v_player.game_id, p_count)
    on conflict (player_id) do update
      set remaining = public.wheel_credits.remaining + excluded.remaining;
  insert into public.feed_events (game_id, kind, message)
    values (v_player.game_id, 'wheel',
      v_player.nickname || ' ha ricevuto ' || p_count || ' giro/i della Ruota!');
end;
$$;

create function public.spin_wheel(p_player_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_player public.players%rowtype;
  v_credit public.wheel_credits%rowtype;
  v_outcome public.wheel_outcomes%rowtype;
  v_total integer;
  v_roll integer;
  v_cumulative integer := 0;
  v_spin_id uuid;
  v_mission public.mission_templates%rowtype;
begin
  select * into v_player from public.players where id = p_player_id;
  if v_player.id is null or not private.controls_player(p_player_id) then
    raise exception 'Puoi girare solo dal tuo profilo.';
  end if;
  if not exists (select 1 from public.games where id = v_player.game_id
      and state = 'active' and wheel_enabled) then
    raise exception 'La Ruota non è disponibile.';
  end if;
  select * into v_credit from public.wheel_credits
    where player_id = p_player_id for update;
  if v_credit.player_id is null or v_credit.remaining < 1 then
    raise exception 'Non hai giri disponibili.';
  end if;
  select coalesce(sum(weight), 0) into v_total from public.wheel_outcomes
    where game_id = v_player.game_id and active;
  if v_total < 1 then raise exception 'La Ruota non ha risultati attivi.'; end if;
  v_roll := pg_catalog.floor(random() * v_total)::integer;
  for v_outcome in
    select * from public.wheel_outcomes
    where game_id = v_player.game_id and active order by id
  loop
    v_cumulative := v_cumulative + v_outcome.weight;
    exit when v_roll < v_cumulative;
  end loop;
  update public.wheel_credits set remaining = remaining - 1
    where player_id = p_player_id;
  insert into public.wheel_spins
    (game_id, player_id, outcome_id, title, action, points, status)
    values (v_player.game_id, p_player_id, v_outcome.id, v_outcome.title,
      v_outcome.action, v_outcome.points,
      case when v_outcome.action = 'challenge' then 'pending' else 'applied' end)
    returning id into v_spin_id;

  if v_outcome.action = 'points' then
    insert into public.score_entries
      (game_id, player_id, delta, source_type, source_id, created_by)
      values (v_player.game_id, p_player_id, v_outcome.points, 'wheel',
        v_spin_id, (select auth.uid()));
  elsif v_outcome.action = 'jolly' then
    insert into public.jokers (game_id, player_id)
      values (v_player.game_id, p_player_id);
  elsif v_outcome.action = 'extra_spin' then
    update public.wheel_credits set remaining = remaining + 1
      where player_id = p_player_id;
  elsif v_outcome.action = 'mission' then
    select * into v_mission from public.mission_templates t
      where t.game_id = v_player.game_id and t.active
        and t.division in ('tutti', v_player.division)
        and not exists (select 1 from public.mission_assignments a
          where a.player_id = p_player_id and a.template_id = t.id)
      order by random() limit 1;
    if v_mission.id is not null then
      insert into public.mission_assignments
        (game_id, player_id, template_id, title, points)
        values (v_player.game_id, p_player_id, v_mission.id,
          v_mission.title, v_mission.points);
    else
      insert into public.mission_assignments
        (game_id, player_id, title, points)
        values (v_player.game_id, p_player_id,
          'Inventati una nuova sfida per la tua festività e falla approvare dal VAR', 15);
    end if;
  end if;
  insert into public.feed_events (game_id, kind, message)
    values (v_player.game_id, 'wheel',
      v_player.nickname || ' ha girato la Ruota della Sfortuna: ' || v_outcome.title || '!');
  return v_spin_id;
end;
$$;

create function public.review_wheel_challenge(p_spin_id uuid, p_approve boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_spin public.wheel_spins%rowtype;
  v_player public.players%rowtype;
begin
  select * into v_spin from public.wheel_spins where id = p_spin_id for update;
  if v_spin.id is null or not private.is_admin(v_spin.game_id) then
    raise exception 'Solo il VAR può convalidare la sfida.';
  end if;
  if v_spin.action <> 'challenge' or v_spin.status <> 'pending'
     or p_approve is null then
    raise exception 'Questa sfida non è in attesa.';
  end if;
  update public.wheel_spins
    set status = case when p_approve then 'approved' else 'rejected' end,
        reviewed_at = now(), reviewed_by = (select auth.uid())
    where id = p_spin_id;
  if p_approve then
    select * into v_player from public.players where id = v_spin.player_id;
    insert into public.score_entries
      (game_id, player_id, delta, source_type, source_id, created_by)
      values (v_spin.game_id, v_spin.player_id, v_spin.points, 'wheel',
        p_spin_id, (select auth.uid()));
    insert into public.feed_events (game_id, kind, message)
      values (v_spin.game_id, 'wheel',
        v_player.nickname || ' ha superato la sfida della Ruota: ' ||
        v_spin.title || ' (' || v_spin.points || ' punti).');
  end if;
end;
$$;

revoke all on function public.grant_wheel_spins(uuid, integer),
  public.spin_wheel(uuid), public.review_wheel_challenge(uuid, boolean)
  from public, anon;
grant execute on function public.grant_wheel_spins(uuid, integer),
  public.spin_wheel(uuid), public.review_wheel_challenge(uuid, boolean)
  to authenticated;

insert into public.mission_templates (game_id, title, points, division)
select g.id, t.title, 15, 'junior'
from public.games g
cross join (values
  ('Fai fare il verso di un animale a un adulto'),
  ('Raccogli tre battimani da persone diverse'),
  ('Convinci qualcuno a parlare come un robot'),
  ('Fai inventare un nome per il tuo costume'),
  ('Insegna un ballo buffo a un invitato')
) as t(title)
where g.title = 'FantaVigilia 2026';

insert into public.wheel_outcomes (game_id, title, action, points, weight)
select g.id, o.title, o.action, o.points, o.weight
from public.games g
cross join (values
  ('Guadagni 20 punti','points',20,10),
  ('Perdi 15 punti','points',-15,15),
  ('Ottieni un Jolly extra','jolly',0,8),
  ('Girala di nuovo','extra_spin',0,8),
  ('Sei salvo','safe',0,15),
  ('Imita un invitato e fatti riconoscere','challenge',15,12),
  ('Canta per la tua festività','challenge',10,10),
  ('Fai ridere tre persone','challenge',10,12),
  ('Ricevi una nuova missione','mission',0,10)
) as o(title, action, points, weight)
where g.title = 'FantaVigilia 2026';

alter publication supabase_realtime add table public.wheel_outcomes,
  public.wheel_credits, public.wheel_spins;
