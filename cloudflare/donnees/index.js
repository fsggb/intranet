// Miroir sécurisé des feuilles Google (Worker « donnees »). La feuille reste la source de vérité (les applications
// Apps Script y écrivent) : ce Worker la LIT seulement, jamais d'écriture.
//  - Base D1 « scouthub-donnees » (juridiction UE), séparée de celle des comptes.
//  - Colonnes sensibles chiffrées AES-256-GCM, clé dans un secret du Worker (jamais dans la base ni dans le dépôt).
//  - Lecture : chaque personne ne reçoit QUE les lignes de sa portée (administrateur : tout ; chef de groupe : son groupe ;
//    chef d'unité : son unité ; autres : rien). La portée vient du Worker « auth » (/auth/portee, d'après l'adresse de
//    connexion) et filtre la requête SQL AVANT tout déchiffrement. Plafond horaire, journal de chaque lecture.
//  - Un administrateur peut simuler une autre adresse (« comme ») : portée calculée comme pour la vraie personne, journalisée.
import { envoyerMail, jetonGoogle } from "../src/auth.js";
import { refusPreuve, separerPreuve } from "../src/protection.js";
import { cors } from "../src/commun.js";
import { FEUILLES } from "./feuilles.js";

const enc = new TextEncoder(), dec = new TextDecoder();
const VERS_B64 = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const DE_B64 = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
// PLAFOND_HEURE : lignes SERVIES (envoyées au navigateur) par personne et par heure : c'est la limite contre l'aspiration des données.
// Une recherche déchiffre jusqu'à SCAN_MAX lignes sur le serveur mais n'en renvoie que les correspondances : seules celles-ci comptent.
// Un chef lit son groupe ou son unité (quelques centaines de lignes) : son plafond est bien plus bas que celui d'un administrateur.
const PAGE = 100, PLAFOND_HEURE = 20000, PLAFOND_CHEF = 6000, ALERTE_LIGNES = 3000, ALERTE_REFUS = 10, SCAN_MAX = 1500, CACHE_REPLI_S = 300;

// ---------- chiffrement ----------
const clesMemo = new Map();
async function cleAes(env, kid) {
  kid = String(kid).split(":")[0];
  if (clesMemo.has(kid)) return clesMemo.get(kid);
  const b64 = env["CLE_DONNEES_" + kid];
  if (!b64) throw new Error("Clé de chiffrement « " + kid + " » absente du serveur.");
  const cle = await crypto.subtle.importKey("raw", DE_B64(b64), "AES-GCM", false, ["encrypt", "decrypt"]);
  clesMemo.set(kid, cle); return cle;
}
async function chiffrer(env, texte, aad) {
  const kid = env.CLE_ACTIVE || "1", iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, await cleAes(env, kid), enc.encode(texte)));
  const tout = new Uint8Array(12 + ct.length); tout.set(iv); tout.set(ct, 12);
  return { secret: VERS_B64(tout), kid };
}
async function dechiffrer(env, secret, kid, aad) {
  const t = DE_B64(secret);
  return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: t.subarray(0, 12), additionalData: enc.encode(aad) }, await cleAes(env, kid), t.subarray(12)));
}
async function empreinte(env, texte) {   // HMAC (clé dérivée) : ne permet pas de deviner le contenu à partir de la base
  const brut = DE_B64(env["CLE_DONNEES_" + (env.CLE_ACTIVE || "1")]);
  const k = await crypto.subtle.digest("SHA-256", new Uint8Array([...brut, ...enc.encode("empreinte")]));
  const h = await crypto.subtle.importKey("raw", k, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return VERS_B64(new Uint8Array(await crypto.subtle.sign("HMAC", h, enc.encode(texte))));
}

// ---------- accès chef : feuille « Groupes et unités » → groupes, unités et habilitations de la base des comptes ----------
const slug = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
async function synchroniserHabilitations(env, entetes, lignes) {
  const col = n => entetes.indexOf(n), iG = col("Groupe"), iU = col("Unité"), iM = [col("Mail"), col("Mail perso")].filter(i => i >= 0);
  const iN = col("Nom"), iP = col("Prénom");
  if (iG < 0 || iU < 0 || !iM.length) throw new Error("Colonnes Groupe/Unité/Mail introuvables");
  const groupes = new Map(), unites = new Map(), habs = new Map(), ordre = ["chef_unite", "chef_groupe"];
  for (const { cellules: c } of lignes) {
    const g = String(c[iG] || "").trim(), u = String(c[iU] || "").trim(); if (!g || !u) continue;
    const gid = slug(g), uid = gid + "-" + slug(u); if (!gid || !slug(u)) continue;
    groupes.set(gid, g.slice(0, 100)); unites.set(uid, { gid, nom: u.slice(0, 100) });
    const chefGroupe = /:\s*groupe$/i.test(u), role = chefGroupe ? "chef_groupe" : "chef_unite";
    for (const i of iM) for (const m of String(c[i] || "").toLowerCase().split(/[;,\s]+/)) {
      // Adresse officielle OU personnelle : la connexion (Google ou code reçu par e-mail) prouve qu'elle appartient bien à la personne.
      if (!/^[^@\s+]+@[^@\s]+\.[^@\s]+$/.test(m) || m.length > 120) continue;
      const h = habs.get(m);
      const pers = gid + "|" + slug(u) + "|" + slug(((iP >= 0 ? c[iP] : "") + " " + (iN >= 0 ? c[iN] : "")).trim() || String(c[iM[0]] || ""));   // une même personne (ligne) peut avoir une adresse officielle ET une personnelle
      if (!h || ordre.indexOf(role) > ordre.indexOf(h.role)) habs.set(m, { role, gid, uid: chefGroupe ? null : uid, expire: null, source: "feuille", personne: pers });
    }
  }
  // Accès partagés (feuille « Partage aux assistants ») : même rôle et même portée que la personne qui partage, jusqu'à la date de fin éventuelle.
  try {
    const va = await lireValeurs(env, "Partage aux assistants"), jour = Date.now();
    for (const c of va.slice(1)) {
      const g = String(c[1] || "").trim(), u = String(c[2] || "").trim(), m = String(c[3] || "").trim().toLowerCase();
      // Le rôle se lit dans les colonnes B et C (qui partage) : vides = équipe nationale ; groupe seul ou unité « … : Groupe » = chef de groupe ; sinon chef d'unité.
      const role = !g && !u ? "equipe_nationale" : (g && (!u || /:\s*groupe$/i.test(u))) ? "chef_groupe" : "chef_unite";
      if (!/^[^@\s+]+@[^@\s]+\.[^@\s]+$/.test(m) || m.length > 120 || !["chef_unite", "chef_groupe", "equipe_nationale"].includes(role)) continue;
      let fin = null; const t = String(c[6] || "").trim(), mm = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t) || null;
      if (mm) fin = Date.UTC(+mm[3], +mm[2] - 1, +mm[1], 23, 59, 59); if (fin && fin < jour) continue;   // partage terminé
      const gid = g ? slug(g) : null, uid = gid && u ? gid + "-" + slug(u) : null;
      if (role !== "equipe_nationale" && (!gid || (role === "chef_unite" && (!uid || !unites.has(uid))))) continue;
      const h = habs.get(m), rang = ["chef_unite", "chef_groupe", "equipe_nationale"];
      if (!h || rang.indexOf(role) > rang.indexOf(h.role)) habs.set(m, { role, gid, uid: role === "chef_unite" ? uid : null, expire: fin, source: "partage" });
    }
  } catch { /* feuille absente ou illisible : seuls les chefs de « Groupes et unités » sont habilités */ }
  const maintenant = Date.now(), db = env.AUTH_DB, lot = [];
  for (const [id, nom] of groupes) lot.push(db.prepare("INSERT INTO groupes (id, nom) VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom").bind(id, nom));
  for (const [id, u] of unites) lot.push(db.prepare("INSERT INTO unites (id, groupe_id, nom) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET groupe_id = excluded.groupe_id, nom = excluded.nom").bind(id, u.gid, u.nom));
  lot.push(db.prepare("DELETE FROM habilitations"));
  for (const [email, h] of habs) lot.push(db.prepare("INSERT INTO habilitations (email, role, groupe_id, unite_id, maj, expire, source, personne) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)").bind(email, h.role, h.gid || null, h.uid || null, maintenant, h.expire || null, h.source || "feuille", h.personne || null));
  await db.batch(lot);   // tout ou rien
  return habs.size;
}

