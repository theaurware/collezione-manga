# Collezione manga

Web app personale per la collezione di manga: ricerca per serie, volumi e variant italiane, letti e mancanti.

- `docs/`: il sito, senza passaggi di build. Va pubblicato con GitHub Pages dal ramo `main`, cartella `/docs`.
- `supabase/functions/catalogo`: legge serie ed edizioni da AnimeClick e le salva nel catalogo. Richiede l'accesso.
- `supabase/functions/registra`: crea l'account con un codice d'invito monouso, valido solo per l'email a cui è destinato.

Schema e regole del database sono nelle migrazioni del progetto Supabase (`supabase_migrations.schema_migrations`).

La collezione sta nel database, visibile solo dopo l'accesso. Il repository non contiene copertine né dati personali: le copertine si caricano da AnimeClick, quelle dei volumi aggiunti a mano da uno spazio privato su Supabase Storage (`copertine`). `docs/supabase.js` è supabase-js 2.121.0.
