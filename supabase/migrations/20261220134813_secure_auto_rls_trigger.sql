-- La funzione creata dall'opzione RLS automatica è un event trigger interno.
-- Non deve essere chiamabile dai ruoli dell'API.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
