create or replace function public.close_flash(p_challenge_id uuid) returns void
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
  update public.flash_challenges
    set status = 'closed', ends_at = case when ends_at < now() then ends_at else now() end
    where id = p_challenge_id;
end;
$$;
