# FantaVigilia

Web app privata per la festa del 24 dicembre 2026: tutte le feste tranne Natale.

## Stato

La versione corrente offre ingresso con codice personale e foto profilo, sessione persistente, classifica adulti e junior, feed, segnalazioni VAR, missioni segrete, Jolly e un pannello amministratore iniziale. I punti sono assegnati esclusivamente tramite funzioni del database con controlli di autorizzazione. Ruota, Bonus Lampo, votazioni e premiazione animata sono ancora da sviluppare.

## Sviluppo locale

Servono Node 24 e pnpm 11. Copiare `.env.example` in `.env.local` e inserire solo URL e chiave **pubblicabile** di Supabase.

```text
pnpm install --frozen-lockfile
pnpm dev
pnpm build
pnpm lint
```

Le migrazioni sono in `supabase/migrations`. Applicarle con la Supabase CLI al progetto collegato. I codici di invito si generano con `scripts/generate-invites.mjs`: il file CSV e lo SQL generati finiscono in `local-secrets/`, che è esclusa da Git. Non inserire mai password, codici d’invito o chiavi segrete nel repository.

## Pubblicazione

GitHub Pages pubblica automaticamente `dist/` dopo ogni push su `main`. Le variabili del repository `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` vengono usate solo durante la build. Il sito statico rimane online senza un computer acceso; i dati e le foto sono su Supabase.

Il codice del sito è pubblico. Le partite, le foto, le missioni e i punteggi sono accessibili solo agli utenti autenticati e autorizzati dalle policy del database. I bambini sono gestiti da un adulto e compaiono nella classifica junior separata.

## Prima della festa

I 14 codici adulti e i 4 codici junior sono conservati solo in `local-secrets/inviti-official.csv`. I primi due sono riservati all’organizzatrice e al co-amministratore: il ruolo VAR viene assegnato automaticamente al primo utilizzo. Consegnare i codici in privato, provare con due telefoni e cancellare eventuali nuovi dati di test prima dell’evento. Non attivare la partita ufficiale finché queste prove non sono passate.
