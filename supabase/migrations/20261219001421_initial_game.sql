-- FantaVigilia: struttura iniziale e privilegi minimi.
-- Le azioni che attribuiscono punti saranno aggiunte come funzioni transazionali.

create schema if not exists private;

create table public.games (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  state text not null default 'setup' check (state in ('setup', 'active', 'finished')),
  leaderboard_hidden boolean not null default false,
  starts_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 1 and 32),
  holiday text not null check (char_length(btrim(holiday)) between 2 and 50),
  division text not null check (division in ('adulti', 'junior')),
  photo_path text,
  created_at timestamptz not null default now()
);
create unique index players_game_nickname_unique on public.players (game_id, lower(nickname));
create index players_game_id_idx on public.players (game_id);

create table public.player_controls (
  player_id uuid primary key references public.players(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index player_controls_user_id_idx on public.player_controls (user_id);

create table public.admin_memberships (
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin')),
  created_at timestamptz not null default now(),
  primary key (game_id, user_id)
);
create index admin_memberships_user_id_idx on public.admin_memberships (user_id);

create table private.invitation_codes (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  code_hash text not null unique,
  used_by uuid references auth.users(id),
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check ((used_by is null) = (used_at is null))
);
create index invitation_codes_game_id_idx on private.invitation_codes (game_id);

create table public.rules (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  category text not null check (category in ('outfit', 'parole', 'comportamenti', 'speciale', 'junior')),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  points integer not null check (points between -100 and 100 and points <> 0),
  once_per_player boolean not null default false,
  min_interval_seconds integer not null default 600 check (min_interval_seconds between 0 and 86400),
  applies_to text not null default 'adulti' check (applies_to in ('adulti', 'junior', 'tutti')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index rules_game_id_idx on public.rules (game_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  reporter_player_id uuid not null references public.players(id),
  target_player_id uuid not null references public.players(id),
  rule_id uuid not null references public.rules(id),
  note text check (char_length(note) <= 1000),
  evidence_path text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  check (reporter_player_id <> target_player_id)
);
create index reports_game_status_created_idx on public.reports (game_id, status, created_at);
create index reports_reporter_player_id_idx on public.reports (reporter_player_id);
create index reports_target_player_id_idx on public.reports (target_player_id);
create index reports_rule_id_idx on public.reports (rule_id);
create index reports_reviewed_by_idx on public.reports (reviewed_by);

create table public.mission_templates (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 200),
  points integer not null default 20 check (points between 1 and 100),
  division text not null default 'adulti' check (division in ('adulti', 'junior', 'tutti')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index mission_templates_game_id_idx on public.mission_templates (game_id);

create table public.mission_assignments (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id),
  template_id uuid references public.mission_templates(id),
  title text not null,
  points integer not null check (points between 1 and 100),
  status text not null default 'assigned' check (status in ('assigned', 'claimed', 'approved', 'rejected')),
  claim_note text check (char_length(claim_note) <= 1000),
  assigned_at timestamptz not null default now(),
  claimed_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);
create index mission_assignments_game_id_idx on public.mission_assignments (game_id);
create index mission_assignments_player_id_idx on public.mission_assignments (player_id);
create index mission_assignments_template_id_idx on public.mission_assignments (template_id);

create table public.score_entries (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id),
  delta integer not null check (delta between -200 and 200 and delta <> 0),
  source_type text not null check (source_type in ('report', 'mission', 'jolly', 'manual', 'wheel', 'flash', 'secret')),
  source_id uuid not null,
  visibility text not null default 'public' check (visibility in ('public', 'hidden')),
  reversal_of uuid references public.score_entries(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (source_type, source_id, player_id)
);
create index score_entries_game_player_idx on public.score_entries (game_id, player_id);
create index score_entries_created_by_idx on public.score_entries (created_by);
create index score_entries_reversal_of_idx on public.score_entries (reversal_of);

create table public.jokers (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id),
  status text not null default 'available' check (status in ('available', 'used')),
  used_on_entry_id uuid references public.score_entries(id),
  granted_at timestamptz not null default now(),
  used_at timestamptz,
  check ((status = 'available' and used_on_entry_id is null and used_at is null)
     or (status = 'used' and used_on_entry_id is not null and used_at is not null))
);
create index jokers_game_id_idx on public.jokers (game_id);
create index jokers_player_id_idx on public.jokers (player_id);
create unique index jokers_one_use_per_score_entry on public.jokers (used_on_entry_id) where used_on_entry_id is not null;

create table public.feed_events (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  kind text not null,
  message text not null check (char_length(message) between 2 and 500),
  visibility text not null default 'public' check (visibility in ('public', 'hidden')),
  created_at timestamptz not null default now()
);
create index feed_events_game_created_idx on public.feed_events (game_id, created_at desc);

-- Helper in schema non esposto: le funzioni verificano sempre auth.uid().
create function private.is_admin(p_game_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.admin_memberships
    where game_id = p_game_id and user_id = (select auth.uid())
  );
$$;

create function private.controls_player(p_player_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.player_controls
    where player_id = p_player_id and user_id = (select auth.uid())
  );
$$;

create function private.is_member(p_game_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.admin_memberships
            where game_id = p_game_id and user_id = (select auth.uid()))
    or exists (
      select 1 from public.player_controls c
      join public.players p on p.id = c.player_id
      where p.game_id = p_game_id and c.user_id = (select auth.uid())
    )
  );
$$;

create function private.leaderboard_visible(p_game_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.games where id = p_game_id and not leaderboard_hidden);
$$;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
revoke all on function private.is_admin(uuid), private.controls_player(uuid), private.is_member(uuid), private.leaderboard_visible(uuid) from public, anon;
grant execute on function private.is_admin(uuid), private.controls_player(uuid), private.is_member(uuid), private.leaderboard_visible(uuid) to authenticated;

-- Nessuna tabella è accessibile senza RLS e GRANT espliciti.
alter table public.games enable row level security;
alter table public.players enable row level security;
alter table public.player_controls enable row level security;
alter table public.admin_memberships enable row level security;
alter table private.invitation_codes enable row level security;
alter table public.rules enable row level security;
alter table public.reports enable row level security;
alter table public.mission_templates enable row level security;
alter table public.mission_assignments enable row level security;
alter table public.score_entries enable row level security;
alter table public.jokers enable row level security;
alter table public.feed_events enable row level security;

revoke all on public.games, public.players, public.player_controls, public.admin_memberships,
  public.rules, public.reports, public.mission_templates, public.mission_assignments,
  public.score_entries, public.jokers, public.feed_events from public, anon, authenticated;
grant select on public.games, public.players, public.player_controls, public.admin_memberships,
  public.rules, public.reports, public.mission_templates, public.mission_assignments,
  public.score_entries, public.jokers, public.feed_events to authenticated;
grant update (title, state, leaderboard_hidden, starts_at) on public.games to authenticated;
grant update (nickname, holiday, photo_path) on public.players to authenticated;
grant insert, update, delete on public.rules, public.mission_templates to authenticated;
grant insert (game_id, reporter_player_id, target_player_id, rule_id, note, evidence_path)
  on public.reports to authenticated;

create policy games_read on public.games for select to authenticated
  using (private.is_member(id));
create policy games_admin_update on public.games for update to authenticated
  using (private.is_admin(id)) with check (private.is_admin(id));

create policy players_read on public.players for select to authenticated
  using (private.is_member(game_id));
create policy players_controlled_update on public.players for update to authenticated
  using (private.controls_player(id) or private.is_admin(game_id))
  with check (private.controls_player(id) or private.is_admin(game_id));

create policy player_controls_read on public.player_controls for select to authenticated
  using (user_id = (select auth.uid()));
create policy admin_memberships_read on public.admin_memberships for select to authenticated
  using (user_id = (select auth.uid()));

create policy rules_read on public.rules for select to authenticated
  using (private.is_member(game_id));
create policy rules_admin_insert on public.rules for insert to authenticated
  with check (private.is_admin(game_id));
create policy rules_admin_update on public.rules for update to authenticated
  using (private.is_admin(game_id)) with check (private.is_admin(game_id));
create policy rules_admin_delete on public.rules for delete to authenticated
  using (private.is_admin(game_id));

create policy reports_read on public.reports for select to authenticated
  using (private.is_admin(game_id) or private.controls_player(reporter_player_id));
create policy reports_insert on public.reports for insert to authenticated
  with check (
    status = 'pending'
    and reviewed_at is null and reviewed_by is null
    and private.controls_player(reporter_player_id)
    and exists (select 1 from public.games g where g.id = game_id and g.state = 'active')
    and exists (
      select 1 from public.players p
      where p.id = reports.reporter_player_id
        and p.game_id = reports.game_id and p.division = 'adulti'
    )
    and exists (
      select 1 from public.players p
      join public.rules r on r.id = reports.rule_id
      where p.id = reports.target_player_id and p.game_id = reports.game_id
        and r.game_id = reports.game_id and r.active
        and (r.applies_to = 'tutti' or r.applies_to = p.division)
    )
  );

create policy mission_templates_admin_read on public.mission_templates for select to authenticated
  using (private.is_admin(game_id));
create policy mission_templates_admin_insert on public.mission_templates for insert to authenticated
  with check (private.is_admin(game_id));
create policy mission_templates_admin_update on public.mission_templates for update to authenticated
  using (private.is_admin(game_id)) with check (private.is_admin(game_id));
create policy mission_templates_admin_delete on public.mission_templates for delete to authenticated
  using (private.is_admin(game_id));

create policy mission_assignments_read on public.mission_assignments for select to authenticated
  using (private.controls_player(player_id) or private.is_admin(game_id));
create policy score_entries_read on public.score_entries for select to authenticated
  using (
    private.controls_player(player_id) or private.is_admin(game_id)
    or (visibility = 'public' and private.is_member(game_id) and private.leaderboard_visible(game_id))
  );
create policy jokers_read on public.jokers for select to authenticated
  using (private.controls_player(player_id) or private.is_admin(game_id));
create policy feed_events_read on public.feed_events for select to authenticated
  using (private.is_admin(game_id) or (visibility = 'public' and private.is_member(game_id)));
