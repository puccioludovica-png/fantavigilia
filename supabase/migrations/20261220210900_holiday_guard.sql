-- La festività non può essere cambiata in Natale dopo la registrazione.
alter table public.players add constraint players_holiday_excludes_christmas
  check (pg_catalog.lower(pg_catalog.btrim(holiday)) not in ('natale', 'christmas', 'xmas'));