// ---------- synchronisation d'une feuille ----------
async function lireValeurs(env, nom) {
  const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/spreadsheets.readonly", "");   // identité du compte de service lui-même
  const res = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + env.CLASSEUR_ID + "/values/" + encodeURIComponent("'" + nom + "'") + "?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE", { headers: { authorization: "Bearer " + jeton } });
  if (!res.ok) { let m = res.status; try { m = (await res.json()).error?.message || m; } catch {} throw new Error("Lecture refusée (" + m + ")"); }
  return (await res.json()).values || [];
}
async function synchroniser(env, nom) {
  const conf = FEUILLES[nom], maintenant = Date.now();
  await env.DB.prepare("INSERT INTO feuilles (nom, tentative) VALUES (?1, ?2) ON CONFLICT(nom) DO UPDATE SET tentative = ?2").bind(nom, maintenant).run();
  try {
    const v = await lireValeurs(env, nom);
    if (v.length < 1) throw new Error("Feuille vide ou introuvable");
    const entetes = v[0].map((h, i) => String(h || "").trim() || "col_" + (i + 1));
    const lignes = [];
    for (let i = 1; i < v.length; i++) if ((v[i] || []).some(c => String(c || "").trim() !== "")) lignes.push({ rang: i + 1, cellules: v[i] });
    if (nom === "Groupes et unités") await synchroniserHabilitations(env, entetes, lignes);   // toujours : retirer une adresse de la feuille retire l'accès
    const emp = await empreinte(env, JSON.stringify(["v3", entetes, lignes.map(l => l.cellules)]));
    const ancienne = await env.DB.prepare("SELECT empreinte FROM feuilles WHERE nom = ?1").bind(nom).first();
    if (ancienne && ancienne.empreinte === emp) {
      await env.DB.prepare("UPDATE feuilles SET statut = 'inchangee', erreur = '' WHERE nom = ?1").bind(nom).run();
      return { statut: "inchangee", lignes: lignes.length };
    }
    // Différentiel : chaque ligne porte l'empreinte de son contenu (« kid » = « 1:empreinte ») ; on n'écrit que ce qui change.
    // Économise l'écriture en base (plan gratuit : 100 000 écritures par jour, index compris) : en régime normal, quelques lignes.
    const existantes = new Map((await env.DB.prepare("SELECT rang, kid FROM lignes WHERE feuille = ?1").bind(nom).all()).results.map(r => [r.rang, r.kid]));
    const lot = [], presentes = new Set(); let ecrites = 0;
    for (const l of lignes) {
      presentes.add(l.rang);
      const h = (await empreinte(env, JSON.stringify([entetes, l.cellules]))).replace(/[^A-Za-z0-9]/g, "").slice(0, 16), ancien = existantes.get(l.rang);
      if (ancien && ancien.endsWith(":" + h)) continue;
      const clair = {}, secret = {};
      entetes.forEach((hh, i) => { const c = l.cellules[i]; if (c === undefined || c === "") return; (conf.clair.includes(hh) ? clair : secret)[hh] = c; });
      const { secret: sc, kid } = await chiffrer(env, JSON.stringify(secret), nom + "|" + l.rang);
      const cel = n => { const i = entetes.indexOf(n); return i < 0 ? "" : String(l.cellules[i] === undefined ? "" : l.cellules[i]).trim(); };
      lot.push(env.DB.prepare("INSERT INTO lignes (feuille, rang, clair, secret, kid, an, gk, uk) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(feuille, rang) DO UPDATE SET clair = excluded.clair, secret = excluded.secret, kid = excluded.kid, an = excluded.an, gk = excluded.gk, uk = excluded.uk")
        .bind(nom, l.rang, JSON.stringify(clair), sc, kid + ":" + h, conf.annee ? cel(conf.annee).slice(0, 20) : "", slug(cel("Groupe")), slug(cel("Unité")))); ecrites++;
    }
    for (const rang of existantes.keys()) if (!presentes.has(rang)) { lot.push(env.DB.prepare("DELETE FROM lignes WHERE feuille = ?1 AND rang = ?2").bind(nom, rang)); ecrites++; }
    lot.push(env.DB.prepare("UPDATE feuilles SET lignes = ?2, maj = ?3, statut = 'ok', erreur = '', empreinte = ?4, entetes = ?5 WHERE nom = ?1").bind(nom, lignes.length, Date.now(), emp, JSON.stringify(entetes)));
    for (let i = 0; i < lot.length; i += 90) await env.DB.batch(lot.slice(i, i + 90));   // par lots (limite du nombre d'instructions)
    return { statut: "ok", lignes: lignes.length, ecrites };
  } catch (e) {
    const msg = String(e && e.message || e).slice(0, 200);   // message technique seulement, jamais de contenu de la feuille
    await env.DB.prepare("UPDATE feuilles SET statut = 'erreur', erreur = ?2 WHERE nom = ?1").bind(nom, msg).run();
    return { statut: "erreur", erreur: msg };
  }
}
async function toutSynchroniser(env) {   // une feuille qui échoue n'empêche pas les autres
  const out = {}; for (const nom of Object.keys(FEUILLES)) out[nom] = await synchroniser(env, nom); return out;
}

