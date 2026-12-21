-- I premi finali aggiungono soltanto punti alla classifica quando i voti sono svelati.
-- Conserva qualsiasi valore già scelto dall'organizzatrice.
alter table public.vote_categories alter column points_for_winner set default 10;

update public.vote_categories as c
set points_for_winner = case c.title
  when 'Miglior costume' then 20
  when 'Costume più brutto' then 10
  when 'Costume più originale' then 15
  when 'Miglior interpretazione' then 15
  when 'Miglior sabotatore' then 10
  when 'Personaggio più divertente' then 10
  when 'MVP della serata' then 20
  when 'Costume junior più fantasioso' then 15
  else 10
end
from public.games as g
where c.game_id = g.id
  and g.title = 'FantaVigilia 2026'
  and g.official_started_at is null
  and c.points_for_winner = 0;
