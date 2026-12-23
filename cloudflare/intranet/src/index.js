// Intranet FSGGB (intranet.fsggb.workers.dev) — version 1.0.0.
// Sert le portail ScoutHub (instantané src/files.json, voir construire.mjs) et relaie le reste vers la production,
// mais UNIQUEMENT à une personne connectée : le contrôle se fait ici, avant d'envoyer le moindre octet de page.
//
//   Public           la page de connexion du PORTAIL (index.html et ses fichiers : styles, scripts, logo, config réduite à
//                    l'identité), /_session (POST : pose le cookie après une connexion), /_etat. UNE seule page de connexion.
//   Avec session     tout le reste ; /_deconnexion (POST) ; /sortie/<application>?vers=<adresse> (connexion unifiée)
//
// Identité : le Worker « auth » (liaison de service AUTH, auth.fsggb.workers.dev), même base D1 que tout le reste.
// La session est un cookie HttpOnly/Secure/SameSite=Lax qui contient le jeton de session ; il est revérifié auprès
// d'auth (mémorisé 20 s) à chaque requête : une déconnexion ou une suppression de compte coupe l'accès aussitôt.
import FICHIERS from "./files.json";
import { jetonGoogle } from "../../src/auth.js";

// Outils servis par un Worker dédié : préfixe d'adresse → nom de la liaison de service (wrangler.jsonc).
// Outils servis par leur propre Worker (liaison de service). Tant que la liaison n'existe pas (Worker pas encore créé), l'ancien chemin (relais) reste utilisé.
const PAGES = { CathIA: "https://soleadworks.pages.dev", ScoutMap: "https://scoutmaps.pages.dev" };   // outils = simples sites statiques déployés par Cloudflare Pages depuis leur dépôt (aucun Worker)
const OUTILS = { ChatGDB: "CHATGDB", ScoutDraft: "SCOUTDRAFT", ScoutCAD: "SCOUTCAD" };
const SANS_VIGNETTE = new Set(["ChatGDB", "ScoutMap"]);
const VERSION = "1.0.0", COOKIE = "sh_session", PROD = "https://fsggb.github.io/intranet/";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const SECURITE = { "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "x-frame-options": "SAMEORIGIN", "strict-transport-security": "max-age=31536000", "permissions-policy": "camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), browsing-topics=()", "cross-origin-opener-policy": "same-origin-allow-popups", "content-security-policy": "object-src 'none'; base-uri 'self'; frame-ancestors 'self'" };
// Images venues du Drive (un SVG peut contenir un script) : affichables, jamais exécutables, même ouvertes seules dans un onglet.
const INERTE = "default-src 'none'; style-src 'unsafe-inline'; sandbox; frame-ancestors 'self'";
// Applications de bureautique, faites ailleurs (apps.txt) : elles travaillent sur l'appareil et n'ont aucune raison de joindre un serveur.
// Une version piégée ne peut donc ni appeler les serveurs de la fédération, ni envoyer un fichier dehors. Même règle sur GitHub Pages (scripts/isoler-applications.mjs).
const ISOLEES = "connect-src 'self' blob: data:; frame-src 'self' blob: data:; form-action 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'";
// Fichiers servis sans session : la page de connexion du portail et la page Outils en mode invité (aucune adresse d'application dans les fichiers : la liste vient du serveur, filtrée selon les droits).
const PUBLICS = new Set(["index.html", "styles.css", "hub.css", "common.js", "app.js", "scouthub-client.js", "sso.js", "exemple-sso.html", "assets/fsggb.png",
  // mode invité : la page Outils est la même pour tous ; le serveur n'envoie que les outils « Public » à qui n'a pas de session
  "outils.html", "outils.js", "outils-edition.js", "portail.js", "entrees.js",
  // guide et questions fréquentes : aide aussi la personne qui n'arrive pas à se connecter (aucune donnée, aucune adresse interne)
  "guide.html", "guide.js",
  // application installable et mode hors ligne : code seul, aucune donnée
  "sw.js", "hors-ligne.js", "manifest.webmanifest", "assets/icons-app/192.png", "assets/icons-app/512.png", "assets/icons-app/masque-512.png"]);
