alter table public.games add column voting_state text not null default 'not_started'
  check (voting_state in ('not_started','open','closed','revealed'));

alter table public.score_entries drop constraint score_entries_source_type_check;
alter table public.score_entries add constraint score_entries_source_type_check
  check (source_type in ('report','mission','jolly','manual','wheel','flash','secret','vote'));

create table public.vote_categories (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 100),
  division text not null default 'adulti' check (division in ('adulti','junior','tutti')),
  points_for_winner integer not null default 0 check (points_for_winner between 0 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (game_id, title)
);
create index vote_categories_game_id_idx on public.vote_categories (game_id);

create table private.votes (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  category_id uuid not null references public.vote_categories(id),
  voter_player_id uuid not null references public.players(id),
  target_player_id uuid not null references public.players(id),
  created_at timestamptz not null default now(),
  unique (category_id, voter_player_id),
  check (voter_player_id <> target_player_id)
);
create index votes_category_target_idx on private.votes (category_id, target_player_id);
create index votes_voter_idx on private.votes (voter_player_id);

alter table public.vote_categories enable row level security;
alter table private.votes enable row level security;
revoke all on public.vote_categories from public, anon, authenticated;
revoke all on private.votes from public, anon, authenticated;
grant select, insert, update, delete on public.vote_categories to authenticated;

create policy vote_categories_read on public.vote_categories for select to authenticated
  using (private.is_member(game_id));
create policy vote_categories_admin_insert on public.vote_categories for insert to authenticated
  with check (private.is_admin(game_id));
create policy vote_categories_admin_update on public.vote_categories for update to authenticated
  using (private.is_admin(game_id)) with check (private.is_admin(game_id));
create policy vote_categories_admin_delete on public.vote_categories for delete to authenticated
  using (private.is_admin(game_id));

create function public.open_voting(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin(p_game_id) then raise exception 'Solo il VAR può aprire le votazioni.'; end if;
  update public.games set voting_state = 'open'
    where id = p_game_id and voting_state = 'not_started' and state in ('active','finished');
  if not found then raise exception 'Le votazioni non possono essere aperte ora.'; end if;
  insert into public.feed_events (game_id, kind, message)
    values (p_game_id, 'vote', 'Le votazioni finali sono aperte!');
end;
$$;

create function public.close_voting(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin(p_game_id) then raise exception 'Solo il VAR può chiudere le votazioni.'; end if;
  update public.games set voting_state = 'closed'
    where id = p_game_id and voting_state = 'open';
  if not found then raise exception 'Le votazioni non sono aperte.'; end if;
  insert into public.feed_events (game_id, kind, message)
    values (p_game_id, 'vote', 'Votazioni chiuse. Il verdetto arriverà presto.');
end;
$$;

create function public.cast_vote(
  p_category_id uuid, p_voter_player_id uuid, p_target_player_id uuid
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_category public.vote_categories%rowtype;
  v_voter public.players%rowtype;
  v_target public.players%rowtype;
begin
  select * into v_category from public.vote_categories where id = p_category_id;
  select * into v_voter from public.players where id = p_voter_player_id;
  select * into v_target from public.players where id = p_target_player_id;
  if v_category.id is null or not v_category.active
     or v_voter.id is null or v_target.id is null
     or v_voter.game_id <> v_category.game_id or v_target.game_id <> v_category.game_id
     or v_voter.division <> 'adulti'
     or v_category.division not in ('tutti', v_target.division)
     or not private.controls_player(p_voter_player_id)
     or private.controls_player(p_target_player_id)
     or not exists (select 1 from public.games where id = v_category.game_id and voting_state = 'open') then
    raise exception 'Voto non consentito.';
  end if;
  insert into private.votes (game_id, category_id, voter_player_id, target_player_id)
    values (v_category.game_id, p_category_id, p_voter_player_id, p_target_player_id);
end;
$$;

create function public.my_vote_status(p_game_id uuid)
returns table(category_id uuid, voted boolean)
language sql stable security definer set search_path = ''
as $$
  select c.id,
    exists (select 1 from private.votes v
      join public.player_controls pc on pc.player_id = v.voter_player_id
      where v.category_id = c.id and pc.user_id = (select auth.uid()))
  from public.vote_categories c
  where c.game_id = p_game_id and c.active and private.is_member(p_game_id);
$$;

create function public.vote_results(p_game_id uuid)
returns table(category_id uuid, target_player_id uuid, votes_count integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_member(p_game_id) or not exists (
    select 1 from public.games where id = p_game_id and voting_state = 'revealed'
  ) then raise exception 'Risultati non ancora pubblici.'; end if;
  return query select v.category_id, v.target_player_id, count(*)::integer
    from private.votes v where v.game_id = p_game_id
    group by v.category_id, v.target_player_id;
end;
$$;

create function public.reveal_votes(p_game_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_category public.vote_categories%rowtype;
  v_winner record;
  v_max integer;
begin
  if not private.is_admin(p_game_id) then raise exception 'Solo il VAR può svelare i premi.'; end if;
  update public.games set voting_state = 'revealed'
    where id = p_game_id and voting_state = 'closed';
  if not found then raise exception 'Chiudi le votazioni prima della rivelazione.'; end if;
  for v_category in select * from public.vote_categories
    where game_id = p_game_id and active and points_for_winner > 0
  loop
    select max(vote_count) into v_max from (
      select count(*) as vote_count from private.votes
      where category_id = v_category.id group by target_player_id
    ) counts;
    if v_max is not null then
      for v_winner in
        select v.target_player_id, p.nickname from private.votes v
        join public.players p on p.id = v.target_player_id
        where v.category_id = v_category.id
        group by v.target_player_id, p.nickname
        having count(*) = v_max
      loop
        insert into public.score_entries
          (game_id, player_id, delta, source_type, source_id, created_by)
          values (p_game_id, v_winner.target_player_id,
            v_category.points_for_winner, 'vote', v_category.id, (select auth.uid()));
        insert into public.feed_events (game_id, kind, message)
          values (p_game_id, 'vote',
            v_winner.nickname || ' vince “' || v_category.title || '” (+' ||
            v_category.points_for_winner || ' punti)!');
      end loop;
    end if;
  end loop;
  insert into public.feed_events (game_id, kind, message)
    values (p_game_id, 'vote', 'I premi speciali sono stati svelati!');
end;
$$;

revoke all on function public.open_voting(uuid), public.close_voting(uuid),
  public.cast_vote(uuid, uuid, uuid), public.my_vote_status(uuid),
  public.vote_results(uuid), public.reveal_votes(uuid) from public, anon;
grant execute on function public.open_voting(uuid), public.close_voting(uuid),
  public.cast_vote(uuid, uuid, uuid), public.my_vote_status(uuid),
  public.vote_results(uuid), public.reveal_votes(uuid) to authenticated;

insert into public.vote_categories (game_id, title, division)
select g.id, c.title, c.division
from public.games g
cross join (values
  ('Miglior costume','adulti'),
  ('Costume più brutto','adulti'),
  ('Costume più originale','adulti'),
  ('Miglior interpretazione','adulti'),
  ('Miglior sabotatore','adulti'),
  ('Personaggio più divertente','adulti'),
  ('MVP della serata','adulti'),
  ('Costume junior più fantasioso','junior')
) as c(title, division)
where g.title = 'FantaVigilia 2026';

alter publication supabase_realtime add table public.vote_categories;
