// Tiene in memoria solo i file dell'app, mai i dati della collezione.
// Prima la rete, così gli aggiornamenti arrivano subito; la copia serve senza connessione o con rete molto lenta.
const COPIA = 'app-v1';
const FILE = ['./', 'stile.css', 'supabase.js', 'config.js', 'app.js', 'manifest.webmanifest', 'icona.svg', 'icona-192.png'];
const ATTESA = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(COPIA).then((c) => c.addAll(FILE.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('app-') && n !== COPIA).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  const chiave = e.request.mode === 'navigate' ? self.registration.scope : e.request.url;
  const rete = fetch(e.request.url, { cache: 'no-cache' }).then(async (r) => {
    if (r.ok) await (await caches.open(COPIA)).put(chiave, r.clone());
    return r;
  });
  e.waitUntil(rete.catch(() => {}));
  e.respondWith((async () => {
    const copia = await caches.match(chiave);
    if (!copia) return rete;
    const lenta = new Promise((ok) => setTimeout(() => ok(copia), ATTESA));
    return Promise.race([rete.catch(() => copia), lenta]);
  })());
});