const CONFIG_PUBLIQUE = /^window\.SCOUTHUB_(LEGACY|GOOGLE_CLIENT_ID|API|AUTH_API|INTRANET|TURNSTILE)\s*=/;
const enc = new TextEncoder();
const b64ToBytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const extOf = p => { const i = p.lastIndexOf("."); return i < 0 ? "" : p.slice(i); };
const lireCookie = (req, nom) => { const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + nom + "=([0-9a-f]{20,200})")); return m ? m[1] : ""; };
const cookie = (env, valeur, duree) => `${COOKIE}=${valeur}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${duree}`;
// Cookie « reconnaissance silencieuse » : envoyé aussi quand une page d'un AUTRE site interroge l'intranet (SameSite=None), mais il ne sert qu'à
// /_app/silencieux, qui ne rend un code qu'à un site que la personne a déjà autorisé. Le cookie de session du portail reste SameSite=Lax.
const COOKIE_SSO = "sh_sso", cookieSso = (valeur, duree) => `${COOKIE_SSO}=${valeur}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=${duree}`;
const reponseJson = (status, o, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...SECURITE, ...extra } });
const erreur = (status, message) => reponseJson(status, { type: "error", error: { message } });

// Appel au Worker d'identité. L'en-tête Origin est celui de l'intranet, déjà autorisé côté auth.
async function auth(env, chemin, corps) {
  const r = await env.AUTH.fetch("https://auth.interne" + chemin, { method: "POST", headers: { "content-type": "application/json", Origin: env.SELF_ORIGIN }, body: JSON.stringify(corps) });
  let o; try { o = await r.json(); } catch { o = { type: "error", error: { message: "Réponse invalide du serveur d'identité." } }; }
  return { status: r.status, o };
}

