// Crea l'account (o reimposta la password) usando un codice d'invito monouso, valido solo per l'email a cui è destinato.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (dati: unknown, status = 200) => Response.json(dati, { status, headers: CORS });
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const c = await req.json().catch(() => ({}));
    const codice = String(c.codice ?? ''), email = String(c.email ?? '').trim().toLowerCase(), password = String(c.password ?? '');
    if (!/^\S+@\S+\.\S+$/.test(email)) return json({ errore: 'Email non valida.' }, 400);
    if (password.length < 8 || password.length > 72) return json({ errore: 'La password deve avere da 8 a 72 caratteri.' }, 400);

    const { data: ok, error } = await db.rpc('usa_invito', { p_codice: codice, p_email: email });
    if (error) throw error;
    if (!ok) return json({ errore: 'Link di invito non valido per questa email, scaduto o già usato.' }, 403);

    const { data: id } = await db.rpc('id_utente', { p_email: email });
    const esito = id
      ? await db.auth.admin.updateUserById(id, { password })
      : await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (esito.error) {
      await db.rpc('ripristina_invito', { p_codice: codice });
      console.error(esito.error);
      return json({ errore: 'Account non creato: ' + esito.error.message }, 400);
    }
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ errore: 'Errore imprevisto.' }, 500);
  }
});