// ---------- portée de la personne (Worker auth) ----------
async function portee(env, token, comme, controle) {
  const r = await env.AUTH.fetch("https://auth.interne/auth/portee", { method: "POST", headers: { "content-type": "application/json", Origin: env.SELF_ORIGIN }, body: JSON.stringify({ token, comme: comme || undefined, controle }) });
  const o = await r.json().catch(() => null);
  return o && o.ok ? o : null;
}
const peut = (p, nom) => !!FEUILLES[nom] && (p.acces === "tout" || (FEUILLES[nom].chefs && (p.acces === "groupe" || p.acces === "unite")));
// Filtre de portée appliqué dans la requête SQL, AVANT tout déchiffrement.
function portee_sql(p) {
  if (p.acces === "groupe") return { sql: " AND gk = ?", binds: [p.gk] };
  if (p.acces === "unite") return { sql: " AND gk = ? AND uk = ?", binds: [p.gk, p.uk] };
  return { sql: "", binds: [] };
}
const cle = v => (typeof v === "string" && /^[a-z0-9-]{1,120}$/.test(v)) ? v : "";
// Journal d'accès. Si la base refuse l'écriture (quota, panne), la trace est écrite dans les journaux du Worker (observabilité) :
// la piste d'audit n'est jamais perdue, et une panne du journal n'empêche pas la lecture des personnes autorisées.
// Surveillance : prévient le service informatique par e-mail (une fois par jour et par personne) quand une lecture sort de l'ordinaire.
// Le message dit qui, quand et combien ; jamais le contenu des fiches.
async function surveiller(env, email, motif) {
  try {
    const depuis = Date.now() - 3600000;
    if (!motif) {
      const v = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN action IN ('lire','simule') THEN n END), 0) AS lignes, COALESCE(SUM(action = 'refus'), 0) AS refus FROM journal WHERE email = ?1 AND ts > ?2").bind(email, depuis).first();
      if (v.lignes >= ALERTE_LIGNES) motif = v.lignes + " fiches lues en une heure"; else if (v.refus >= ALERTE_REFUS) motif = v.refus + " demandes refusées en une heure"; else return;
    }
    const sorte = motif.replace(/^\d+ /, "").slice(0, 60);
    if (await env.DB.prepare("SELECT 1 AS x FROM journal WHERE email = ?1 AND action = 'alerte' AND feuille = ?2 AND ts > ?3").bind(email, sorte, Date.now() - 864e5).first()) return;
    await journaliser(env, email, "alerte", sorte, 0);
    if (env.GMAIL_SENDER) await envoyerMail(env, env.ALERTES || env.GMAIL_SENDER, "Intranet : lecture inhabituelle des inscriptions",
      "Compte : " + email + "\nConstat : " + motif + "\nHeure : " + new Date().toLocaleString("fr-FR", { timeZone: "Europe/Paris" }) +
      "\n\nSi ce n'est pas normal : Administration > Accès > la personne > « Fermer ses sessions », puis retirez son adresse de la feuille.\nLe détail des lectures est dans Administration > Données.");
  } catch (e) { console.warn("ALERTE " + String(e && e.message || e).slice(0, 120)); }
}
const journaliser = async (env, email, action, feuille, n, comme) => {
  try { await env.DB.prepare("INSERT INTO journal (ts, email, action, feuille, n, comme) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(Date.now(), email, action, feuille || "", n || 0, comme || "").run(); }
  catch (e) { console.warn("AUDIT " + JSON.stringify({ ts: Date.now(), email, action, feuille: feuille || "", n: n || 0, comme: comme || "", base: String(e && e.message || e).slice(0, 80) })); }
};


// ---------- repli : lecture directe de la feuille (si la base est indisponible) ----------
async function valeursEnCache(env, ctx, nom) {
  const cleCache = new Request("https://cache.interne/donnees/" + encodeURIComponent(nom));
  try {
    const m = await caches.default.match(cleCache);
    if (m) { const o = await m.json(); return JSON.parse(await dechiffrer(env, o.secret, o.kid, "cache|" + nom)); }
  } catch {}
  const v = await lireValeurs(env, nom);
  try {
    const { secret, kid } = await chiffrer(env, JSON.stringify(v), "cache|" + nom);
    ctx.waitUntil(caches.default.put(cleCache, new Response(JSON.stringify({ secret, kid }), { headers: { "cache-control": "max-age=" + CACHE_REPLI_S, "content-type": "application/json" } })));
  } catch {}
  return v;
}
async function lireParRepli(env, ctx, nom, conf, p, o) {
  const v = await valeursEnCache(env, ctx, nom);
  if (v.length < 1) throw new Error("Feuille vide");
  const entetes = v[0].map((h, i) => String(h || "").trim() || "col_" + (i + 1));
  const cel = (c, n) => { const i = entetes.indexOf(n); return i < 0 ? "" : String(c[i] === undefined ? "" : c[i]).trim(); };
  const sortie = [];
  for (let i = 1; i < v.length; i++) {
    const c = v[i] || []; if (!c.some(x => String(x || "").trim() !== "")) continue;
    const gk = slug(cel(c, "Groupe")), uk = slug(cel(c, "Unité")), an = conf.annee ? cel(c, conf.annee).slice(0, 20) : "";
    if (p.acces === "groupe" && gk !== p.gk) continue;                              // même portée que la lecture normale, AVANT toute sortie
    if (p.acces === "unite" && (gk !== p.gk || uk !== p.uk)) continue;
    if ((o.an && an !== o.an) || (o.gk && gk !== o.gk) || (o.uk && uk !== o.uk)) continue;
    const ligne = { rang: i + 1 }; entetes.forEach((h, j) => { if (c[j] !== undefined && c[j] !== "") ligne[h] = c[j]; });
    if (o.q && !Object.values(ligne).some(x => String(x).toLowerCase().includes(o.q))) continue;
    sortie.push(ligne);
  }
  return { ok: true, feuille: nom, debut: o.debut, total: sortie.length, tronque: false, lignes: sortie.slice(o.debut, o.debut + o.limite), repli: true };
}

// ---------- vérification légère à l'arrivée d'une personne ----------
// La date de modification du classeur (Drive, métadonnées seulement) est comparée à celle de la dernière synchronisation :
// inchangée = rien à faire ; modifiée = synchronisation différentielle (seules les lignes changées sont réécrites).
// Au plus une vérification par minute et par instance ; jamais bloquante pour la personne.
let derniereVerif = 0, enCours = false;
async function verifierMaj(env) {
  if (enCours || Date.now() - derniereVerif < 60000) return;
  enCours = true; derniereVerif = Date.now();
  try {
    const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/drive.metadata.readonly", "");
    const res = await fetch("https://www.googleapis.com/drive/v3/files/" + env.CLASSEUR_ID + "?fields=modifiedTime&supportsAllDrives=true", { headers: { authorization: "Bearer " + jeton } });
    if (!res.ok) return;
    const modif = (await res.json()).modifiedTime || "";
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS meta (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL DEFAULT '')").run();
    const v = await env.DB.prepare("SELECT valeur FROM meta WHERE cle = 'classeur_modif'").first();
    if (v && v.valeur === modif) return;
    await toutSynchroniser(env);
    await env.DB.prepare("INSERT INTO meta (cle, valeur) VALUES ('classeur_modif', ?1) ON CONFLICT(cle) DO UPDATE SET valeur = ?1").bind(modif).run();
  } catch { /* la vérification est facultative : la synchronisation de 23 h rattrape */ }
  finally { enCours = false; }
}

const gestionnaire = {
  async fetch(req, env, ctx) {
    // Filet : une exception non prévue renvoie une réponse JSON avec les en-têtes CORS (sinon le navigateur affiche « serveur injoignable »).
    try { return await gestionnaire.traiter(req, env, ctx); } catch (e) {
      console.error("ERREUR " + new URL(req.url).pathname + " " + String(e && e.stack || e).slice(0, 600));
      const o = req.headers.get("Origin") || "";
      return new Response(JSON.stringify({ type: "error", ok: false, error: { message: "Erreur du serveur : réessayez dans un instant." } }), { status: 500, headers: { ...cors(env, o), "content-type": "application/json", "cache-control": "no-store" } });
    }
  },
  async traiter(req, env, ctx) {
    const origine = req.headers.get("Origin") || "", entetes = cors(env, origine), url = new URL(req.url);
    const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { ...entetes, "content-type": "application/json", "cache-control": "no-store" } });
    const erreur = (status, message) => json(status, { type: "error", error: { message } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: entetes });
    if (req.method !== "POST") return erreur(405, "Méthode refusée.");
    if (!String(env.ORIGINES || "").split(",").map(s => s.trim()).includes(origine)) return erreur(403, "Origine refusée.");
    const r = await req.json().catch(() => ({}));
    if (typeof r.token !== "string" || !r.token) return erreur(401, "Session expirée : reconnectez-vous.");
    const comme = typeof r.comme === "string" && r.comme.trim() ? r.comme.trim().toLowerCase() : "";
    // La demande est signée par la clé de l'appareil (src/protection.js) : un jeton copié ailleurs ne donne accès à aucune donnée.
    const { preuve, corps } = separerPreuve(r);
    let p = await portee(env, r.token, comme, { chemin: url.pathname, corps, preuve });
    if (p && p.preuve !== "ok" && (p.preuve !== "absente" || env.PREUVE_OBLIGATOIRE === "1")) {
      if (p.preuve !== "heure") { await journaliser(env, p.reel, "refus", "appareil", 0, comme); ctx.waitUntil(surveiller(env, p.reel)); }
      return json(403, { type: "error", error: refusPreuve(p.preuve) });
    }
    // Accès tout juste partagé dans la feuille (« Partage aux assistants » ou « Groupes et unités ») : la synchronisation n'a peut-être pas encore eu lieu.
    // Une personne sans accès déclenche donc la vérification AVANT la réponse (au plus une par minute) : plus besoin de recharger la page ni d'attendre 23 h.
    if (p && p.acces === "aucun" && !comme && (url.pathname === "/donnees/moi" || url.pathname === "/donnees/arbre")) { derniereVerif = 0; await verifierMaj(env); p = await portee(env, r.token, comme); }
    if (!p) { await journaliser(env, "inconnu", "refus", url.pathname, 0, comme).catch(() => {}); return erreur(403, comme ? "Simulation refusée." : "Session expirée ou accès refusé."); }
    const reel = p.reel, simule = !!p.simule, admin = p.acces === "tout" && !simule && p.admin_reel;

    if (url.pathname === "/donnees/moi") {   // qui je suis pour le registre + les feuilles qui me concernent
      const feuilles = Object.entries(FEUILLES).filter(([n]) => peut(p, n)).map(([n, f]) => ({ nom: n, titre: f.titre }));
      return json(200, { ok: true, acces: p.acces, role: p.role, groupe: p.groupe, unite: p.unite, email: p.email, simule, admin: !!p.admin_reel, feuilles });
    }
    if (url.pathname === "/donnees/habilites") {   // administrateur : adresses simulables
      if (!p.admin_reel) return erreur(403, "Réservé à l'administrateur.");
      const a = await env.AUTH.fetch("https://auth.interne/auth/habilites", { method: "POST", headers: { "content-type": "application/json", Origin: env.SELF_ORIGIN }, body: JSON.stringify({ token: r.token }) });
      return json(a.status, await a.json().catch(() => ({ ok: false })));
    }
    // Administrateur : qui a consulté quoi (jamais le contenu des fiches).
    if (url.pathname === "/donnees/journal") {
      if (!admin) return erreur(403, "Réservé à l'administrateur.");
      const { results } = await env.DB.prepare("SELECT MAX(ts) AS ts, email, action, feuille, comme, count(*) AS fois, SUM(n) AS n FROM journal WHERE ts > ?1 GROUP BY date(ts / 1000, 'unixepoch'), email, action, feuille, comme ORDER BY ts DESC LIMIT 400").bind(Date.now() - 30 * 864e5).all();
      return json(200, { ok: true, journal: results });
    }
    if (url.pathname === "/donnees/etat") {
      if (!admin) return erreur(403, "Réservé à l'administrateur.");
      const { results } = await env.DB.prepare("SELECT nom, lignes, maj, tentative, statut, erreur FROM feuilles ORDER BY nom").all();
      const connus = new Set((await env.AUTH_DB.prepare("SELECT id FROM groupes").all()).results.map(x => x.id));
      for (const f of results) {   // lignes dont le groupe n'existe pas dans « Groupes et unités » : invisibles des chefs, à corriger dans la feuille
        if (!FEUILLES[f.nom] || !FEUILLES[f.nom].chefs) continue;
        const gs = (await env.DB.prepare("SELECT gk, json_extract(clair, '$.Groupe') AS g, count(*) AS n FROM lignes WHERE feuille = ?1 GROUP BY gk, g").bind(f.nom).all()).results;
        const inconnus = gs.filter(x => !connus.has(x.gk));
        f.orphelines = inconnus.reduce((t, x) => t + x.n, 0); f.groupes_inconnus = inconnus.slice(0, 10).map(x => x.g || "(vide)");
      }
      return json(200, { ok: true, feuilles: results, configurees: Object.keys(FEUILLES) });
    }
    // Export : une copie EXACTE de ce que contient le serveur, déposée dans le Drive de l'administrateur sous forme de classeur Google
    // (un onglet par feuille, mêmes numéros de ligne et mêmes en-têtes que la feuille d'origine). En plusieurs appels pour rester léger.
    if (url.pathname === "/donnees/export") {
      if (!admin) return erreur(403, "Réservé à l'administrateur.");
      if (r.etape === "creer" || (r.etape === "lire" && !(+r.debut > 0))) ctx.waitUntil(surveiller(env, reel, "copie complète des inscriptions demandée"));
      try {
      const SCOPES = "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file";
      const feuillesBase = (await env.DB.prepare("SELECT nom, lignes, entetes, maj FROM feuilles ORDER BY nom").all()).results.filter(f => f.lignes > 0);
      const appel = async (jeton, chemin, corps, methode = "POST") => {
        const res = await fetch(chemin, { method: methode, headers: { authorization: "Bearer " + jeton, "content-type": "application/json" }, body: corps ? JSON.stringify(corps) : undefined });
        const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error((j.error && j.error.message) || ("Google " + res.status)); return j;
      };
      // Le classeur est créé au nom de l'administrateur (délégation du compte de service) ; à défaut, dans le Drive du compte de service puis partagé.
      const jetonPour = async () => { try { return { jeton: await jetonGoogle(env, SCOPES, reel), proprio: true }; } catch { return { jeton: await jetonGoogle(env, SCOPES, ""), proprio: false }; } };
      if (r.etape === "creer") {
        const jour = new Date().toLocaleDateString("fr-FR"), titre = "Export ScoutHub — données du serveur du " + jour;
        const cible = String(r.cible || "").match(/[A-Za-z0-9_-]{25,80}/);
        // Classeur choisi par l'administrateur (vide, partagé en « Éditeur » avec le compte de service) : on y ajoute les onglets.
        if (cible) {
          const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/spreadsheets", ""), id = cible[0];
          const info = await appel(jeton, "https://sheets.googleapis.com/v4/spreadsheets/" + id + "?fields=spreadsheetUrl,sheets.properties.title", null, "GET");
          const existants = new Set((info.sheets || []).map(x => x.properties.title));
          const ajouts = feuillesBase.filter(x => !existants.has(x.nom.slice(0, 90))).map(x => ({ addSheet: { properties: { title: x.nom.slice(0, 90) } } }));
          if (ajouts.length) await appel(jeton, "https://sheets.googleapis.com/v4/spreadsheets/" + id + ":batchUpdate", { requests: ajouts });
          await journaliser(env, reel, "export", "creer", 0);
          return json(200, { ok: true, id, url: info.spreadsheetUrl, proprietaire: "vous (classeur que vous avez choisi)", partage: "", feuilles: feuillesBase.map(x => ({ nom: x.nom, lignes: x.lignes })) });
        }
        // Sinon : classeur créé au nom de l'administrateur (délégation), à défaut dans le Drive du compte de service puis partagé avec lui.
        let f, proprio = true, erreurs = [];
        // 0) Un classeur « Export ScoutHub… » déjà présent dans le dossier partagé (créé une fois par l'administrateur, le compte de service ne peut pas en créer :
        //    il n'a pas d'espace de stockage) : on le réutilise, ses onglets sont remplacés par la copie actuelle.
        if (env.EXPORT_DOSSIER && !cible) {
          try {
            const jl = await jetonGoogle(env, "https://www.googleapis.com/auth/drive.readonly", "");
            const q = encodeURIComponent("'" + env.EXPORT_DOSSIER + "' in parents and mimeType = 'application/vnd.google-apps.spreadsheet' and name contains 'Export ScoutHub' and trashed = false");
            const liste = await appel(jl, "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&includeItemsFromAllDrives=true&orderBy=modifiedTime%20desc&pageSize=1&fields=files(id,name)&q=" + q, null, "GET");
            if (liste.files && liste.files[0]) {
              const js = await jetonGoogle(env, "https://www.googleapis.com/auth/spreadsheets", ""), id = liste.files[0].id;
              const info = await appel(js, "https://sheets.googleapis.com/v4/spreadsheets/" + id + "?fields=spreadsheetUrl,sheets.properties", null, "GET");
              const reqs = []; const noms = new Set(feuillesBase.map(x => x.nom.slice(0, 90)));
              for (const sh of info.sheets || []) if (noms.has(sh.properties.title)) reqs.push({ updateCells: { range: { sheetId: sh.properties.sheetId }, fields: "userEnteredValue" } });   // vide l'onglet existant
              const existants = new Set((info.sheets || []).map(x => x.properties.title));
              for (const n of noms) if (!existants.has(n)) reqs.push({ addSheet: { properties: { title: n } } });
              if (reqs.length) await appel(js, "https://sheets.googleapis.com/v4/spreadsheets/" + id + ":batchUpdate", { requests: reqs });
              await journaliser(env, reel, "export", "creer", 0);
              return json(200, { ok: true, id, url: info.spreadsheetUrl, proprietaire: "vous (« " + liste.files[0].name + " », dans votre dossier partagé)", partage: "", feuilles: feuillesBase.map(x => ({ nom: x.nom, lignes: x.lignes })) });
            }
            erreurs.push("aucun classeur « Export ScoutHub » dans le dossier partagé : créez-en un (vide) dans ce dossier");
          } catch (e) { erreurs.push("dossier partagé : " + e.message); }
        }
        // 1) Création dans le dossier partagé (refusée si le compte de service n'a pas d'espace : à ne tenter qu'en dernier recours)
        if (env.EXPORT_DOSSIER) {
          try {
            const jd = await jetonGoogle(env, "https://www.googleapis.com/auth/drive", "");
            const fich = await appel(jd, "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,webViewLink", { name: titre, mimeType: "application/vnd.google-apps.spreadsheet", parents: [env.EXPORT_DOSSIER] });
            const js = await jetonGoogle(env, "https://www.googleapis.com/auth/spreadsheets", "");
            const ajouts = feuillesBase.map((x, i) => i === 0 ? { updateSheetProperties: { properties: { sheetId: 0, title: x.nom.slice(0, 90) }, fields: "title" } } : { addSheet: { properties: { title: x.nom.slice(0, 90) } } });
            if (ajouts.length) await appel(js, "https://sheets.googleapis.com/v4/spreadsheets/" + fich.id + ":batchUpdate", { requests: ajouts });
            await journaliser(env, reel, "export", "creer", 0);
            return json(200, { ok: true, id: fich.id, url: fich.webViewLink || ("https://docs.google.com/spreadsheets/d/" + fich.id), proprietaire: "dans votre dossier partagé", partage: "", feuilles: feuillesBase.map(x => ({ nom: x.nom, lignes: x.lignes })) });
          } catch (e) { erreurs.push("dossier partagé : " + e.message); }
        }
        for (const sub of [reel, ""]) {
          try { const jeton = await jetonGoogle(env, SCOPES, sub); f = await appel(jeton, "https://sheets.googleapis.com/v4/spreadsheets", { properties: { title: titre }, sheets: feuillesBase.map(x => ({ properties: { title: x.nom.slice(0, 90) } })) }); f.jeton = jeton; proprio = !!sub; break; }
          catch (e) { erreurs.push((sub ? "à votre nom : " : "compte de service : ") + e.message); }
        }
        if (!f) return json(200, { ok: false, besoin_cible: true, error: { message: "Google refuse la création automatique du classeur (" + erreurs.join(" ; ") + "). Le plus simple : créez UNE FOIS un classeur Google vide nommé « Export ScoutHub » dans le dossier partagé avec le compte de service ; les exports suivants le réutiliseront. Sinon, collez le lien d'un classeur vide partagé en « Éditeur » avec le compte de service." } });
        let partage = proprio ? "" : "non";
        if (!proprio) { try { await appel(f.jeton, "https://www.googleapis.com/drive/v3/files/" + f.spreadsheetId + "/permissions?sendNotificationEmail=false", { role: "writer", type: "user", emailAddress: reel }); partage = "oui"; } catch (e) { partage = "échec : " + e.message; } }
        await journaliser(env, reel, "export", "creer", 0);
        return json(200, { ok: true, id: f.spreadsheetId, url: f.spreadsheetUrl, proprietaire: proprio ? "vous" : "compte de service (classeur partagé avec vous)", partage, feuilles: feuillesBase.map(x => ({ nom: x.nom, lignes: x.lignes })) });
      }
      // Lecture de la copie (administrateur) pour la télécharger en .xlsx dans le navigateur : solution qui ne dépend d'aucun droit Google.
      if (r.etape === "classeur") return json(200, { ok: true, id: env.CLASSEUR_ID });
      if (r.etape === "liste") return json(200, { ok: true, feuilles: feuillesBase.map(x => x.nom) });
      if (r.etape === "lire") {
        const nom = String(r.feuille || ""), debut = Math.max(0, parseInt(r.debut, 10) || 0), PAS = 300;
        if (!FEUILLES[nom]) return erreur(400, "Demande invalide.");
        const f = feuillesBase.find(x => x.nom === nom); if (!f) return erreur(404, "Feuille vide ou inconnue.");
        const entetes = JSON.parse(f.entetes || "[]");
        const { results } = await env.DB.prepare("SELECT rang, clair, secret, kid FROM lignes WHERE feuille = ?1 ORDER BY rang LIMIT ?2 OFFSET ?3").bind(nom, PAS, debut).all();
        const lignes = [];
        for (const l of results) { const o = { ...JSON.parse(l.clair), ...JSON.parse(await dechiffrer(env, l.secret, l.kid, nom + "|" + l.rang)) }; lignes.push({ rang: l.rang, v: entetes.map(h => o[h] === undefined ? "" : o[h]) }); }
        await journaliser(env, reel, "export", nom, results.length);
        return json(200, { ok: true, entetes, lignes, suivant: results.length < PAS ? null : debut + PAS, feuilles: debut === 0 ? feuillesBase.map(x => x.nom) : undefined });
      }
      if (r.etape === "ecrire") {
        const id = String(r.id || ""), nom = String(r.feuille || ""), debut = Math.max(0, parseInt(r.debut, 10) || 0), PAS = 300;
        if (!/^[A-Za-z0-9_-]{20,80}$/.test(id) || !FEUILLES[nom]) return erreur(400, "Demande invalide.");
        const f = feuillesBase.find(x => x.nom === nom); if (!f) return erreur(404, "Feuille vide ou inconnue.");
        const entetes = JSON.parse(f.entetes || "[]");
        const { results } = await env.DB.prepare("SELECT rang, clair, secret, kid FROM lignes WHERE feuille = ?1 ORDER BY rang LIMIT ?2 OFFSET ?3").bind(nom, PAS, debut).all();
        let jeton; try { jeton = await jetonGoogle(env, SCOPES, reel); await appel(jeton, "https://sheets.googleapis.com/v4/spreadsheets/" + id + "?fields=spreadsheetId", null, "GET"); } catch { jeton = await jetonGoogle(env, SCOPES, ""); }
        const data = [];
        if (debut === 0) data.push({ range: "'" + nom.replace(/'/g, "''") + "'!A1", values: [entetes] });
        if (results.length) {
          const premier = results[0].rang, bloc = [];
          for (const l of results) {
            const o = { ...JSON.parse(l.clair), ...JSON.parse(await dechiffrer(env, l.secret, l.kid, nom + "|" + l.rang)) };
            while (premier + bloc.length < l.rang) bloc.push([]);   // lignes vides de la feuille d'origine : on garde les mêmes numéros de ligne
            bloc.push(entetes.map(h => o[h] === undefined ? "" : o[h]));
          }
          data.push({ range: "'" + nom.replace(/'/g, "''") + "'!A" + premier, values: bloc });
        }
        if (data.length) await appel(jeton, "https://sheets.googleapis.com/v4/spreadsheets/" + id + "/values:batchUpdate", { valueInputOption: "RAW", data });
        await journaliser(env, reel, "export", nom, results.length);
        return json(200, { ok: true, fait: results.length, suivant: results.length < PAS ? null : debut + PAS });
      }
      return erreur(400, "Étape inconnue.");
      } catch (e) { return erreur(502, "Export impossible : " + String(e && e.message || e).slice(0, 300)); }   // jamais d'erreur nue : le navigateur doit recevoir le message
    }
    if (url.pathname === "/donnees/sync") {
      if (!admin) return erreur(403, "Réservé à l'administrateur.");
      const nom = r.feuille;
      if (nom && !FEUILLES[nom]) return erreur(404, "Feuille inconnue.");
      const rep = nom ? { [nom]: await synchroniser(env, nom) } : await toutSynchroniser(env);
      await journaliser(env, reel, "sync", nom || "toutes", 0);
      return json(200, { ok: true, resultat: rep });
    }

    const nom = String(r.feuille || "");
    if (!peut(p, nom)) { await journaliser(env, reel, "refus", nom.slice(0, 60), 0, comme).catch(() => {}); ctx.waitUntil(surveiller(env, reel)); return erreur(403, "Ces données ne vous concernent pas."); }
    const conf = FEUILLES[nom], sc = portee_sql(p);

    if (url.pathname === "/donnees/arbre") { ctx.waitUntil(verifierMaj(env));   // effectifs par année / groupe / unité, dans la portée seulement
      const { results } = await env.DB.prepare("SELECT an, gk, uk, json_extract(clair, '$.Groupe') AS g, json_extract(clair, '$.\"Unité\"') AS u, count(*) AS n FROM lignes WHERE feuille = ?1" + sc.sql + " GROUP BY an, gk, uk, g, u").bind(nom, ...sc.binds).all();
      const f = await env.DB.prepare("SELECT entetes FROM feuilles WHERE nom = ?1").bind(nom).first();
      let colonnes = []; try { colonnes = JSON.parse(f && f.entetes || "[]"); } catch {}
      return json(200, { ok: true, feuille: nom, titre: conf.titre, annee: !!conf.annee, vue: conf.vue, colonnes, arbre: results });
    }
    // Documents d'une inscription (fiche sanitaire, bulletin, 4 volets, autorisation photo) : la feuille contient leur chemin dans le Drive
    // (INSCRIPTIONS_ADHERENT_GDB/année/groupe/unité/nom). Le fichier n'est servi que si la ligne est DANS LA PORTÉE de la personne (même filtre SQL
    // que la lecture), jamais d'après un chemin envoyé par le navigateur. Lecture seule (drive.readonly), PDF ou image, jamais mis en cache.
    if (url.pathname === "/donnees/document") {
      const rang = parseInt(r.rang, 10), col = String(r.colonne || "");
      if (!(rang > 0) || !/^(fiche sanitaire|bulletin|4 volets|autorisation des photos|autorisation photo|fiche encadrement)$/i.test(col)) return erreur(400, "Document inconnu.");
      const lu = await env.DB.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM journal WHERE email = ?1 AND action = 'document' AND ts > ?2").bind(reel, Date.now() - 3600000).first();
      if (lu.n >= 300) return erreur(429, "Beaucoup de documents ouverts en peu de temps : réessayez dans un moment.");
      let where = " WHERE feuille = ?1 AND rang = ?2", binds = [nom, rang];
      if (p.acces === "groupe") { where += " AND gk = ?3"; binds.push(p.gk); } else if (p.acces === "unite") { where += " AND gk = ?3 AND uk = ?4"; binds.push(p.gk, p.uk); }
      const l = await env.DB.prepare("SELECT rang, clair, secret, kid FROM lignes" + where).bind(...binds).first();
      if (!l) { await journaliser(env, reel, "refus", nom, 0, comme); return erreur(403, "Ces données ne vous concernent pas."); }
      const ligne = { ...JSON.parse(l.clair), ...JSON.parse(await dechiffrer(env, l.secret, l.kid, nom + "|" + l.rang)) };
      const cleCol = Object.keys(ligne).find(k => k.toLowerCase() === col.toLowerCase()), chemin = String(cleCol ? ligne[cleCol] : "").trim();
      const segs = chemin.split("/").map(x => x.trim()).filter(Boolean);
      if (segs.length < 3 || segs.length > 8 || segs[0] !== "INSCRIPTIONS_ADHERENT_GDB" || segs.some(x => x === "." || x === ".." || !/^[^\\<>"|?*\u0000-\u001f]{1,200}$/.test(x))) return erreur(404, "Ce document n'est pas disponible.");
      const echap = t => String(t).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      try {
        const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/drive.readonly", "");
        const liste = async q => { const x = await fetch("https://www.googleapis.com/drive/v3/files?pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,mimeType,size)&q=" + encodeURIComponent(q), { headers: { authorization: "Bearer " + jeton } }); if (!x.ok) throw new Error("Drive " + x.status); return (await x.json()).files || []; };
        let parent = (await liste("name = 'INSCRIPTIONS_ADHERENT_GDB' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"))[0];
        if (!parent) return erreur(404, "Dossier des inscriptions introuvable dans le Drive.");
        parent = parent.id;
        for (const seg of segs.slice(1, -1)) {
          const d = (await liste("'" + echap(parent) + "' in parents and name = '" + echap(seg) + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"))[0];
          if (!d) return erreur(404, "Document introuvable dans le Drive.");
          parent = d.id;
        }
        const dernier = segs[segs.length - 1], trouves = (await liste("'" + echap(parent) + "' in parents and name contains '" + echap(dernier) + "' and mimeType != 'application/vnd.google-apps.folder' and trashed = false"));
        const f = trouves.find(x => x.name === dernier) || trouves.find(x => x.name.startsWith(dernier + ".")) || trouves[0];
        if (!f || (+f.size || 0) > 30e6) return erreur(404, "Document introuvable dans le Drive.");
        const natif = /^application\/vnd\.google-apps\./.test(f.mimeType);
        const rep = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(f.id) + (natif ? "/export?mimeType=application%2Fpdf" : "?alt=media&supportsAllDrives=true"), { headers: { authorization: "Bearer " + jeton } });
        if (!rep.ok) return erreur(404, "Document introuvable dans le Drive.");
        let type = natif ? "application/pdf" : f.mimeType; if (!/^(application\/pdf|image\/(jpeg|png|webp|gif))$/.test(type)) type = "application/octet-stream";
        await journaliser(env, reel, "document", nom, 1, comme);
        return new Response(rep.body, { status: 200, headers: { ...entetes, "content-type": type, "content-disposition": "inline; filename=\"document" + (type === "application/pdf" ? ".pdf" : "") + "\"", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox", "access-control-expose-headers": "content-type" } });
      } catch { return erreur(502, "Drive momentanément indisponible."); }
    }
    if (url.pathname === "/donnees/lire") {
      const debut = Math.max(0, parseInt(r.debut, 10) || 0), limite = Math.min(PAGE, Math.max(1, parseInt(r.limite, 10) || PAGE));
      const an = typeof r.an === "string" ? r.an.slice(0, 20) : "", gk = cle(r.gk), uk = cle(r.uk), q = typeof r.q === "string" ? r.q.trim().toLowerCase().slice(0, 60) : "";
      try {
      const lu = await env.DB.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM journal WHERE email = ?1 AND action IN ('lire','simule') AND ts > ?2").bind(reel, Date.now() - 3600000).first();
      if (lu.n + limite > (p.admin_reel ? PLAFOND_HEURE : PLAFOND_CHEF)) { await journaliser(env, reel, "refus", nom, 0, comme); return erreur(429, "Plafond de lecture horaire atteint : réessayez plus tard."); }
      let where = " WHERE feuille = ?1" + sc.sql.replace(/gk = \?/, "gk = ?2").replace(/uk = \?/, "uk = ?3"), binds = [nom, ...sc.binds], n = binds.length;
      if (an) { binds.push(an); where += " AND an = ?" + (++n); }
      if (gk) { binds.push(gk); where += " AND gk = ?" + (++n); }
      if (uk) { binds.push(uk); where += " AND uk = ?" + (++n); }
      const total = (await env.DB.prepare("SELECT count(*) AS n FROM lignes" + where).bind(...binds).first()).n;
      const lire = async l => ({ rang: l.rang, ...JSON.parse(l.clair), ...JSON.parse(await dechiffrer(env, l.secret, l.kid, nom + "|" + l.rang)) });
      let lignes = [], nb = 0, correspondances = total, tronque = false;
      if (!q) {
        const { results } = await env.DB.prepare("SELECT rang, clair, secret, kid FROM lignes" + where + " ORDER BY rang LIMIT ?" + (n + 1) + " OFFSET ?" + (n + 2)).bind(...binds, limite, debut).all();
        for (const l of results) lignes.push(await lire(l)); nb = lignes.length;
      } else {   // recherche : on déchiffre au plus SCAN_MAX lignes DE LA PORTÉE (déjà filtrées) et on compare en mémoire
        const { results } = await env.DB.prepare("SELECT rang, clair, secret, kid FROM lignes" + where + " ORDER BY rang LIMIT ?" + (n + 1)).bind(...binds, SCAN_MAX).all();
        tronque = total > SCAN_MAX; nb = results.length; const trouvees = [];
        for (const l of results) { const x = await lire(l); if (Object.values(x).some(v => String(v).toLowerCase().includes(q))) trouvees.push(x); }
        correspondances = trouvees.length; lignes = trouvees.slice(debut, debut + limite);
      }
      await journaliser(env, reel, simule ? "simule" : "lire", nom, lignes.length, comme);   // lignes servies, pas lignes parcourues
      if (lu.n + lignes.length >= ALERTE_LIGNES) ctx.waitUntil(surveiller(env, reel));
      return json(200, { ok: true, feuille: nom, debut, total: q ? correspondances : total, tronque, lignes });
      } catch (e) {
        // Repli : la base (D1) refuse ou est en panne (quota du plan gratuit, incident) → lecture directe de la feuille Google par le compte de service,
        // même portée, même recherche. La feuille est gardée 5 minutes dans le cache gratuit de Cloudflare, CHIFFRÉE (aucune donnée en clair dans le cache).
        console.warn("REPLI " + String(e && e.message || e).slice(0, 120));
        try { return json(200, await lireParRepli(env, ctx, nom, conf, p, { debut, limite, an, gk, uk, q })); }
        catch (e2) { return erreur(503, "Données momentanément indisponibles : réessayez dans un instant."); }
      }
    }
    return erreur(404, "Adresse inconnue.");
  },
  async scheduled(_evt, env, ctx) {   // chaque nuit
    ctx.waitUntil(toutSynchroniser(env));
    ctx.waitUntil(env.DB.prepare("DELETE FROM journal WHERE ts < ?1").bind(Date.now() - 366 * 864e5).run().catch(() => {}));   // journal gardé un an
  }
};
export default gestionnaire;
