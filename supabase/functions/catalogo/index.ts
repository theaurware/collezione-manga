// Legge da AnimeClick le serie cercate e le salva nel catalogo. Risponde solo a chi ha fatto l'accesso.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { leggiEdizioni, leggiRicerca, leggiScheda, type Tipo } from './parse.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (dati: unknown, status = 200) => Response.json(dati, { status, headers: CORS });
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

class Errore extends Error { constructor(msg: string, public status = 502) { super(msg); } }

async function pagina(percorso: string): Promise<string> {
  const r = await fetch('https://www.animeclick.it' + percorso, {
    headers: { 'Accept-Language': 'it' },
    signal: AbortSignal.timeout(15000),
  }).catch(() => { throw new Errore('AnimeClick non risponde. Riprova tra poco.'); });
  if (r.status === 404) throw new Errore('Serie non trovata su AnimeClick.', 404);
  if (!r.ok) throw new Errore(`AnimeClick ha risposto con un errore (${r.status}).`);
  return r.text();
}

async function aggiorna(id: number, slug: string, tipo: Tipo) {
  const base = `/${tipo}/${id}/${encodeURIComponent(decodeURIComponent(slug))}`;
  const [scheda, edizioni] = await Promise.all([pagina(base), pagina(base + '/edizioni')]);
  const s = leggiScheda(scheda);
  const { righe, volumi } = leggiEdizioni(edizioni);
  if (!s.titolo) throw new Errore('La pagina di AnimeClick è cambiata e non riesco più a leggerla.');
  if (righe > 0 && !volumi.length && !/bandiere\/16\/(?!IT\.)/.test(edizioni)) throw new Errore('La lista dei volumi di AnimeClick è cambiata e non riesco più a leggerla.');
  const { error: e1 } = await db.from('serie').upsert({ id, slug, tipo, ...s, aggiornata_il: new Date().toISOString() });
  if (e1) throw new Errore('Salvataggio non riuscito: ' + e1.message, 500);
  if (volumi.length) {
    // I volumi spariti da AnimeClick restano nel catalogo, così non si perde nulla dalla collezione.
    const { error: e2 } = await db.from('volumi').upsert(volumi.map((v) => ({ ...v, serie_id: id })));
    if (e2) throw new Errore('Salvataggio non riuscito: ' + e2.message, 500);
  }
  return { id, righe, volumi: volumi.length };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer /i, '');
    const { data } = token ? await db.auth.getUser(token) : { data: { user: null } };
    if (!data.user) return json({ errore: 'Accesso richiesto.' }, 401);

    const c = await req.json().catch(() => ({}));
    if (c.azione === 'cerca') {
      const q = String(c.testo ?? '').trim().slice(0, 100);
      if (q.length < 2) return json({ errore: 'Scrivi almeno due caratteri.' }, 400);
      const html = await pagina('/cerca?tipo=opera&tipi_opera[]=fumetto&tipi_opera[]=novel&name=' + encodeURIComponent(q));
      return json({ risultati: leggiRicerca(html) });
    }
    if (c.azione === 'serie') {
      const id = Number(c.id);
      if (!Number.isSafeInteger(id) || id <= 0) return json({ errore: 'Serie non valida.' }, 400);
      const { data: nota } = await db.from('serie').select('slug, tipo').eq('id', id).maybeSingle();
      const slug = nota?.slug ?? String(c.slug ?? '');
      if (!/^[^\/?#\s]{1,200}$/.test(slug)) return json({ errore: 'Serie non valida.' }, 400);
      const tipo: Tipo = (nota?.tipo ?? c.tipo) === 'novel' ? 'novel' : 'manga';
      return json(await aggiorna(id, slug, tipo));
    }
    return json({ errore: 'Richiesta non valida.' }, 400);
  } catch (e) {
    if (e instanceof Errore) return json({ errore: e.message }, e.status);
    console.error(e);
    return json({ errore: 'Errore imprevisto.' }, 500);
  }
});
