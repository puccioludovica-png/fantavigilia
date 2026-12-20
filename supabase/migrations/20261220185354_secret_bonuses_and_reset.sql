alter table public.games add column secrets_revealed boolean not null default false;

drop policy score_entries_read on public.score_entries;
create policy score_entries_read on public.score_entries for select to authenticated
  using (
    private.is_admin(game_id) or
    (visibility = 'public' and
      (private.controls_player(player_id) or
        (private.is_member(game_id) and private.leaderboard_visible(game_id))))
  );

create table public.secret_rules (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 100),
  description text not null check (char_length(btrim(description)) between 3 and 400),
  points integer not null check (points between -100 and 100 and points <> 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index secret_rules_game_id_idx on public.secret_rules (game_id);

create table public.secret_awards (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  rule_id uuid not null references public.secret_rules(id),
  player_id uuid not null references public.players(id),
  awarded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (rule_id, player_id)
);
create index secret_awards_game_id_idx on public.secret_awards (game_id);
create index secret_awards_player_id_idx on public.secret_awards (player_id);
create index secret_awards_awarded_by_idx on public.secret_awards (awarded_by);

alter table public.secret_rules enable row level security;
alter table public.secret_awards enable row level security;
revoke all on public.secret_rules, public.secret_awards from public, anon, authenticated;
grant select on public.secret_rules, public.secret_awards to authenticated;
grant insert, update, delete on public.secret_rules to authenticated;

create policy secret_rules_read on public.secret_rules for select to authenticated
  using (private.is_admin(game_id) or
    (private.is_member(game_id) and exists
      (select 1 from public.games where id = game_id and secrets_revealed)));
create policy secret_rules_admin_insert on public.secret_rules for insert to authenticated
  with check (private.is_admin(game_id));
create policy secret_rules_admin_update on public.secret_rules for update to authenticated
  using (private.is_admin(game_id)) with check (private.is_admin(game_id));
create policy secret_rules_admin_delete on public.secret_rules for delete to authenticated
  using (private.is_admin(game_id));
create policy secret_awards_read on public.secret_awards for select to authenticated
  using (private.is_admin(game_id) or
    (private.is_member(game_id) and exists
      (select 1 from public.games where id = game_id and secrets_revealed)));

create function public.award_secret(p_rule_id uuid, p_player_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_rule public.secret_rules%rowtype;
  v_player public.players%rowtype;
  v_award_id uuid;
begin
  select * into v_rule from public.secret_rules where id = p_rule_id;
  select * into v_player from public.players where id = p_player_id;
  if v_rule.id is null or v_player.id is null or v_rule.game_id <> v_player.game_id
     or not v_rule.active or not private.is_admin(v_rule.game_id)
     or exists (select 1 from public.games
       where id = v_rule.game_id and secrets_revealed) then
    raise exception 'Bonus segreto non assegnabile.';
  end if;
  insert into public.secret_awards (game_id, rule_id, player_id, awarded_by)
    values (v_rule.game_id, p_rule_id, p_player_id, (select auth.uid()))
    returning id into v_award_id;
  insert into public.score_entries
    (game_id, player_id, delta, source_type, source_id, visibility, created_by)
    values (v_rule.game_id, p_player_id, v_rule.points, 'secret',
      v_award_id, 'hidden', (select auth.uid()));
  return v_award_id;
end;
$$;

create function public.reveal_secrets(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_award record;
begin
  if not private.is_admin(p_game_id) then
    raise exception 'Solo il VAR può svelare i bonus segreti.';
  end if;
  update public.games set secrets_revealed = true
    where id = p_game_id and not secrets_revealed;
  if not found then raise exception 'I bonus segreti sono già stati svelati.'; end if;
  update public.score_entries set visibility = 'public'
    where game_id = p_game_id and source_type = 'secret';
  for v_award in
    select p.nickname, r.title, r.points
    from public.secret_awards a
    join public.players p on p.id = a.player_id
    join public.secret_rules r on r.id = a.rule_id
    where a.game_id = p_game_id
  loop
    insert into public.feed_events (game_id, kind, message)
      values (p_game_id, 'secret', v_award.nickname || ': bonus segreto “' ||
        v_award.title || '” (' ||
        case when v_award.points > 0 then '+' else '' end ||
        v_award.points || ' punti)!');
  end loop;
end;
$$;

revoke all on function public.award_secret(uuid, uuid),
  public.reveal_secrets(uuid) from public, anon;
grant execute on function public.award_secret(uuid, uuid),
  public.reveal_secrets(uuid) to authenticated;

insert into public.secret_rules (game_id, title, description, points)
select g.id, r.title, r.description, r.points
from public.games g
cross join (values
  ('Il sopravvissuto', 'Non pronuncia mai la parola Natale.', 25),
  ('Il pensionato', 'Si lamenta del mal di schiena.', -5),
  ('Il latitante', 'Scompare quando bisogna sparecchiare.', -15),
  ('L’influencer', 'Fotografa ogni portata.', 10),
  ('Il complottista', 'Sostiene che il gioco sia truccato.', 10),
  ('Il veggente', 'Indovina l’esistenza di un bonus segreto.', 20)
) as r(title, description, points)
where g.title = 'FantaVigilia 2026';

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
  delete from public.jokers where game_id = p_game_id;
  delete from public.score_entries where game_id = p_game_id and reversal_of is not null;
  delete from public.score_entries where game_id = p_game_id;
  delete from public.mission_assignments where game_id = p_game_id;
  delete from public.feed_events where game_id = p_game_id;
  insert into public.jokers (game_id, player_id)
    select p_game_id, id from public.players where game_id = p_game_id;
  update public.games set leaderboard_hidden = false, wheel_enabled = false,
    voting_state = 'not_started', secrets_revealed = false where id = p_game_id;
end;
$$;

alter publication supabase_realtime add table public.secret_rules,
  public.secret_awards;
