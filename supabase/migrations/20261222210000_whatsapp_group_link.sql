-- Il link del gruppo è leggibile solo dagli iscritti grazie alla policy di games.
alter table public.games add column whatsapp_group_url text
  check (whatsapp_group_url is null or whatsapp_group_url ~ '^https://chat[.]whatsapp[.]com/[A-Za-z0-9]+$');

grant update (whatsapp_group_url) on public.games to authenticated;
