-- Serializza le convalide concorrenti sul partecipante e blocca i doppi punteggi.
create or replace function private.prevent_outfit_double_score() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_rule_id uuid;
begin
  if new.source_type not in ('report', 'outfit') then return new; end if;
  perform 1 from public.players where id = new.player_id for update;
  if new.source_type = 'report' then
    select r.rule_id into v_rule_id from public.reports r
      where r.id = new.source_id and r.target_player_id = new.player_id;
    if v_rule_id is not null and exists (
      select 1 from public.score_entries s where s.player_id = new.player_id
        and s.source_type = 'outfit' and s.source_id = v_rule_id
    ) then raise exception 'Questo elemento è già stato conteggiato nell’outfit iniziale.'; end if;
  else
    if exists (
      select 1 from public.reports r
      join public.score_entries s on s.source_type = 'report' and s.source_id = r.id
        and s.player_id = new.player_id
      where r.target_player_id = new.player_id and r.rule_id = new.source_id
        and r.status = 'approved'
    ) then raise exception 'Questo elemento è già stato assegnato dal VAR.'; end if;
  end if;
  return new;
end;
$$;
