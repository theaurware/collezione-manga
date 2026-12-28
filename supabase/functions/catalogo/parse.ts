// Lettura delle pagine di AnimeClick. Nessuna dipendenza: solo espressioni regolari sul markup.
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', agrave: 'à', egrave: 'è', eacute: 'é', igrave: 'ì', ograve: 'ò', ugrave: 'ù' };

export function testo(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, h, n) =>
      d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ').trim();
}

export function immagine(src?: string): string | null {
  if (!src || /no[-_]?(cover|image|found)|images\/restricted/i.test(src)) return null;
  const pulito = src.replace(/&amp;/g, '&').replace(/&#0?39;/g, "'");
  const u = new URL(pulito, 'https://www.animeclick.it');
  return u.hostname.endsWith('animeclick.it') ? u.href.replace(/^http:/, 'https:') : null;
}

export type Tipo = 'manga' | 'novel';
export interface Trovata { id: number; tipo: Tipo; slug: string; titolo: string; copertina: string | null; categoria: string | null; anno: number | null }

export function leggiRicerca(html: string): Trovata[] {
  const out: Trovata[] = [];
  for (const b of html.split('item-search-item').slice(1)) {
    const t = b.match(/<h4>\s*<a href="\/(manga|novel)\/(\d+)\/([^"\/?#]+)[^"]*">([\s\S]*?)<\/a>/);
    if (!t) continue;
    out.push({
      id: +t[2], tipo: t[1] as Tipo, slug: t[3], titolo: testo(t[4]),
      copertina: immagine(b.match(/<img[^>]*\ssrc="([^"]+)"/)?.[1]),
      categoria: testo(b.match(/<li>\s*categoria:([\s\S]*?)<\/li>/)?.[1] ?? '') || null,
      anno: +(b.match(/anno inizio:\s*(\d{4})/)?.[1] ?? 0) || null,
    });
  }
  return out;
}

export interface Volume { id: number; edizione_id: number | null; edizione: string; numero: string; ordine: number; nota: string | null; prezzo: number | null; uscita: string | null; editore: string | null; copertina: string | null }

// Restituisce anche il numero di righe della tabella, per accorgersi se qualcuna non è stata capita.
export function leggiEdizioni(html: string): { righe: number; volumi: Volume[] } {
  const tab = html.match(/<table id="table-edizioni"[\s\S]*?<\/table>/)?.[0] ?? '';
  const righe = (tab.split('<tbody>')[1] ?? '').split(/<tr[^>]*>/).slice(1);
  const nomi = new Map<string, string>();
  for (const m of html.matchAll(/<option value="(\d+)">([\s\S]*?)<\/option>/g)) nomi.set(m[1], testo(m[2]));
  const volumi: Volume[] = [];
  righe.forEach((r, i) => {
    if (/bandiere\/16\/(?!IT\.)\w+\.png/.test(r)) return; // solo edizioni italiane
    const a = r.match(/href="\/edizione\/(\d+)\/[^"]*">([\s\S]*?)<\/a>/);
    if (!a) return;
    const taglio = a[2].lastIndexOf('&nbsp;');
    const titolo = testo(taglio < 0 ? a[2] : a[2].slice(0, taglio));
    const numero = taglio < 0 ? '' : testo(a[2].slice(taglio + 6));
    const celle = [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]);
    const ed = celle[0]?.trim() ?? '';
    const iPrezzo = celle.findIndex((c) => /&euro;|€/.test(c));
    const data = r.match(/>\s*(\d{2})\/(\d{2})\/(\d{4})\s*</);
    const cellaEditore = celle.find((c) => /bandiere\//.test(c));
    const prezzo = iPrezzo < 0 ? NaN : parseFloat(testo(celle[iPrezzo]).replace(/\./g, '').replace(',', '.'));
    volumi.push({
      id: +a[1], edizione_id: +ed || null, edizione: nomi.get(ed) || titolo, numero, ordine: i,
      nota: celle.length >= 8 ? testo(celle[3]) || null : null,
      prezzo: Number.isFinite(prezzo) ? prezzo : null,
      uscita: data ? `${data[3]}-${data[2]}-${data[1]}` : null,
      editore: cellaEditore ? testo(cellaEditore) || null : null,
      copertina: immagine(r.match(/data-img="([^"]+)"/)?.[1]),
    });
  });
  // Le ristampe si saltano, ma solo se in elenco c'è anche il volume originale.
  const chiave = (v: Volume) => v.edizione + '|' + v.numero;
  const ristampa = (v: Volume) => /ristampa/i.test(v.nota ?? '');
  const originali = new Set(volumi.filter((v) => !ristampa(v)).map(chiave));
  return { righe: righe.length, volumi: volumi.filter((v) => !ristampa(v) || !originali.has(chiave(v))) };
}

export function leggiScheda(html: string) {
  const campi = new Map<string, string>();
  for (const m of html.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)) campi.set(testo(m[1]).toLowerCase(), m[2]);
  const val = (k: string) => testo(campi.get(k) ?? '') || null;
  const persone = [...['storia', 'disegni', 'storia e disegni', 'autore'].flatMap((k) =>
    [...(campi.get(k) ?? '').matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)].map((m) => testo(m[1])))];
  return {
    titolo: testo(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? '') || null,
    titolo_originale: val('titolo originale'),
    autori: [...new Set(persone)].join(', ') || null,
    categoria: [...(campi.get('categoria') ?? '').matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)].map((m) => testo(m[1])).join(', ') || null,
    anno: +(val('anno')?.match(/\d{4}/)?.[0] ?? 0) || null,
    stato_italia: val('stato in italia'),
    stato_patria: val('stato in patria'),
    copertina: immagine(html.match(/<img[^>]*itemprop="image"[^>]*\ssrc="([^"]+)"/)?.[1] ?? html.match(/<meta property="og:image" content="([^"]+)"/)?.[1]),
  };
}
