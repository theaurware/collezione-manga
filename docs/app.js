'use strict';
const sb = supabase.createClient(CONFIG.url, CONFIG.chiave);
const $app = document.getElementById('app');
const GIORNI_VALIDITA = 7;
let utente = null, giro = 0;

/* ---------- utilità ---------- */
function h(tag, attr, ...figli) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...figli.flat().filter((f) => f != null && f !== false));
  return e;
}
const euro = (n) => Number(n).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
const giorno = (d) => new Date(d + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
const oggi = () => new Date().toLocaleDateString('sv-SE');
const conta = (n, uno, tanti) => `${n} ${n === 1 ? uno : tanti}`;
const nomeVolume = (v) => v.numero ? `${v.edizione} ${v.numero}` : v.edizione;

let timerAvviso;
function avvisa(testo, azione) {
  const a = document.getElementById('avviso');
  a.replaceChildren(testo, azione ? h('button', { onclick: () => { a.classList.remove('visibile'); azione.fai(); } }, azione.testo) : '');
  a.classList.add('visibile');
  clearTimeout(timerAvviso); timerAvviso = setTimeout(() => a.classList.remove('visibile'), azione ? 9000 : 4500);
}
// Le immagini caricate dall'utente ("storage:...") sono private: servono indirizzi firmati, validi 12 ore.
const firme = new Map();
const PREFISSO = 'storage:';
async function firma(righe) {
  const mancanti = [...new Set(righe.map((r) => r?.copertina))]
    .filter((c) => c?.startsWith(PREFISSO) && !(Date.now() - firme.get(c)?.ora < 6 * 36e5));
  for (let i = 0; i < mancanti.length; i += 100) {
    const { data } = await sb.storage.from('copertine').createSignedUrls(mancanti.slice(i, i + 100).map((c) => c.slice(PREFISSO.length)), 12 * 3600);
    for (const f of data || []) if (f.signedUrl) firme.set(PREFISSO + f.path, { url: f.signedUrl, ora: Date.now() });
  }
}
// Rimpicciolisce la foto nel browser prima di caricarla: bastano poche decine di KB.
async function caricaImmagine(file) {
  let foto;
  try { foto = await createImageBitmap(file); } catch { throw new Error('non riesco a leggere questa immagine, prova con un JPG o un PNG.'); }
  const scala = Math.min(1, 600 / foto.width, 900 / foto.height);
  const tela = h('canvas', { width: Math.max(1, Math.round(foto.width * scala)), height: Math.max(1, Math.round(foto.height * scala)) });
  const penna = tela.getContext('2d');
  penna.fillStyle = '#fff'; penna.fillRect(0, 0, tela.width, tela.height);
  penna.drawImage(foto, 0, 0, tela.width, tela.height);
  const blob = await new Promise((ok) => tela.toBlob(ok, 'image/jpeg', 0.85));
  const percorso = `${utente.id}/${crypto.randomUUID()}.jpg`;
  await dati(sb.storage.from('copertine').upload(percorso, blob, { contentType: 'image/jpeg', cacheControl: '31536000' }));
  await firma([{ copertina: PREFISSO + percorso }]);
  return PREFISSO + percorso;
}
function buttaImmagine(c) {
  if (c?.startsWith(PREFISSO)) sb.storage.from('copertine').remove([c.slice(PREFISSO.length)]).catch(() => {});
}
function copertina(src, titolo, ...extra) {
  if (src?.startsWith(PREFISSO)) src = firme.get(src)?.url;
  const senza = () => h('span', { class: 'senza' }, titolo);
  const box = h('span', { class: 'cover' });
  if (src) {
    const img = h('img', { src, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => img.replaceWith(senza()), { once: true });
    box.append(img);
  } else box.append(senza());
  box.append(...extra.filter(Boolean));
  return box;
}
const avanzamento = (n, totale) => h('progress', { value: n, max: totale || 1, 'aria-hidden': 'true' });
async function dati(richiesta) {
  const { data, error } = await richiesta;
  if (error) throw new Error(error.message);
  return data;
}
// Il database restituisce al massimo 1000 righe per volta.
async function tutte(crea) {
  const out = [];
  for (let da = 0; ; da += 1000) {
    const r = await dati(crea().range(da, da + 999));
    out.push(...r);
    if (r.length < 1000) return out;
  }
}
async function funzione(nome, corpo) {
  const { data, error } = await sb.functions.invoke(nome, { body: corpo });
  if (!error) return data;
  let msg = 'Connessione non riuscita. Riprova.';
  try { msg = (await error.context.json()).errore || msg; } catch { /* risposta senza dettagli */ }
  throw new Error(msg);
}
const vecchia = (s) => s.stato_italia !== 'completato' && Date.now() - new Date(s.aggiornata_il) > GIORNI_VALIDITA * 864e5;

/* ---------- accesso ---------- */
function vistaAccesso(invito) {
  const err = h('p', { class: 'errore', role: 'alert' });
  const invia = h('button', { class: 'pulsante' }, invito ? 'Crea account' : 'Entra');
  const form = h('form', {
    onsubmit: async (ev) => {
      ev.preventDefault();
      const email = form.elements.email.value.trim(), password = form.elements.password.value;
      invia.disabled = true; err.textContent = '';
      try {
        if (invito) await funzione('registra', { codice: invito, email, password });
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Email o password non corrette.' : 'Accesso non riuscito: ' + error.message);
        location.hash = '#/';
      } catch (e) { err.textContent = e.message; } finally { invia.disabled = false; }
    },
  },
    h('label', {}, 'Email', h('input', { name: 'email', type: 'email', required: true, autocomplete: 'username' })),
    h('label', {}, 'Password', h('input', { name: 'password', type: 'password', required: true, minlength: invito ? 8 : null, autocomplete: invito ? 'new-password' : 'current-password' })),
    err, invia);
  $app.replaceChildren(h('div', { class: 'accesso' },
    h('div', {}, h('h1', {}, 'Collezione manga'),
      h('p', { class: 'tenue' }, invito ? 'Usa l’email a cui è destinato l’invito e scegli una password (almeno 8 caratteri). Il link di invito vale una volta sola.' : 'Entra per vedere i tuoi volumi.')),
    form));
}

/* ---------- collezione ---------- */
// Titolo su due righe fisse e informazioni su una riga: così le schede sono tutte allineate.
const scheda = (href, src, titolo, novel, mancano, ...righe) => h('a', { class: 'scheda', href, title: titolo },
  copertina(src, titolo, novel && h('span', { class: 'targa' }, 'Novel'), mancano > 0 && h('span', { class: 'arrivo' }, mancano === 1 ? 'Manca 1' : 'Mancano ' + mancano)),
  h('h2', {}, titolo), ...righe);
let memoria = null; // ultima collezione caricata: tornando indietro si rivede subito
const filtri = { testo: '', stato: '', ordine: 'titolo' };
async function vistaCollezione(valido) {
  const carica = async () => {
    const righe = await tutte(() => sb.from('riepilogo').select('*').order('titolo').order('id'));
    await firma(righe);
    return righe;
  };
  let serie = memoria?.length ? memoria : await carica();
  if (!valido()) return;
  const daMemoria = serie === memoria;
  memoria = serie;
  if (!serie.length) {
    $app.replaceChildren(h('div', { class: 'vuoto' }, h('h1', {}, 'La tua collezione è vuota'),
      h('p', { class: 'tenue' }, 'Cerca una serie, aprila e tocca i volumi che hai: si accendono a colori.'),
      h('a', { class: 'pulsante link', href: '#/cerca' }, 'Cerca una serie')));
    return;
  }
  const somma = (k) => serie.reduce((t, s) => t + Number(s[k]), 0);
  const griglia = h('div', { class: 'griglia' });
  const filtro = h('input', { type: 'search', value: filtri.testo, placeholder: 'Filtra per titolo o autore', 'aria-label': 'Filtra per titolo o autore', oninput: () => disegna() });
  const ordine = h('select', { 'aria-label': 'Ordina', onchange: () => disegna() },
    h('option', { value: 'titolo' }, 'Titolo'), h('option', { value: 'recenti' }, 'Aggiunte di recente'),
    h('option', { value: 'volumi' }, 'Più volumi'), h('option', { value: 'mancano' }, 'Più mancanti'));
  const stato = h('select', { 'aria-label': 'Mostra', onchange: () => disegna() },
    h('option', { value: '' }, 'Tutte le serie'), h('option', { value: 'leggere' }, 'Con volumi da leggere'), h('option', { value: 'lette' }, 'Lette tutte'));
  const stati = { '': () => true, leggere: (s) => s.letti < s.unici, lette: (s) => s.posseduti > 0 && s.letti >= s.unici };
  const ordini = {
    titolo: (a, b) => a.titolo.localeCompare(b.titolo, 'it'),
    recenti: (a, b) => b.aggiunta_il.localeCompare(a.aggiunta_il),
    volumi: (a, b) => b.posseduti - a.posseduti,
    mancano: (a, b) => b.mancano - a.mancano,
  };
  ordine.value = filtri.ordine; stato.value = filtri.stato;
  function disegna() {
    Object.assign(filtri, { testo: filtro.value, stato: stato.value, ordine: ordine.value });
    const q = filtro.value.trim().toLowerCase();
    const viste = serie.filter((s) => stati[stato.value](s) && [s.titolo, s.titolo_originale, s.autori].some((t) => (t || '').toLowerCase().includes(q))).sort(ordini[ordine.value]);
    griglia.replaceChildren(...viste.map((s) => scheda('#/serie/' + s.id, s.copertina, s.titolo, s.tipo === 'novel', s.mancano,
      h('p', { class: 'tenue piccolo riga' }, conta(s.posseduti, 'volume', 'volumi')),
      h('p', { class: 'piccolo riga avanti' }, avanzamento(s.letti, s.unici), !s.posseduti ? 'Niente da leggere' : s.letti >= s.unici ? 'Letti tutti' : `Letti ${s.letti} di ${s.unici}`))));
    if (!viste.length) griglia.append(h('p', { class: 'tenue' }, 'Nessuna serie corrisponde al filtro.'));
  }
  const n = (v, t) => h('div', {}, h('b', {}, v), h('span', { class: 'tenue' }, t));
  const numeri = h('div', { class: 'numeri' });
  const totali = () => numeri.replaceChildren(n(somma('posseduti'), 'volumi'), n(serie.length, 'serie'), n(somma('letti'), 'letti'), n(euro(somma('valore')), 'prezzo di copertina'));
  $app.replaceChildren(h('h1', {}, 'La mia collezione'), numeri, h('div', { class: 'barra' }, filtro, stato, ordine), griglia);
  totali(); disegna(); ripristinaPosizione();
  if (daMemoria) {
    const nuove = await carica();
    if (!valido()) return;
    if (!nuove.length) { memoria = null; return vistaCollezione(valido); }
    const uguali = JSON.stringify(nuove) === JSON.stringify(serie);
    serie = memoria = nuove;
    if (!uguali) { totali(); disegna(); }
  }
  aggiornaVecchie(serie);
}
let aggiornate = false;
async function aggiornaVecchie(serie) {
  if (aggiornate) return;
  aggiornate = true;
  for (const s of serie.filter(vecchia).slice(0, 5)) {
    try { await funzione('catalogo', { azione: 'serie', id: s.id }); } catch { return; }
  }
}

/* ---------- mancanti ---------- */
async function vistaMancanti(valido) {
  const righe = await tutte(() => sb.from('mancanti').select('*').order('uscita').order('id'));
  await firma(righe);
  if (!valido()) return;
  const arrivo = righe.filter((v) => v.uscita > oggi());
  const usciti = righe.filter((v) => !(v.uscita > oggi())).sort((a, b) => a.serie.localeCompare(b.serie, 'it') || a.ordine - b.ordine);
  const lista = (vv) => h('ul', { class: 'elenco' }, vv.map((v) => {
    const li = h('li', {}, copertina(v.copertina, v.numero),
      h('div', {}, h('a', { href: '#/serie/' + v.serie_id }, nomeVolume(v)),
        h('p', { class: 'tenue piccolo' }, [v.uscita && giorno(v.uscita), v.editore, v.prezzo != null && euro(v.prezzo)].filter(Boolean).join(', '))),
      h('button', {
        class: 'pulsante', 'aria-label': 'Segna come preso: ' + nomeVolume(v),
        onclick: async (ev) => {
          ev.target.disabled = true;
          try { await dati(sb.from('posseduti').insert({ volume_id: v.id })); li.remove(); avvisa(nomeVolume(v) + ' aggiunto'); }
          catch (e) { ev.target.disabled = false; avvisa('Non salvato: ' + e.message); }
        },
      }, "Ce l'ho"));
    return li;
  }));
  $app.replaceChildren(h('h1', {}, 'Volumi mancanti'),
    h('p', { class: 'tenue' }, 'Solo delle edizioni che hai già iniziato. Variant e cofanetti sono esclusi.'), h('br'),
    ...(righe.length ? [
      arrivo.length ? h('h2', {}, 'In arrivo') : null, arrivo.length ? lista(arrivo) : null,
      usciti.length ? h('h2', {}, `Già usciti (${usciti.length})`) : null, usciti.length ? lista(usciti) : null,
    ].filter(Boolean) : [h('div', { class: 'vuoto' }, h('p', {}, 'Non ti manca nulla.'))]));
}

/* ---------- cerca ---------- */
const ricerche = new Map(); // tornando indietro i risultati ricompaiono subito
async function vistaCerca(valido, testo) {
  const esito = h('div');
  const campo = h('input', { type: 'search', name: 'q', value: testo, placeholder: 'Titolo del manga o della novel', 'aria-label': 'Titolo della serie', autocomplete: 'off' });
  $app.replaceChildren(h('h1', {}, 'Cerca una serie'), h('br'),
    h('form', { class: 'barra', onsubmit: (ev) => { ev.preventDefault(); location.hash = '#/cerca/' + encodeURIComponent(campo.value.trim()); } },
      campo, h('button', { class: 'pulsante' }, 'Cerca')), esito);
  if (!testo) { campo.focus(); return; }
  esito.replaceChildren(h('p', { class: 'tenue' }, 'Cerco su AnimeClick…'));
  try {
    const risultati = ricerche.get(testo) || (await funzione('catalogo', { azione: 'cerca', testo })).risultati;
    ricerche.set(testo, risultati);
    if (!valido()) return;
    esito.replaceChildren(risultati.length
      ? h('div', { class: 'griglia' }, risultati.map((r) => scheda(`#/serie/${r.id}/${r.slug}/${r.tipo}`, r.copertina, r.titolo, r.tipo === 'novel', 0,
        h('p', { class: 'tenue piccolo riga' }, [r.anno, r.categoria !== 'Novel' && r.categoria].filter(Boolean).join(', ') || '\u00a0'))))
      : h('p', {}, 'Nessun risultato. Prova con una sola parola del titolo o con il titolo originale.'));
  } catch (e) { if (valido()) esito.replaceChildren(h('p', { class: 'errore', role: 'alert' }, e.message)); }
}

/* ---------- serie ---------- */
async function caricaSerie(id) {
  const [serie, volumi, presi, seguita] = await Promise.all([
    dati(sb.from('serie').select('*').eq('id', id).maybeSingle()),
    tutte(() => sb.from('volumi').select('*').eq('serie_id', id).order('ordine').order('id')),
    tutte(() => sb.from('posseduti').select('volume_id, letto, volumi!inner(serie_id)').eq('volumi.serie_id', id).order('volume_id')),
    dati(sb.from('seguite').select('serie_id').eq('serie_id', id).maybeSingle()),
  ]);
  await firma(volumi);
  return { serie, volumi, presi: new Map(presi.map((p) => [p.volume_id, p.letto])), seguita: !!seguita };
}
async function vistaSerie(valido, id, slug, tipo) {
  $app.replaceChildren(h('p', { class: 'tenue' }, 'Carico i volumi…'));
  let d = await caricaSerie(id);
  if (!valido()) return;
  if (!d.serie) {
    await funzione('catalogo', { azione: 'serie', id, slug, tipo });
    d = await caricaSerie(id);
    if (!valido()) return;
  } else if (vecchia(d.serie)) {
    funzione('catalogo', { azione: 'serie', id }).then(() => caricaSerie(id)).then((n) => { if (valido()) { d = n; disegna(); } }).catch(() => {});
  }
  let scelta = '';
  // Se la serie non ha copertina: primo volume posseduto, altrimenti primo volume (come nella vista "riepilogo").
  const copertinaSerie = () => {
    const conCopertina = d.volumi.filter((v) => v.copertina);
    return d.serie.copertina || (conCopertina.find((v) => d.presi.has(v.id)) || conCopertina[0])?.copertina;
  };

  async function segui() {
    if (d.seguita) return;
    await dati(sb.from('seguite').upsert({ utente: utente.id, serie_id: id }));
    d.seguita = true;
  }
  // Aggiorna subito la pagina e torna indietro se il salvataggio non riesce.
  async function cambia(volumi, posseduto) {
    const prima = new Map(d.presi);
    for (const v of volumi) posseduto ? d.presi.set(v.id, d.presi.get(v.id) ?? false) : d.presi.delete(v.id);
    disegna();
    try {
      if (posseduto) {
        await segui();
        const nuovi = volumi.filter((v) => !prima.has(v.id)).map((v) => ({ utente: utente.id, volume_id: v.id }));
        if (nuovi.length) await dati(sb.from('posseduti').upsert(nuovi, { ignoreDuplicates: true }));
      } else {
        const ids = volumi.map((v) => v.id);
        for (let i = 0; i < ids.length; i += 200) await dati(sb.from('posseduti').delete().in('volume_id', ids.slice(i, i + 200)));
      }
    } catch (e) { d.presi = prima; avvisa('Non salvato: ' + e.message); }
    if (valido()) disegna();
  }
  // La lettura riguarda il numero, non la copia: l'1 normale e l'1 variant sono un solo volume da leggere.
  // Il database assegna la stessa "base" a un'edizione e alle sue variant.
  const chiave = (v) => (v.base || v.edizione.toLowerCase()) + '|' + v.numero;
  function daLeggere(base) {
    const gruppi = new Map();
    for (const v of d.volumi) if (d.presi.has(v.id) && (v.base || v.edizione.toLowerCase()) === base) gruppi.set(chiave(v), [...(gruppi.get(chiave(v)) || []), v]);
    return [...gruppi.values()].map((copie) => ({ numero: copie[0].numero, copie, letto: copie.some((v) => d.presi.get(v.id)) }))
      .sort((a, b) => !a.numero - !b.numero || a.numero.localeCompare(b.numero, 'it', { numeric: true }));
  }
  const letto = (v) => d.volumi.some((x) => d.presi.get(x.id) && chiave(x) === chiave(v));
  async function segnaLetti(numeri, valore) {
    const ids = numeri.flatMap((n) => n.copie).filter((v) => d.presi.has(v.id) && d.presi.get(v.id) !== valore).map((v) => v.id);
    for (const i of ids) d.presi.set(i, valore);
    disegna();
    try {
      for (let i = 0; i < ids.length; i += 200) await dati(sb.from('posseduti').update({ letto: valore }).in('volume_id', ids.slice(i, i + 200)));
      return true;
    } catch (e) {
      for (const i of ids) if (d.presi.has(i)) d.presi.set(i, !valore);
      avvisa('Non salvato: ' + e.message); if (valido()) disegna();
      return false;
    }
  }
  async function segnaInsieme(numeri, valore) {
    const cambiati = numeri.filter((n) => n.letto !== valore);
    if (await segnaLetti(cambiati, valore)) avvisa(`${conta(cambiati.length, 'volume segnato', 'volumi segnati')} come ${valore ? (cambiati.length === 1 ? 'letto' : 'letti') : 'da leggere'}`,
      { testo: 'Annulla', fai: () => valido() && segnaLetti(cambiati, !valore) });
  }
  // Di solito si legge in ordine: dopo un volume propone di segnare anche i precedenti.
  async function leggi(v) {
    const numeri = daLeggere(v.base || v.edizione.toLowerCase());
    const i = numeri.findIndex((n) => n.copie.includes(v)), valore = !numeri[i].letto;
    if (!await segnaLetti([numeri[i]], valore) || !valore || !valido()) return;
    const prima = numeri.slice(0, i).filter((n) => !n.letto);
    if (prima.length) avvisa(`${v.numero ? 'Volume ' + v.numero : 'Volume'} letto`,
      { testo: prima.length === 1 ? 'Segna anche il precedente' : `Segna anche i ${prima.length} precedenti`, fai: () => valido() && segnaInsieme(prima, true) });
  }
  function lettura(base) {
    const numeri = daLeggere(base);
    if (numeri.length < 2) return null;
    const letti = numeri.filter((n) => n.letto).length, tutti = letti === numeri.length;
    const prossimo = numeri.find((n) => !n.letto);
    return h('div', { class: 'lettura' },
      h('div', { class: 'stato' }, h('span', {}, tutti ? `Letti tutti e ${numeri.length}` : `Letti ${letti} di ${numeri.length}`), avanzamento(letti, numeri.length)),
      prossimo && h('button', { class: 'pulsante', 'data-k': 'n' + base, onclick: () => segnaLetti([prossimo], true) }, prossimo.numero ? `Ho letto il ${prossimo.numero}` : 'Ho letto il prossimo'),
      h('button', { class: 'piano', 'data-k': 't' + base, onclick: () => segnaInsieme(numeri, !tutti) }, tutti ? 'Segna da leggere' : 'Segna tutti letti'));
  }
  async function rimuovi() {
    if (d.presi.size && !confirm(`Togliere "${d.serie.titolo}" e i ${d.presi.size} volumi segnati dalla collezione?`)) return;
    try {
      if (d.presi.size) await cambia(d.volumi, false);
      await dati(sb.from('seguite').delete().eq('serie_id', id));
      location.replace('#/');
    } catch (e) { avvisa('Non rimossa: ' + e.message); }
  }
  const manuale = h('details', {}, h('summary', {}, 'Manca un volume? Aggiungilo a mano'));
  const formManuale = h('form', {
    onsubmit: async (ev) => {
      ev.preventDefault();
      const f = formManuale.elements, prezzo = parseFloat(f.prezzo.value.replace(',', '.'));
      const invia = formManuale.querySelector('button');
      let nuova = null;
      invia.disabled = true;
      try {
        if (f.copertina.files[0]) nuova = await caricaImmagine(f.copertina.files[0]);
        let [v] = await dati(sb.from('volumi').insert({
          serie_id: id, edizione: f.edizione.value.trim(), numero: f.numero.value.trim(), ordine: 100000, copertina: nuova,
          prezzo: Number.isFinite(prezzo) ? prezzo : null, uscita: f.uscita.value || null, editore: f.editore.value.trim() || null, creato_da: utente.id,
        }).select());
        nuova = null; // ora appartiene al volume
        v = await dati(sb.from('volumi').select('*').eq('id', v.id).single()); // con la base calcolata dal database
        d.volumi.push(v); formManuale.reset(); manuale.open = false;
        await cambia([v], true); avvisa(nomeVolume(v) + ' aggiunto');
      } catch (e) { buttaImmagine(nuova); avvisa('Non aggiunto: ' + e.message); } finally { invia.disabled = false; }
    },
  },
    h('label', {}, 'Edizione', h('input', { name: 'edizione', required: true, maxlength: 200, value: d.serie.titolo })),
    h('label', {}, 'Numero', h('input', { name: 'numero', maxlength: 20 })),
    h('label', {}, 'Editore', h('input', { name: 'editore', maxlength: 100 })),
    h('label', {}, 'Prezzo (€)', h('input', { name: 'prezzo', inputmode: 'decimal' })),
    h('label', {}, 'Data di uscita', h('input', { name: 'uscita', type: 'date' })),
    h('label', {}, 'Copertina (facoltativa)', h('input', { name: 'copertina', type: 'file', accept: 'image/*' })),
    h('button', { class: 'pulsante' }, 'Aggiungi'));
  manuale.append(formManuale);

  function volume(v) {
    const preso = d.presi.has(v.id), giaLetto = preso && letto(v), futuro = v.uscita > oggi();
    return h('div', { class: 'volume' },
      h('button', { class: 'prendi', 'aria-pressed': String(preso), 'aria-label': nomeVolume(v) + ', ce l\'ho', 'data-k': 'p' + v.id, onclick: () => cambia([v], !preso) },
        copertina(v.copertina, nomeVolume(v), h('span', { class: 'segno', 'aria-hidden': 'true' }, '✓'), futuro && h('span', { class: 'arrivo' }, 'In arrivo')),
        h('strong', {}, v.numero || 'Volume unico'),
        h('span', { class: 'tenue piccolo riga' }, v.uscita ? giorno(v.uscita) : '\u00a0'),
        h('span', { class: 'tenue piccolo riga' }, v.prezzo != null ? euro(v.prezzo) : '\u00a0')),
      preso && h('button', { class: 'letto', role: 'checkbox', 'aria-checked': String(giaLetto), 'aria-label': 'Letto: ' + nomeVolume(v), 'data-k': 'l' + v.id, onclick: () => leggi(v) }, h('span', { class: 'casella', 'aria-hidden': 'true' }), 'Letto'),
      v.creato_da && h('button', { class: 'piano piccolo', onclick: () => cambiaCopertina(v) }, v.copertina ? 'Cambia copertina' : 'Aggiungi copertina'),
      v.creato_da && h('button', { class: 'piano piccolo', onclick: () => eliminaManuale(v) }, 'Elimina'));
  }
  function cambiaCopertina(v) {
    const scegli = h('input', { type: 'file', accept: 'image/*', hidden: true });
    scegli.addEventListener('cancel', () => scegli.remove());
    scegli.addEventListener('change', async () => {
      const file = scegli.files[0], prima = v.copertina;
      scegli.remove();
      if (!file) return;
      avvisa('Carico la copertina…');
      let nuova = null;
      try {
        nuova = await caricaImmagine(file);
        const salvati = await dati(sb.from('volumi').update({ copertina: nuova }).eq('id', v.id).select('id'));
        if (!salvati.length) throw new Error('volume non trovato.');
        v.copertina = nuova; buttaImmagine(prima);
        avvisa('Copertina salvata'); if (valido()) disegna();
      } catch (e) { buttaImmagine(nuova); avvisa('Copertina non salvata: ' + e.message); }
    });
    document.body.append(scegli); // Safari ignora i campi file fuori dalla pagina
    scegli.click();
  }
  async function eliminaManuale(v) {
    if (!confirm(`Eliminare "${nomeVolume(v)}", che avevi aggiunto a mano?`)) return;
    try { await dati(sb.from('volumi').delete().eq('id', v.id)); d.volumi = d.volumi.filter((x) => x !== v); d.presi.delete(v.id); buttaImmagine(v.copertina); disegna(); }
    catch (e) { avvisa('Non eliminato: ' + e.message); }
  }

  // Le copertine già in pagina vengono riusate, così un tocco non le fa ricaricare.
  function disegna() {
    const s = d.serie, fuoco = document.activeElement?.dataset?.k;
    const scorrimento = document.querySelector('.chip')?.scrollLeft || 0;
    const gruppi = new Map();
    for (const v of d.volumi) gruppi.set(v.edizione, [...(gruppi.get(v.edizione) || []), v]);
    if (scelta && !gruppi.has(scelta)) scelta = '';
    // Una sola riga di avanzamento per edizione e sue variant: nel gruppo visibile con più volumi posseduti.
    const visibili = [...gruppi].filter(([g]) => !scelta || g === scelta), migliori = new Map();
    for (const [g, vv] of visibili) {
      const base = vv[0].base || g.toLowerCase(), n = vv.filter((v) => d.presi.has(v.id)).length;
      if (n && n > (migliori.get(base)?.n || 0)) migliori.set(base, { g, n });
    }
    const riga = new Map([...migliori].map(([base, m]) => [m.g, base]));
    const vecchi = new Map([...$app.querySelectorAll('.prendi img')].map((i) => [i.closest('.prendi').dataset.k, i]));
    const chip = (nome, val) => h('button', { 'aria-pressed': String(scelta === val), onclick: () => { scelta = val; disegna(); } }, nome);
    $app.replaceChildren(
      h('div', { class: 'testa' }, copertina(copertinaSerie(), s.titolo), h('div', {},
        h('div', {}, h('h1', {}, s.titolo), h('p', { class: 'tenue' }, [s.tipo === 'novel' && 'Novel', s.autori, s.anno, s.stato_italia && 'in Italia: ' + s.stato_italia].filter(Boolean).join(', '))),
        h('p', {}, `Ne hai ${d.presi.size} su ${d.volumi.length}, variant comprese`),
        h('p', { class: 'piccolo' }, h('a', { href: `https://www.animeclick.it/${s.tipo}/${s.id}/${s.slug}`, target: '_blank', rel: 'noopener' }, 'Scheda su AnimeClick')),
        d.seguita ? h('button', { class: 'piano', onclick: rimuovi }, 'Togli dalla collezione')
          : h('button', { class: 'pulsante', onclick: () => segui().then(disegna, (e) => avvisa('Non salvato: ' + e.message)) }, 'Aggiungi alla collezione'))),
      gruppi.size > 1 ? h('div', { class: 'chip', role: 'group', 'aria-label': 'Edizioni' }, chip('Tutte', ''), [...gruppi.keys()].map((g) => chip(g, g))) : '',
      ...visibili.map(([g, vv]) => {
        const usciti = vv.filter((v) => !(v.uscita > oggi())), completo = usciti.every((v) => d.presi.has(v.id));
        return h('section', { class: 'gruppo' }, h('header', {}, h('h2', {}, g),
          usciti.length > 1 && h('button', { class: 'piano', onclick: () => {
            if (completo && !confirm(`Togliere tutti i volumi di "${g}"?`)) return;
            cambia(completo ? vv : usciti, !completo);
          } }, completo ? 'Togli tutti' : `Ho tutti i ${usciti.length} usciti`)),
        riga.get(g) && lettura(riga.get(g)), h('div', { class: 'volumi' }, vv.map(volume)));
      }),
      d.volumi.length ? '' : h('p', { class: 'tenue' }, 'AnimeClick non elenca ancora volumi italiani per questa serie.'),
      manuale);
    for (const b of $app.querySelectorAll('.prendi')) {
      const img = b.querySelector('img'), prima = vecchi.get(b.dataset.k);
      if (img && prima?.src === img.src) img.replaceWith(prima);
    }
    const c = document.querySelector('.chip'); if (c) c.scrollLeft = scorrimento;
    if (fuoco) $app.querySelector(`[data-k="${fuoco}"]`)?.focus({ preventScroll: true });
  }
  disegna();
}

/* ---------- app installabile ---------- */
let invitoInstallazione = null, senzaRete = false;
const $installa = document.getElementById('installa');
addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); invitoInstallazione = ev; $installa.hidden = false; });
addEventListener('appinstalled', () => { invitoInstallazione = null; $installa.hidden = true; });
$installa.addEventListener('click', () => { invitoInstallazione?.prompt(); invitoInstallazione = null; $installa.hidden = true; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Avvio offline non disponibile:', e));
addEventListener('online', () => { if (senzaRete) mostra(); });
function vistaSenzaRete() {
  senzaRete = true;
  $app.replaceChildren(h('div', { class: 'vuoto' }, h('h1', {}, 'Nessuna connessione'),
    h('p', { class: 'tenue' }, 'La collezione si carica appena torna la connessione.'),
    h('button', { class: 'pulsante', onclick: mostra }, 'Riprova')));
}

/* ---------- indietro ---------- */
// Ogni pagina visitata ha un numero, salvato nella cronologia del browser: serve a sapere se
// c'è una pagina precedente nell'app e a ritrovare il punto in cui si era.
history.scrollRestoration = 'manual';
const posizioni = new Map();
let indice = null, daRipristinare = null, ultimoCambio = 0;
function segnaPagina() {
  ultimoCambio = Date.now();
  if (indice != null) posizioni.set(indice, scrollY);
  let i = history.state?.i;
  if (i == null) {
    i = indice == null ? 0 : indice + 1;
    history.replaceState({ i }, '');
    posizioni.delete(i);
  }
  indice = i;
}
function ripristinaPosizione() {
  if (daRipristinare != null) scrollTo(0, daRipristinare);
  daRipristinare = null;
}
function indietro() { indice > 0 ? history.back() : location.replace('#/'); }
const $indietro = document.getElementById('indietro');
$indietro.addEventListener('click', indietro);

// Swipe verso destra. Se il telefono ha già il suo gesto, annulla il tocco e questo non scatta.
const $freccia = document.getElementById('freccia');
let gesto = null;
const fineGesto = () => { gesto = null; $freccia.style.transform = ''; $freccia.classList.remove('pronta'); };
addEventListener('touchstart', (ev) => {
  fineGesto();
  const t = ev.touches[0];
  if (ev.touches.length > 1 || $indietro.hidden || visualViewport?.scale > 1.01 || ev.target.closest?.('input, select, .chip')) return;
  gesto = { x: t.clientX, y: t.clientY, ora: Date.now(), attivo: false, dx: 0 };
}, { passive: true });
addEventListener('touchmove', (ev) => {
  if (!gesto) return;
  if (ev.touches.length > 1) return fineGesto();
  const dx = ev.touches[0].clientX - gesto.x, dy = Math.abs(ev.touches[0].clientY - gesto.y);
  if (!gesto.attivo) {
    if (dy > 12 && dy > dx) return fineGesto(); // sta scorrendo la pagina
    if (dx < 14 || dx < dy * 1.5) return;
    gesto.attivo = true;
  }
  gesto.dx = dx;
  $freccia.style.transform = `translateX(${Math.max(0, Math.min(dx, 90))}px)`;
  $freccia.classList.toggle('pronta', dx > 80);
}, { passive: true });
addEventListener('touchend', () => {
  const vai = gesto?.attivo && gesto.dx > 80 && ultimoCambio < gesto.ora;
  fineGesto();
  if (vai) indietro();
});
addEventListener('touchcancel', fineGesto);

/* ---------- navigazione ---------- */
async function mostra() {
  const mio = ++giro, valido = () => mio === giro;
  const testata = document.getElementById('testata');
  testata.hidden = !utente;
  $indietro.hidden = true;
  senzaRete = false;
  if (!navigator.onLine) return vistaSenzaRete();
  const invito = location.hash.match(/^#invito=([\w-]+)$/)?.[1];
  if (!utente) return vistaAccesso(invito);
  const [, pagina = '', a = '', b = '', tipo = 'manga'] = location.hash.split('/');
  for (const l of testata.querySelectorAll('nav a')) {
    const qui = l.getAttribute('href') === '#/' + (pagina === 'mancanti' || pagina === 'cerca' ? pagina : pagina === 'serie' ? '-' : '');
    qui ? l.setAttribute('aria-current', 'page') : l.removeAttribute('aria-current');
  }
  // Collezione è la prima pagina: da lì non si torna indietro.
  $indietro.hidden = !(pagina === 'serie' || (indice > 0 && (pagina === 'cerca' || pagina === 'mancanti')));
  testata.classList.toggle('con-indietro', !$indietro.hidden);
  daRipristinare = posizioni.get(indice) || 0;
  if (!daRipristinare) scrollTo(0, 0);
  try {
    if (pagina === 'cerca') await vistaCerca(valido, decodeURIComponent(a));
    else if (pagina === 'mancanti') await vistaMancanti(valido);
    else if (pagina === 'serie' && /^\d+$/.test(a)) await vistaSerie(valido, Number(a), b, tipo);
    else await vistaCollezione(valido);
    if (valido()) ripristinaPosizione();
  } catch (e) {
    if (valido() && (!navigator.onLine || /failed to fetch|load failed|networkerror/i.test(e.message))) return vistaSenzaRete();
    if (valido()) $app.replaceChildren(h('div', { class: 'vuoto' }, h('p', { class: 'errore', role: 'alert' }, e.message), h('button', { class: 'pulsante', onclick: mostra }, 'Riprova')));
  }
}
document.getElementById('esci').addEventListener('click', () => sb.auth.signOut({ scope: 'local' }));
addEventListener('hashchange', () => { segnaPagina(); mostra(); });
segnaPagina();
sb.auth.onAuthStateChange((_evento, sessione) => {
  const nuovo = sessione?.user ?? null, cambiato = nuovo?.id !== utente?.id || !giro;
  utente = nuovo;
  if (cambiato) { memoria = null; ricerche.clear(); Object.assign(filtri, { testo: '', stato: '', ordine: 'titolo' }); }
  if (cambiato) setTimeout(mostra); // fuori dal callback: supabase-js non ammette chiamate al suo interno
});