// Applications « Public » de la feuille Outils (dossiers relatifs, ex. Word/) : ouvertes aux visiteurs sans compte. Liste demandée au service d'identité
// SANS session (il ne renvoie alors que les outils publics), mémorisée 60 s.
let publiques = { t: 0, dossiers: new Set(), images: new Set() };
async function outilsPublics(env) {
  if (Date.now() - publiques.t < 60000) return publiques;
  try {
    const { o } = await auth(env, "/auth/outils", {});
    const d = new Set(), im = new Set(); for (const t of (o && o.outils) || []) { const m = /^\/?([A-Za-z0-9_-]+)\//.exec(String(t.lien || "")); if (m) d.add(m[1]); const i = String(t.image || "").split("/").filter(Boolean).join("/"); if (/^images\//i.test(i)) im.add("/img/" + i.toLowerCase()); }
    publiques = { t: Date.now(), dossiers: d, images: im };
  } catch { publiques.t = Date.now() - 50000; }
  return publiques;
}

const ouvertAuxVisiteurs = async (env, p) => { const o = await outilsPublics(env); return o.dossiers.has(p.split("/")[1]) || o.images.has(p.toLowerCase()); };

// Session : jeton du cookie → utilisateur, mémorisé 20 s dans l'isolat pour ne pas interroger la base à chaque fichier.
const memo = new Map();
async function session(req, env) {
  const jeton = lireCookie(req, COOKIE);
  if (!jeton) return null;
  const m = memo.get(jeton);
  if (m && m.exp > Date.now()) return m.s;
  const { o } = await auth(env, "/auth/me", { token: jeton });
  const s = o && o.ok ? { jeton, user: o.user } : null;
  if (memo.size > 500) memo.clear();
  memo.set(jeton, { s, exp: Date.now() + 20000 });
  return s;
}

// ---------- images du Drive (lecture seule) ----------
// Le dossier Drive (DRIVE_IMAGES_ID) contient aussi la base de données de l'ancienne application AppSheet : on n'y touche JAMAIS.
// Portée « drive.readonly » (aucune écriture possible), uniquement le sous-dossier « Images/ », uniquement des fichiers image,
// uniquement en lecture. Résultat gardé en base : le Drive n'est pas interrogé à chaque affichage.
const echap = t => String(t).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const memoDossiers = new Map();
async function driveListe(jeton, q) {
  const r = await fetch("https://www.googleapis.com/drive/v3/files?pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,mimeType,size,thumbnailLink)&q=" + encodeURIComponent(q), { headers: { authorization: "Bearer " + jeton } });
  if (!r.ok) throw new Error("Drive " + r.status);
  return (await r.json()).files || [];
}
// Trois niveaux, du plus rapide au plus lent : mémoire de l'instance, base (table « vignettes »), Drive (3 ou 4 appels). Le cache Cloudflare n'est garanti
// que sur un domaine propre, pas sur workers.dev : sans la base, chaque photo repassait par le Drive. Une vignette de plus d'un jour est servie telle
// quelle et refaite derrière. Largeurs servies : 400 ou 800 px (« ?l= »), en WebP si le Drive le propose ; sans « l » : l'image d'origine (700 px au plus si elle est lourde).
const LARGEURS = [400, 800], memoVignettes = new Map(), JOUR = 86400e3;
const reponseImage = v => new Response(v.octets, { headers: { "content-type": v.type, "cache-control": "private, max-age=86400, stale-while-revalidate=2592000", ...SECURITE, "content-security-policy": INERTE } });
const enB64 = o => { let t = ""; for (let i = 0; i < o.length; i += 32768) t += String.fromCharCode(...o.subarray(i, i + 32768)); return btoa(t); };
function retenir(cle, v) { if (memoVignettes.size > 80) memoVignettes.delete(memoVignettes.keys().next().value); memoVignettes.set(cle, v); }
async function imageDrive(env, chemin, ctx, demandee) {
  const segs = chemin.split("/").filter(Boolean);
  if (!env.DRIVE_IMAGES_ID || segs.length < 2 || segs.length > 5 || !(segs[0].toLowerCase() === "images" || (segs.length === 4 && segs.slice(0, 3).map(x => x.toLowerCase()).join("/") === "appsheet/acces_chef/tutos")) || segs.some(x => x === "." || x === ".." || !/^[^\\<>:"|?*\u0000-\u001f]{1,120}$/.test(x))) return erreur(404, "Image inconnue.");
  const l = LARGEURS.includes(demandee) ? demandee : 0, cle = segs.join("/").toLowerCase() + "|" + l;
  const refaire = async () => { const v = await lireDrive(env, segs, l); if (v) { retenir(cle, v); await ranger(env, cle, v); } else { memoVignettes.delete(cle); await oublier(env, cle); } return v; };
  let v = memoVignettes.get(cle);
  if (!v && env.DB) {
    try { const x = await env.DB.prepare("SELECT type, donnees, maj FROM vignettes WHERE cle = ?1").bind(cle).first(); if (x) retenir(cle, v = { type: x.type, octets: b64ToBytes(x.donnees), t: x.maj }); } catch { /* table pas encore créée : elle l'est au premier rangement */ }
  }
  if (v) { if (Date.now() - v.t > JOUR) { v.t = Date.now() - JOUR + 600e3; ctx.waitUntil(refaire().catch(() => {})); } return reponseImage(v); }   // une seule relecture à la fois ; en cas d'échec, nouvel essai dans 10 minutes
  try { v = await refaire(); } catch { return erreur(502, "Image momentanément indisponible."); }
  return v ? reponseImage(v) : erreur(404, "Image inconnue.");
}
async function ranger(env, cle, v) {
  if (!env.DB || v.octets.length > 700000) return;
  const ecrire = () => env.DB.prepare("INSERT INTO vignettes (cle, type, donnees, maj) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(cle) DO UPDATE SET type = excluded.type, donnees = excluded.donnees, maj = excluded.maj").bind(cle, v.type, enB64(v.octets), v.t).run();
  try { await ecrire(); } catch { try { await env.DB.prepare("CREATE TABLE IF NOT EXISTS vignettes (cle TEXT PRIMARY KEY, type TEXT NOT NULL, donnees TEXT NOT NULL, maj INTEGER NOT NULL)").run(); await ecrire(); } catch (e) { console.log("vignettes : " + (e && e.message)); } }
}
async function oublier(env, cle) { try { await env.DB.prepare("DELETE FROM vignettes WHERE cle = ?1").bind(cle).run(); } catch {} }
// Lit l'image dans le Drive : { type, octets, t }, null si elle n'existe pas ; lève une erreur si le Drive ne répond pas (rien n'est alors oublié).
async function lireDrive(env, segs, l) {
  const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/drive.readonly", ""), auto = { headers: { authorization: "Bearer " + jeton } };
  let parent = env.DRIVE_IMAGES_ID, chemin2 = "";
  for (const seg of segs.slice(0, -1)) {
    chemin2 += "/" + seg.toLowerCase();
    const memo = memoDossiers.get(chemin2);   // identifiant du dossier déjà trouvé (valable 1 h dans cette instance) : évite 2 à 4 appels Drive à la file
    if (memo && memo.t > Date.now()) { parent = memo.id; continue; }
    const d = (await driveListe(jeton, `'${echap(parent)}' in parents and name = '${echap(seg)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`))[0];
    if (!d) return null;
    parent = d.id; memoDossiers.set(chemin2, { id: d.id, t: Date.now() + 3600e3 });
  }
  const feuille = segs[segs.length - 1].replace(/\.(png|jpe?g|webp|svg|gif)$/i, "");
  const trouves = (await driveListe(jeton, `'${echap(parent)}' in parents and name contains '${echap(feuille)}' and mimeType contains 'image/' and trashed = false`)).filter(f => /^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(f.mimeType));
  const f = trouves.find(x => x.name.toLowerCase() === segs[segs.length - 1].toLowerCase()) || trouves.find(x => x.name.toLowerCase().startsWith(feuille.toLowerCase() + ".")) || trouves[0];
  if (!f) return null;
  const taille = +f.size || 0, base = String(f.thumbnailLink || "").replace(/=[swh]\d+[\w-]*$/, "");
  const essais = !base || /svg|gif/.test(f.mimeType) ? [] : l ? [base + "=w" + l + "-rw", base + "=w" + l] : taille > 150000 ? [base + "=s700"] : [];
  for (const u of essais) {
    const r = await fetch(u, auto).catch(() => null), type = r && r.ok ? (r.headers.get("content-type") || "").split(";")[0] : "";
    if (/^image\/(png|jpeg|webp)$/.test(type)) return { type, octets: new Uint8Array(await r.arrayBuffer()), t: Date.now() };
  }
  if (taille > 4e6) return null;
  const r = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(f.id) + "?alt=media&supportsAllDrives=true", auto);
  if (!r.ok) throw new Error("Drive " + r.status);
  return { type: f.mimeType, octets: new Uint8Array(await r.arrayBuffer()), t: Date.now() };
}

// Fichiers PDF (revues) : dossier « Revues_Files_ » uniquement, type PDF uniquement, 30 Mo au plus, lecture seule. Réservé aux chefs
// (le contrôle de rôle est fait par l'appelant) ; jamais mémorisé dans le cache partagé.
async function pdfDrive(env, chemin) {
  const segs = chemin.split("/").filter(Boolean);
  if (!env.DRIVE_IMAGES_ID || segs.length !== 2 || segs[0].toLowerCase() !== "revues_files_" || segs.some(x => x === "." || x === ".." || !/^[^\\<>:"|?*\u0000-\u001f]{1,160}$/.test(x))) return erreur(404, "Document inconnu.");
  try {
    const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/drive.readonly", "");
    const d = (await driveListe(jeton, `'${echap(env.DRIVE_IMAGES_ID)}' in parents and name = '${echap(segs[0])}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`))[0];
    if (!d) return erreur(404, "Document inconnu.");
    const f = (await driveListe(jeton, `'${echap(d.id)}' in parents and name = '${echap(segs[1])}' and mimeType = 'application/pdf' and trashed = false`))[0];
    if (!f || (+f.size || 0) > 3e7) return erreur(404, "Document inconnu.");
    const r = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(f.id) + "?alt=media&supportsAllDrives=true", { headers: { authorization: "Bearer " + jeton } });
    if (!r.ok) return erreur(404, "Document inconnu.");
    return new Response(r.body, { headers: { "content-type": "application/pdf", "content-disposition": "inline", "cache-control": "private, max-age=600", ...SECURITE } });
  } catch { return erreur(502, "Document momentanément indisponible."); }
}

// Miniature de la 1re page d'un document (revue PDF, document Google) : SEULEMENT avec un jeton signé par le serveur d'identité,
// délivré avec les lignes que la personne a le droit de voir. Aucun identifiant de fichier n'est accepté sans signature valide.
const deb64u = t => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
async function miniature(env, jetonMini, ctx, taille) {
  const [pl, sig] = String(jetonMini).split(".");
  if (!env.MINIATURE_CLE || !pl || !sig || sig.length < 20 || pl.length > 300) return erreur(404, "Miniature inconnue.");
  let payload; try { payload = new TextDecoder().decode(deb64u(pl)); } catch { return erreur(404, "Miniature inconnue."); }
  const k = await crypto.subtle.importKey("raw", enc.encode(env.MINIATURE_CLE), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const attendu = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(payload))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 27);
  if (attendu.length !== sig.length || [...attendu].reduce((d, c, i) => d | (c.charCodeAt(0) ^ sig.charCodeAt(i)), 0) !== 0) return erreur(404, "Miniature inconnue.");
  if (taille) {   // poids et type du fichier (vue liste) : même signature que la miniature, résultat mémorisé 1 jour
    const cleT = new Request("https://taille.interne/" + encodeURIComponent(payload)), c = caches.default, vu = await c.match(cleT); if (vu) return vu;
    if (!payload.startsWith("i:")) return erreur(404, "Taille inconnue.");
    try {
      const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/drive.readonly", "");
      const r = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(payload.slice(2)) + "?supportsAllDrives=true&fields=size,mimeType", { headers: { authorization: "Bearer " + jeton } });
      if (!r.ok) return erreur(404, "Taille inconnue."); const f = await r.json();
      const rep = new Response(JSON.stringify({ size: f.size ? +f.size : null, type: f.mimeType || "" }), { headers: { "content-type": "application/json", "cache-control": "private, max-age=86400" } });
      ctx.waitUntil(c.put(cleT, rep.clone())); return rep;
    } catch { return erreur(404, "Taille inconnue."); }
  }
  const cle = new Request("https://mini.interne/" + encodeURIComponent(payload)), cache = caches.default;
  const connue = await cache.match(cle); if (connue) return connue;
  try {
    const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/drive.readonly", "");
    let f = null;
    if (payload.startsWith("i:")) { const r = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(payload.slice(2)) + "?supportsAllDrives=true&fields=id,thumbnailLink", { headers: { authorization: "Bearer " + jeton } }); if (r.ok) f = await r.json(); }
    else if (payload.startsWith("p:")) {
      const segs = payload.slice(2).split("/"); if (segs.length !== 2 || segs[0].toLowerCase() !== "revues_files_") return erreur(404, "Miniature inconnue.");
      const d = (await driveListe(jeton, `'${echap(env.DRIVE_IMAGES_ID)}' in parents and name = '${echap(segs[0])}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`))[0];
      if (d) f = (await driveListe(jeton, `'${echap(d.id)}' in parents and name = '${echap(segs[1])}' and mimeType = 'application/pdf' and trashed = false`))[0];
    }
    if (!f || !f.thumbnailLink) return erreur(404, "Miniature indisponible.");
    const t = await fetch(f.thumbnailLink.replace(/=s\d+$/, "=s480"), { headers: { authorization: "Bearer " + jeton } });
    if (!t.ok) return erreur(404, "Miniature indisponible.");
    const rep = new Response(t.body, { headers: { "content-type": t.headers.get("content-type") || "image/jpeg", "cache-control": "private, max-age=604800", ...SECURITE, "content-security-policy": INERTE } });
    ctx.waitUntil(cache.put(cle, rep.clone()));
    return rep;
  } catch { return erreur(502, "Miniature momentanément indisponible."); }
}

// Petite vignette du logo de la fédération dans un coin de chaque application servie par l'intranet (clic = retour au portail).
const VIGNETTE = '<a id="fsggb-vignette" href="/index.html" title="Retour à l’intranet" aria-label="Retour à l’intranet" style="all:initial;position:fixed;left:10px;bottom:10px;z-index:2147483000;width:30px;height:30px;border-radius:50%;background:#fff;box-shadow:0 1px 6px rgba(0,7,97,.35);display:grid;place-items:center;cursor:pointer;opacity:.88"><img src="/assets/fsggb.png" alt="" style="width:22px;height:22px;object-fit:contain;display:block"></a><script>if(top!==self){var v=document.getElementById("fsggb-vignette");if(v)v.remove()}</script>';
function avecVignette(rep) {
  return rep;   // plus de pastille : les outils s'affichent exactement comme dans leur dépôt
}
function avecVignetteAncienne(rep) {
  if (!/text\/html/i.test(rep.headers.get("content-type") || "")) return rep;
  return new HTMLRewriter().on("body", { element(e) { e.append(VIGNETTE, { html: true }); } }).transform(rep);
}

// Version GitHub du portail (https://fsggb.github.io/intranet/) : elle demande ici les photos et documents du Drive. Le cookie de session n'accompagne pas une
// demande venue d'un autre site : la page joint le jeton de la personne, et les MÊMES contrôles s'appliquent. Lecture seule, ces quatre dossiers seulement.
const ORIGINE_GITHUB = new URL(PROD).origin, PARTAGES = /^\/(img|miniature|taille|fichier)\//;
export default {
  async fetch(req, env, ctx) {
    if (req.headers.get("Origin") !== ORIGINE_GITHUB || !PARTAGES.test(new URL(req.url).pathname)) return servir(req, env, ctx);
    const cors = { "access-control-allow-origin": ORIGINE_GITHUB, vary: "Origin" };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "GET", "access-control-allow-headers": "authorization", "access-control-max-age": "86400" } });
    if (req.method !== "GET") return reponseJson(405, { ok: false }, cors);
    const jeton = (/^Bearer ([0-9a-f]{20,200})$/.exec(req.headers.get("authorization") || "") || [])[1];
    const r = await servir(new Request(req.url, { headers: { accept: "image/*", ...(jeton ? { cookie: COOKIE + "=" + jeton } : {}) } }), env, ctx);
    const h = new Headers(r.headers); for (const [k, v] of Object.entries(cors)) h.set(k, v); h.delete("set-cookie");
    return new Response(r.body, { status: r.status, headers: h });
  }
};

