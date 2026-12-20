-- Foto private: il percorso è sempre partita/profilo/nomefile.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-photos', 'profile-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.players add constraint players_photo_path_own_folder
  check (photo_path is null or
    pg_catalog.starts_with(photo_path, game_id::text || '/' || id::text || '/'));

create policy profile_photos_member_read on storage.objects
for select to authenticated using (
  bucket_id = 'profile-photos' and exists (
    select 1 from public.players p
    where p.id = ((storage.foldername(name))[2])::uuid
      and p.game_id = ((storage.foldername(name))[1])::uuid
      and private.is_member(p.game_id)
  )
);

create policy profile_photos_owner_insert on storage.objects
for insert to authenticated with check (
  bucket_id = 'profile-photos' and exists (
    select 1 from public.players p
    where p.id = ((storage.foldername(name))[2])::uuid
      and p.game_id = ((storage.foldername(name))[1])::uuid
      and private.controls_player(p.id)
  )
);

create policy profile_photos_owner_delete on storage.objects
for delete to authenticated using (
  bucket_id = 'profile-photos' and exists (
    select 1 from public.players p
    where p.id = ((storage.foldername(name))[2])::uuid
      and p.game_id = ((storage.foldername(name))[1])::uuid
      and private.controls_player(p.id)
  )
);
