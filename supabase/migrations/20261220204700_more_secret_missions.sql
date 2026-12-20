-- Più varietà per 14 adulti e quattro bambini, senza prove rischiose o invasive.
insert into public.mission_templates (game_id, title, points, division)
select g.id, m.title, m.points, m.division
from public.games g
cross join (values
  ('Fatti chiedere quale festa rappresenti senza parlarne per primo', 20, 'adulti'),
  ('Fai usare a qualcuno il tuo saluto inventato', 20, 'adulti'),
  ('Convinci tre invitati a fare una foto con la stessa posa', 20, 'adulti'),
  ('Ottieni un brindisi dedicato alla tua festa da un altro invitato', 20, 'adulti'),
  ('Fai partire un coro di almeno tre persone', 20, 'adulti'),
  ('Convinci qualcuno a raccontare una tradizione inventata', 20, 'adulti'),
  ('Fai indossare a qualcuno un tuo accessorio per almeno cinque minuti', 20, 'adulti'),
  ('Induci qualcuno a cercare sul telefono una festa inesistente', 20, 'adulti'),
  ('Fai dire a un invitato che il tuo costume è geniale', 20, 'adulti'),
  ('Fatti invitare in una foto di gruppo senza proporla tu', 20, 'adulti'),
  ('Fai nascere una discussione seria su quale festa abbia il cibo migliore', 20, 'adulti'),
  ('Convinci due persone a scambiarsi il posto a tavola', 20, 'adulti'),
  ('Fai battezzare un oggetto della casa con un nome da festa', 20, 'adulti'),
  ('Fai inventare a qualcuno un inno per la tua festività', 20, 'adulti'),
  ('Fatti chiedere una seconda volta se il tuo costume è fatto a mano', 20, 'adulti'),
  ('Fai proporre a qualcuno una nuova regola del FantaVigilia', 20, 'adulti'),
  ('Convinci un invitato a fare un discorso di almeno trenta secondi', 20, 'adulti'),
  ('Fai dire a qualcuno “questa cosa finirà nel VAR”', 20, 'adulti'),
  ('Fatti dare un soprannome ispirato al tuo costume', 20, 'adulti'),
  ('Fai posare due invitati come se fossero una locandina', 20, 'adulti'),
  ('Ottieni un applauso per una festa diversa dalla tua', 20, 'adulti'),
  ('Fai scegliere a un adulto un nome buffo per la tua festa', 15, 'junior'),
  ('Convinci un adulto a fare cinque passi da pinguino', 15, 'junior'),
  ('Fai disegnare a qualcuno un simbolo per la tua festa', 15, 'junior'),
  ('Fatti insegnare una parola in una lingua inventata', 15, 'junior'),
  ('Fai scegliere a un invitato un colore per il tuo costume', 15, 'junior'),
  ('Convinci un adulto a fare una faccia buffa in foto', 15, 'junior'),
  ('Fatti raccontare una storia di una festa inventata', 15, 'junior')
) as m(title, points, division)
where g.title = 'FantaVigilia 2026';
