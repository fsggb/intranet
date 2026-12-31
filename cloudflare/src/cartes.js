// ---------- Relais des cartes IGN (ScoutMap) ----------
// Deux façons d'être accepté : la page est l'une des nôtres (en-tête Referer), ou l'adresse porte le jeton d'une page exportée par ScoutMap (?j=…).
// Un fichier ouvert depuis l'ordinateur, un courriel ou l'intranet n'envoie pas de Referer : sans jeton, il n'aurait pas de carte. Pour tous, l'accès est limité
// aux niveaux de zoom utiles et à la France (large) ; chaque tuile est gardée 30 jours dans le cache de Cloudflare.
import { deB64url, egal, enc, hex, hmac, versB64url } from "./noyau/base.js";

// Jeton d'une page exportée : signé par ce serveur, remis seulement à ScoutMap (POST /ign/jeton, origine contrôlée par le noyau), valable un an et pour la zone
// de la carte exportée. Lisible dans le fichier, il ne donne donc accès à rien d'autre. Le préfixe « cartes: » empêche de l'échanger avec le jeton de ChatGDB.
const DUREE = 365 * 864e5, COTE_MAX = 4;   // degrés
const signature = async (env, charge) => hex(await hmac(env.RELAIS_SECRET, "cartes:" + charge));
export async function jetonCartes(req, env, json, erreur) {
  const { zone } = await req.json().catch(() => ({})) || {};
  if (!Array.isArray(zone) || zone.length !== 4 || !zone.every(Number.isFinite)) return erreur(400, "Zone de la carte attendue : [sud, ouest, nord, est].");
  const [s, o, n, e] = zone.map(v => Math.round(v * 1000) / 1000);
  if (s >= n || o >= e || s < -90 || n > 90 || o < -180 || e > 180) return erreur(400, "Zone de la carte incorrecte.");
  if (n - s > COTE_MAX || e - o > COTE_MAX) return erreur(400, "Carte trop étendue pour une page exportée.");
  if (!env.RELAIS_SECRET) return erreur(503, "Signature indisponible.");
  const expire = Date.now() + DUREE, charge = versB64url(enc.encode(JSON.stringify({ z: [s, o, n, e], x: expire })));
  return json(200, { ok: true, jeton: charge + "." + await signature(env, charge), expire });
}
async function jetonValable(env, jeton, z, x, y) {
  const [charge, sig] = String(jeton || "").slice(0, 400).split(".");
  if (!charge || !sig || !env.RELAIS_SECRET || !egal(await signature(env, charge), sig)) return false;
  let p; try { p = JSON.parse(new TextDecoder().decode(deB64url(charge))); } catch { return false; }
  if (!p || !Array.isArray(p.z) || !(p.x > Date.now())) return false;
  if (z <= 10) return true;   // vue d'ensemble et vignettes : la page s'ouvre sur la France avant de cadrer le tracé
  const lon = c => c / 2 ** z * 360 - 180, lat = l => Math.atan(Math.sinh(Math.PI * (1 - 2 * l / 2 ** z))) * 180 / Math.PI;
  return lat(y + 1) < p.z[2] && lat(y) > p.z[0] && lon(x) < p.z[3] && lon(x + 1) > p.z[1];
}
const COUCHES_IGN = ["GEOGRAPHICALGRIDSYSTEMS.MAPS", "GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN25TOUR", "GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN25TOUR.CV", "GEOGRAPHICALGRIDSYSTEMS.MAPS.BDUNI.J1"];
export async function tuileIgn(req, env, ctx, url) {
  const m = url.pathname.match(/^\/(?:ign|scan25)\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})(?:\.jpg)?$/);
  const refus = (s, t) => new Response(t, { status: s, headers: { "content-type": "text/plain; charset=utf-8", "Access-Control-Allow-Origin": "*" } });
  if (!m) return refus(404, "Tuile inconnue.");
  const z = +m[1], x = +m[2], y = +m[3];
  if (z < 6 || z > 18 || x >= 2 ** z || y >= 2 ** z) return refus(400, "Niveau de zoom hors limites.");
  // Pages autorisées : le site, et le poste de développement (localhost) pour les essais
  const ref = req.headers.get("Referer") || req.headers.get("Origin") || "", ok = String(env.ORIGINES || "").split(",").map(s => s.trim()).filter(Boolean).concat(["http://localhost", "http://127.0.0.1"]);
  if (!ok.some(o => ref === o || ref.startsWith(o + "/") || ref.startsWith(o + ":")) && !await jetonValable(env, url.searchParams.get("j"), z, x, y)) return refus(403, "Carte réservée aux applications de la fédération et aux pages exportées par ScoutMap.");
  const couche = COUCHES_IGN.includes(url.searchParams.get("couche")) ? url.searchParams.get("couche") : "";
  const cache = caches.default, cleCache = new Request("https://cache.scouthub/ign/" + (couche ? couche + "/" : "") + z + "/" + x + "/" + y + ".jpg");
  let res = await cache.match(cleCache);
  if (!res) {
    const cle = env.IGN_SCAN25_KEY && typeof env.IGN_SCAN25_KEY.get === "function" ? await env.IGN_SCAN25_KEY.get() : env.IGN_SCAN25_KEY;
    if (!cle) return refus(503, "Clé IGN absente.");
    const nom = couche || env.IGN_COUCHE || "GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN25TOUR", k = encodeURIComponent(cle);
    // Deux adresses IGN (WMTS puis TMS) : si la première est en panne, la seconde prend le relais
    const sources = [
      "https://data.geopf.fr/private/wmts?apikey=" + k + "&SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=" + encodeURIComponent(nom) + "&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=" + z + "&TILEROW=" + y + "&TILECOL=" + x,
      "https://data.geopf.fr/private/tms/1.0.0/" + encodeURIComponent(nom) + "/" + z + "/" + x + "/" + y + ".jpeg?apikey=" + k
    ];
    let amont = null;
    for (const src of sources) { try { amont = await fetch(src, { headers: { "User-Agent": "ScoutHub-FSGGB" } }); if (amont.ok) break; } catch { amont = null; } }
    if (!amont) return refus(502, "IGN injoignable.");
    if (!amont.ok) { const detail = (await amont.text()).replace(/<[^>]+>/g, " ").replace(/apikey=[^&\s]*/gi, "apikey=…").replace(/\s+/g, " ").trim().slice(0, 160); return refus(amont.status === 404 ? 404 : 502, "Tuile IGN indisponible (" + amont.status + ") : " + detail); }
    res = new Response(amont.body, { status: 200, headers: { "content-type": amont.headers.get("content-type") || "image/jpeg", "cache-control": "public, max-age=2592000", "Access-Control-Allow-Origin": "*" } });
    ctx.waitUntil(cache.put(cleCache, res.clone()));
  }
  return res;
}