async function servir(req, env, ctx) {
    const url = new URL(req.url);
    let p = decodeURIComponent(url.pathname);
    const lecture = req.method === "GET" || req.method === "HEAD";

    // ----- sans session -----
    if (p === "/_etat") return reponseJson(200, { ok: true, service: "intranet", version: VERSION });
    if (p === "/connexion" && lecture) return new Response(null, { status: 302, headers: { location: "/index.html?connexion=1", "cache-control": "no-store" } });   // ancien lien
    if (p === "/_session" && req.method === "POST") {   // le portail confie le jeton de la personne qui vient de se connecter
      if (req.headers.get("Origin") !== env.SELF_ORIGIN) return erreur(403, "Origine refusée.");
      const corps = await req.json().catch(() => ({}));
      const jeton = typeof corps.token === "string" && /^[0-9a-f]{20,200}$/.test(corps.token) ? corps.token : "";
      const { o } = jeton ? await auth(env, "/auth/me", { token: jeton }) : { o: null };
      if (!o || !o.ok) return erreur(401, "Session invalide.");
      const duree = (+env.SESSION_JOURS || 14) * 86400, rep = reponseJson(200, { ok: true }, { "set-cookie": cookie(env, jeton, duree) });
      rep.headers.append("set-cookie", cookieSso(jeton, duree)); return rep;
    }
    // Reconnaissance silencieuse depuis un autre site (aucun clic) : la page demande un code avec sa preuve (PKCE) ; il n'est rendu que si
    // la personne est connectée ET a déjà autorisé l'origine (en-tête Origin, non falsifiable par une page). Sinon la page passe par l'écran d'autorisation.
    if (p === "/_app/silencieux") {
      const origine = req.headers.get("Origin") || "";
      const cors = origine ? { "access-control-allow-origin": origine, "access-control-allow-credentials": "true", vary: "Origin" } : {};
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "600" } });
      if (req.method !== "POST" || !origine) return reponseJson(405, { ok: false }, cors);
      const jeton = lireCookie(req, COOKIE_SSO); if (!jeton) return reponseJson(200, { ok: false, raison: "non_connecte" }, cors);
      const corps = await req.json().catch(() => ({}));
      const { o } = await auth(env, "/auth/app/code", { origine, challenge: corps.challenge, scopes: corps.scopes, nom: "", consentir: false, token: jeton });
      return reponseJson(200, o && o.code ? { ok: true, code: o.code } : { ok: false, raison: o && o.consentement ? "autorisation" : "non_connecte" }, cors);
    }
    const cle0 = (p === "/" ? "index.html" : p.replace(/^\/((ScoutHub|intranet)\/)?/, ""));   // « /ScoutHub/common.js » (appelé par les applications) = « common.js »
    if (lecture && (PUBLICS.has(cle0) || /^assets\/(icons|images|badges)\//.test(cle0))) return fichier(cle0, false, req);
    if (lecture && cle0 === "config.js" && !(await session(req, env))) {   // sans session : seulement l'identité (pas la liste des applications)
      const reduit = String(FICHIERS["config.js"].data).split("\n").filter(l => CONFIG_PUBLIQUE.test(l)).join("\n");
      return new Response(req.method === "HEAD" ? null : reduit, { headers: { "content-type": MIME[".js"], "cache-control": "private, no-store", ...SECURITE } });
    }

    // ----- contrôle de session : rien d'autre ne part sans elle -----
    const s = await session(req, env);
    // ScoutMap est ouvert à tous, visiteurs sans compte compris (temporaire, à la demande de l'administrateur) : l'application est publique sur GitHub Pages, aucun en-tête de session ne lui est transmis.
    const ouvertATous = lecture && /^\/ScoutMap(\/|$)/.test(p) || (lecture && !s && await ouvertAuxVisiteurs(env, p));   // + outils « Public » de la feuille, et leur image
    if (!s && !ouvertATous) {
      if (lecture && /text\/html|\*\/\*/.test(req.headers.get("accept") || "*/*") && !/\.(js|css|png|jpe?g|svg|json|webmanifest)$/.test(p))
        return new Response(null, { status: 302, headers: { location: "/index.html?next=" + encodeURIComponent((p + url.search).replace(/^\//, "")), "cache-control": "no-store", "set-cookie": cookie(env, "", 0) } });
      return erreur(401, "Connexion requise.");
    }

    // Page d'autorisation de la connexion unifiée : la personne est reconnue par le COOKIE de session de l'intranet (le gestionnaire de connexion),
    // sans dépendre du stockage local du navigateur ; le Worker transmet la demande au service d'identité avec sa session.
    if (p === "/_app/code" && req.method === "POST") {
      if (req.headers.get("Origin") !== env.SELF_ORIGIN) return erreur(403, "Origine refusée.");
      const corps = await req.json().catch(() => ({}));
      const { status, o } = await auth(env, "/auth/app/code", { origine: corps.origine, challenge: corps.challenge, scopes: corps.scopes, nom: corps.nom, consentir: !!corps.consentir, token: s.jeton });
      const rep = reponseJson(status, o && o.ok ? { ...o, email: s.user.email } : o);
      if (o && o.ok) rep.headers.append("set-cookie", cookieSso(s.jeton, (+env.SESSION_JOURS || 14) * 86400));   // les personnes déjà connectées l'obtiennent à leur première autorisation
      return rep;
    }
    if (p === "/_deconnexion" && req.method === "POST") {
      if (req.headers.get("Origin") !== env.SELF_ORIGIN) return erreur(403, "Origine refusée.");
      await auth(env, "/auth/logout", { token: s.jeton }); memo.delete(s.jeton);
      { const r = new Response(null, { status: 303, headers: { location: "/index.html", "set-cookie": cookie(env, "", 0), "cache-control": "no-store" } }); r.headers.append("set-cookie", cookieSso("", 0)); return r; }
    }

    // Connexion unifiée : /sortie/<application>?vers=<adresse> → code à usage unique, puis redirection vers l'application.
    if (p.startsWith("/sortie/") && lecture) {
      let apps = {}; try { apps = JSON.parse(env.APPS_EXTERNES || "{}"); } catch {}
      const aud = p.slice("/sortie/".length), base = apps[aud], vers = url.searchParams.get("vers") || base;
      if (!base || !vers || !vers.startsWith(base)) return erreur(404, "Application inconnue.");
      const { o } = await auth(env, "/auth/echange/emettre", { token: s.jeton, aud });
      if (!o || !o.ok) return erreur(502, "Connexion à l'application impossible pour le moment.");
      const cible = new URL(vers); cible.searchParams.set("code", o.code); cible.searchParams.set("aud", aud);
      return new Response(null, { status: 302, headers: { location: cible.href, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
    }

    if (p.startsWith("/img/") && lecture) return imageDrive(env, p.slice(5), ctx, +url.searchParams.get("l"));
    if (p.startsWith("/miniature/") && lecture) { if (s.user.fsggb === false) return erreur(403, "Réservé aux membres."); return miniature(env, p.slice(11), ctx); }
    if (p.startsWith("/taille/") && lecture) { if (s.user.fsggb === false) return erreur(403, "Réservé aux membres."); return miniature(env, p.slice(8), ctx, true); }
    if (p.startsWith("/fichier/") && lecture) {
      const ROLES = ["adherent", "parent", "chef_unite", "chef_groupe", "equipe_nationale", "admin"];
      if (s.user.fsggb === false || ROLES.indexOf(s.user.role) < ROLES.indexOf("chef_unite")) return erreur(403, "Document réservé aux chefs.");
      return pdfDrive(env, p.slice(9));
    }

    // ----- outils servis par leur propre Worker (un par outil) : /ChatGDB/… → Worker « chatgdb » -----
    // Réservé aux membres de la fédération. Le Worker de l'outil ne reçoit ni cookie ni en-tête de session.
    const outil = (p.match(/^\/([^\/]+)(\/.*)?$/) || [])[1];
    if (outil && (PAGES[outil] || (OUTILS[outil] && env[OUTILS[outil]]))) {
      if (s && s.user.fsggb === false) return erreur(403, "Réservé aux membres de la fédération.");   // (sans session : seulement les outils ouverts à tous, voir plus haut)
      if (!lecture) return erreur(405, "Méthode refusée.");
      if (p === "/" + outil) return new Response(null, { status: 301, headers: { location: "/" + outil + "/" + url.search } });
      const reste = p.slice(outil.length + 1) || "/";
      const propre = new Headers(); for (const h of ["accept", "accept-language", "user-agent", "range", "if-none-match"]) { const v = req.headers.get(h); if (v) propre.set(h, v); }
      const r = PAGES[outil] ? await fetch(PAGES[outil] + reste + url.search, { method: req.method, headers: propre, redirect: "follow" }) : await env[OUTILS[outil]].fetch(new Request(new URL(reste + url.search, "https://outil.interne"), { method: req.method, headers: propre }));
      const h = new Headers(r.headers); h.delete("set-cookie"); h.set("cache-control", "private, no-cache"); for (const [k, v] of Object.entries(SECURITE)) h.set(k, v);
      const rep = new Response(r.body, { status: r.status, headers: h });
      return SANS_VIGNETTE.has(outil) ? rep : avecVignette(rep);   // ChatGDB porte déjà l'en-tête du portail ; ScoutMap : la pastille gênait l'impression
    }

    // ----- pages et fichiers -----
    if (!lecture) return erreur(405, "Méthode refusée.");
    if (p === "/" || p.endsWith("/")) p += "index.html";
    p = p.replace(/^\/(ScoutHub|intranet)\//, "/");   // les outils publiés sur GitHub Pages appellent /ScoutHub/config.js, /ScoutHub/common.js…
    const cle = p.replace(/^\//, "");
    if (FICHIERS[cle]) return fichier(cle, true, req);
    // Pas une page de ScoutHub (Word/, Excel/, …) : relayé depuis la production, SANS le cookie ni aucun en-tête de session.
    const propre = new Headers(); for (const h of ["accept", "accept-language", "user-agent", "range"]) { const v = req.headers.get(h); if (v) propre.set(h, v); }
    const appExt = /^(ScoutMap|CathIA|ScoutDraft|ScoutCAD)\//.test(cle);   // applications publiées seules sur GitHub Pages : servies sous le même site
    // Suite d'applications (Word, Excel, …) : Worker « applications » (liaison APPLICATIONS) ; sinon, en attendant, relais depuis GitHub Pages.
    const r = env.APPLICATIONS && !appExt
      ? await env.APPLICATIONS.fetch(new Request(new URL("/" + cle + url.search, "https://outil.interne"), { method: req.method, headers: propre }))
      : await fetch((appExt ? "https://fsggb.github.io/" : PROD) + cle + url.search, { method: req.method, headers: propre, redirect: "follow" });
    const h = new Headers(r.headers); h.delete("set-cookie"); h.set("cache-control", "private, no-store"); for (const [k, v] of Object.entries(SECURITE)) h.set(k, v);
    if (env.APPLICATIONS && !appExt) h.set("content-security-policy", ISOLEES);
    const rep = new Response(r.body, { status: r.status, headers: h });
    return /^ScoutMap\//.test(cle) ? rep : avecVignette(rep);   // ScoutMap : pas de pastille de retour (elle gênait l'interface et s'imprimait avec les cartes)
}

// Empreinte du contenu (ETag), calculée une fois par isolat : le navigateur revalide à chaque ouverture et ne retélécharge
// que si le fichier a changé (réponse 304). Plus jamais une ancienne version restée en mémoire après un déploiement.
const etags = new Map();
async function etag(cle, f) {
  if (!etags.has(cle)) etags.set(cle, '"' + [...new Uint8Array(await crypto.subtle.digest("SHA-1", enc.encode(f.data)))].slice(0, 10).map(b => b.toString(16).padStart(2, "0")).join("") + '"');
  return etags.get(cle);
}
async function fichier(cle, prive, req) {
  const f = FICHIERS[cle];
  if (!f) return erreur(404, "Introuvable.");
  const entetes = { "content-type": MIME[extOf(cle)] || "application/octet-stream", ...SECURITE };
  if (prive) entetes["cache-control"] = "private, no-store";
  else if (f.type === "b64") entetes["cache-control"] = "public, max-age=604800, stale-while-revalidate=2592000";   // images : changent rarement
  else if (req && new URL(req.url).searchParams.has("v")) { entetes["cache-control"] = "public, max-age=31536000, immutable"; }   // adresse versionnée : le contenu ne change jamais
  else { entetes["cache-control"] = "no-cache"; entetes["etag"] = await etag(cle, f); if (req && req.headers.get("if-none-match") === entetes["etag"]) return new Response(null, { status: 304, headers: entetes }); }
  return new Response(req && req.method === "HEAD" ? null : (f.type === "b64" ? b64ToBytes(f.data) : f.data), { headers: entetes });
}
