-- Le correzioni di una contestazione non sono nuovi malus giocabili con Jolly.
create or replace function private.inherit_jolly_rule() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.source_type = 'appeal' then
    new.jolly_cancellable := false;
  elsif new.source_type = 'report' and new.delta < 0 then
    select r.jolly_cancellable into new.jolly_cancellable
    from public.reports report join public.rules r on r.id = report.rule_id
    where report.id = new.source_id;
  end if;
  return new;
end;
$$;
