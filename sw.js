/* ScoutHub : fonctionnement hors ligne et cache des applications.
 *  - Pages du portail : réseau d'abord (toujours à jour) ; sans réseau, ou s'il est trop lent, dernière copie connue.
 *  - Images : copie affichée tout de suite, rafraîchie derrière.
 *  - Application téléchargée (Mon compte > Hors ligne, voir hors-ligne.js) : servie en entier depuis l'appareil.
 *  - Application non téléchargée : ses gros fichiers au nom unique (empreinte) sont gardés après la première ouverture.
 * Les DONNÉES (outils, documentation, inscriptions) ne passent jamais ici : elles sont chiffrées dans hors-ligne.js. */
const CACHE = "scouthub-assets-v1", MAX = 40, PORTAIL = "scouthub-portail-v1", IMAGES = "scouthub-images-v1", MAX_IMAGES = 400, APP = "scouthub-app-", LENT = 5000;
const IMMUTABLE = /\/[\w.-]+-[0-9a-f]{8,}(_bg)?\.(wasm|js|css)$/;
const AILLEURS = /^(ChatGDB|ScoutMap|CathIA|ScoutDraft|ScoutCAD)$/;   // applications autonomes : elles gèrent elles-mêmes leur cache
const RACINE = new URL("./", self.location.href);
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("scouthub-assets-") && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

const sansRecherche = u => u.origin + (u.pathname.endsWith("/") ? u.pathname + "index.html" : u.pathname);
const bonne = r => r && r.ok && r.status === 200 && !r.redirected && r.type === "basic";
async function limiter(c, max) { const k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - max))) await c.delete(x); }
const pageAbsente = titre => new Response("<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Hors ligne</title><body style=\"font:16px/1.5 system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6fb;color:#000761\"><main style=\"max-width:420px;padding:24px;text-align:center\"><h1 style=\"font-size:22px\">" + titre + "</h1><p>Vous êtes hors ligne. Pour l’utiliser sans réseau, téléchargez-la à l’avance dans Mon compte, onglet Hors ligne.</p><p><a href=\"" + RACINE.pathname + "outils.html\" style=\"color:#000761;font-weight:600\">Retour aux outils</a></p></main></body></html>", { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });

async function portail(e, u) {
  const c = await caches.open(PORTAIL), cle = sansRecherche(u);
  const reseau = fetch(e.request).then(r => { if (bonne(r)) e.waitUntil(c.put(cle, r.clone()).catch(() => {})); return r; });
  reseau.catch(() => {});
  const copie = await c.match(cle);
  if (!copie) return reseau.catch(() => e.request.mode === "navigate" ? pageAbsente("Page indisponible") : Response.error());
  return Promise.race([reseau.catch(() => copie), new Promise(ok => setTimeout(ok, LENT, copie))]);
}
async function image(e, u) {
  const c = await caches.open(IMAGES), cle = sansRecherche(u), copie = await c.match(cle);
  const reseau = fetch(e.request).then(r => { if (bonne(r)) e.waitUntil(c.put(cle, r.clone()).then(() => limiter(c, MAX_IMAGES)).catch(() => {})); return r; });
  if (copie) { e.waitUntil(reseau.catch(() => {})); return copie; }
  return reseau;
}
async function application(e, u, nom) {
  for (const k of await caches.keys()) if (k.startsWith(APP + nom + "@")) {
    const c = await caches.open(k); if (!(await c.match(RACINE.href + nom + "/_complet"))) continue;   // téléchargement inachevé : ignoré
    const copie = await c.match(sansRecherche(u)); if (copie) return copie;
  }
  if (IMMUTABLE.test(u.pathname)) {
    const c = await caches.open(CACHE), copie = await c.match(e.request); if (copie) return copie;
    const r = await fetch(e.request);
    if (bonne(r)) e.waitUntil(c.put(e.request, r.clone()).then(() => limiter(c, MAX)).catch(() => {}));
    return r;
  }
  return fetch(e.request).catch(() => e.request.mode === "navigate" ? pageAbsente("Application non téléchargée") : Response.error());
}
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith(RACINE.pathname) || u.searchParams.has("_direct")) return;   // « _direct » : téléchargement par hors-ligne.js, toujours depuis le réseau
  const rel = u.pathname.slice(RACINE.pathname.length), i = rel.indexOf("/"), dossier = i < 0 ? "" : rel.slice(0, i);
  if (/^(img|miniature|images)$/.test(dossier) || /^assets\/.*\.(png|jpe?g|svg)$/.test(rel)) return e.respondWith(image(e, u));
  if (!dossier) { if (rel === "" || /^[\w-]+\.(html|js|css|webmanifest)$/.test(rel)) e.respondWith(portail(e, u)); return; }
  if (dossier.startsWith("_") || /^(sortie|fichier|taille|document)$/.test(dossier)) return;
  if (AILLEURS.test(dossier)) { if (r.mode === "navigate") e.respondWith(fetch(r).catch(async () => (await caches.match(r, { ignoreSearch: true })) || pageAbsente("Application indisponible"))); return; }
  e.respondWith(application(e, u, dossier));
});
