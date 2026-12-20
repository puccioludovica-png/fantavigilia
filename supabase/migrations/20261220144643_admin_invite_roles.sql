-- I due codici riservati assegnano il ruolo amministratore al primo utilizzo.
alter table private.invitation_codes
  add column admin_role text check (admin_role in ('owner', 'admin')),
  add constraint admin_invite_requires_adult
    check (admin_role is null or division = 'adulti');

create unique index invitation_codes_one_owner_per_game
  on private.invitation_codes (game_id) where admin_role = 'owner' and revoked_at is null;

create function private.grant_invited_admin() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.admin_role is not null and new.used_by is not null and old.used_by is null then
    insert into public.admin_memberships (game_id, user_id, role)
      values (new.game_id, new.used_by, new.admin_role);
  end if;
  return new;
end;
$$;

revoke all on function private.grant_invited_admin() from public, anon, authenticated;
create trigger invitation_grants_admin
after update of used_by on private.invitation_codes
for each row execute function private.grant_invited_admin();
