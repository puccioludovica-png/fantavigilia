# FantaVigilia

Web app privata per la festa del 24 dicembre 2026: tutte le feste tranne Natale.

## Stato

La versione corrente offre ingresso con codice personale e foto profilo, checklist outfit con totale provvisorio e verifica unica del VAR, sessione persistente, modifica del profilo, classifica adulti e junior, feed, segnalazioni VAR con foto facoltativa privata, missioni segrete, Jolly, Ruota della Sfortuna visibile anche in anteprima, Bonus Lampo, votazioni anonime, bonus segreti e premiazione animata. Il VAR blocca duplicati recenti, distingue segnalazioni non confermate e false e gestisce contestazioni con correzione tracciata dei punti. Le sfide della Ruota entrano in coda solo dopo la dichiarazione del giocatore. Le missioni si possono assegnare a tutti con un’azione, sostituire prima della convalida e reclamare con una nota privata al VAR; un amministratore non può convalidare le proprie. I Jolly supportano scadenza facoltativa e blocco dei singoli malus. Sono presenti notifiche interne in tempo reale con storico personale e una modalità prova azzerabile prima dell’avvio ufficiale. I punti sono assegnati esclusivamente tramite funzioni del database con controlli di autorizzazione e storico.

La guida pratica per la serata è in [docs/GUIDA-ORGANIZZATRICE.md](docs/GUIDA-ORGANIZZATRICE.md).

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

I 14 codici adulti e i 4 codici junior sono conservati solo in `local-secrets/inviti-official.csv`. I primi due sono riservati all’organizzatrice e al co-amministratore: il ruolo VAR viene assegnato automaticamente al primo utilizzo. Le schede QR personali da consegnare in privato sono in `local-secrets/inviti-official.pdf`. Non pubblicare quel PDF né inviarlo in un gruppo comune. La partita è ancora in modalità di preparazione; l’organizzatrice ha già usato il proprio codice, gli altri 17 sono inutilizzati. Avviare la modalità prova dal Pannello VAR e azzerarla prima dell’avvio ufficiale.
