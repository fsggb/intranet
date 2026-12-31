// ---------- « Mes fichiers » : les documents d'une personne (créés par elle ou, en son nom, par ChatGDB) ----------
// Un Durable Object par personne : les fichiers de deux comptes ne sont jamais dans la même base, et un coffre plein ne bloque ni la connexion ni les autres.
// Adresses (POST) : /fichiers/liste, lire, ecrire (formulaire avec le fichier), renommer, supprimer. Identité : le jeton de session, jamais une adresse e-mail envoyée par la page.
import { Erreur } from "./noyau/base.js";
import { sessionEmail } from "./noyau/sessions.js";
import { tables } from "./noyau/tables.js";

export const MAX_FICHIER = 20e6, MAX_TOTAL = 100e6, MAX_NOMBRE = 500;
const MORCEAU = 1.5e6;   // une valeur fait 2 Mo au plus
const propre = (t, n) => String(t || "").replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

export class Fichiers {
  constructor(state) {
    this.state = state; this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS fichiers (id TEXT PRIMARY KEY, cle TEXT NOT NULL DEFAULT '', nom TEXT NOT NULL, appli TEXT NOT NULL, taille INTEGER NOT NULL, cree INTEGER NOT NULL, maj INTEGER NOT NULL, ia INTEGER NOT NULL DEFAULT 0, touche INTEGER NOT NULL DEFAULT 0)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS morceaux (id TEXT NOT NULL, n INTEGER NOT NULL, octets BLOB NOT NULL, PRIMARY KEY (id, n))");
  }
  un(q, ...a) { return this.sql.exec(q, ...a).toArray()[0] || null; }
  total() { const t = this.un("SELECT COUNT(*) AS n, COALESCE(SUM(taille), 0) AS octets FROM fichiers"); return { n: t.n, octets: t.octets, max: MAX_TOTAL }; }
  fiche(f) { return { id: f.id, nom: f.nom, appli: f.appli, taille: f.taille, cree: f.cree, maj: f.maj, ia: !!f.ia }; }
  // « Affiche.psd » déjà pris dans la même application → « Affiche (2).psd »
  nomLibre(nom, appli, saufId) {
    const m = /^(.*?)(\.[a-z0-9]{1,14})?$/i.exec(nom), pris = new Set(this.sql.exec("SELECT nom FROM fichiers WHERE appli = ? AND id <> ?", appli, saufId || "").toArray().map(x => x.nom.toLowerCase()));
    for (let i = 1; ; i++) { const n = i === 1 ? nom : m[1] + " (" + i + ")" + (m[2] || ""); if (!pris.has(n.toLowerCase())) return n; }
  }
  // ia : écrit par ChatGDB. Il ne remplace que SA version : dès que la personne a modifié le fichier, il en crée un autre.
  // base : date de la version ouverte par la page ; si le fichier a changé depuis (autre onglet, autre appareil), on garde les deux.
  ecrire(m, octets, maintenant = Date.now()) {
    let ancien = "", f = m.id ? this.un("SELECT * FROM fichiers WHERE id = ?", m.id) : m.cle ? this.un("SELECT * FROM fichiers WHERE cle = ?", m.cle) : null, copie = false;
    if (f && (m.id ? m.base && +m.base !== f.maj : f.touche)) { if (!m.id) this.sql.exec("UPDATE fichiers SET cle = '' WHERE id = ?", f.id); ancien = f.nom; f = null; copie = true; }
    const t = this.total();
    if (octets.byteLength > MAX_FICHIER) return { refus: "Fichier trop lourd : 20 Mo au plus.", code: 413 };
    if (t.octets - (f ? f.taille : 0) + octets.byteLength > MAX_TOTAL || (!f && t.n >= MAX_NOMBRE)) return { refus: "Votre espace « Mes fichiers » est plein : supprimez d’anciens fichiers.", code: 413 };
    const id = f ? f.id : crypto.randomUUID(), appli = f ? f.appli : m.appli, nom = f ? f.nom : this.nomLibre(ancien || m.nom || "Document", appli, id), maj = f ? Math.max(maintenant, f.maj + 1) : maintenant;
    this.state.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM morceaux WHERE id = ?", id);
      for (let n = 0, d = 0; d < octets.byteLength; n++, d += MORCEAU) this.sql.exec("INSERT INTO morceaux (id, n, octets) VALUES (?, ?, ?)", id, n, octets.slice(d, d + MORCEAU));
      this.sql.exec("INSERT INTO fichiers (id, cle, nom, appli, taille, cree, maj, ia, touche) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, taille = excluded.taille, maj = excluded.maj, touche = excluded.touche",
        id, m.cle || "", nom, appli, octets.byteLength, maintenant, maj, m.ia ? 1 : 0, m.ia ? 0 : 1);
    });
    return { fichier: this.fiche(this.un("SELECT * FROM fichiers WHERE id = ?", id)), copie, total: this.total() };
  }
  lire(id) {
    const f = this.un("SELECT * FROM fichiers WHERE id = ?", id); if (!f) return null;
    const o = new Uint8Array(f.taille); let d = 0;
    for (const x of this.sql.exec("SELECT octets FROM morceaux WHERE id = ? ORDER BY n", id)) { const u = new Uint8Array(x.octets); o.set(u, d); d += u.byteLength; }
    return { fiche: this.fiche(f), octets: o };
  }
  async fetch(req) {
    const quoi = new URL(req.url).pathname.slice(1), m = JSON.parse(decodeURIComponent(req.headers.get("x-meta") || "%7B%7D")), rep = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (quoi === "liste") return rep({ fichiers: this.sql.exec("SELECT * FROM fichiers ORDER BY maj DESC").toArray().map(f => this.fiche(f)), total: this.total() });
    if (quoi === "ecrire") { const r = this.ecrire(m, await req.arrayBuffer()); return rep(r, r.refus ? r.code : 200); }
    if (quoi === "lire") { const r = this.lire(m.id); return r ? new Response(r.octets, { headers: { "x-fiche": encodeURIComponent(JSON.stringify(r.fiche)) } }) : rep({}, 404); }
    if (quoi === "vider") { this.sql.exec("DELETE FROM morceaux"); this.sql.exec("DELETE FROM fichiers"); return rep({}); }
    const f = this.un("SELECT * FROM fichiers WHERE id = ?", String(m.id || "")); if (!f) return rep({}, 404);
    if (quoi === "renommer") {   // l'extension reste : elle dit quelle application ouvre le fichier
      const ext = (/\.[a-z0-9]{1,14}$/i.exec(f.nom) || [""])[0], base = m.nom.toLowerCase().endsWith(ext.toLowerCase()) ? m.nom.slice(0, m.nom.length - ext.length) : m.nom;
      this.sql.exec("UPDATE fichiers SET nom = ?, touche = 1 WHERE id = ?", this.nomLibre(base.trim() + ext, f.appli, f.id), f.id);
      return rep({ fichier: this.fiche(this.un("SELECT * FROM fichiers WHERE id = ?", f.id)) });
    }
    if (quoi === "supprimer") { this.sql.exec("DELETE FROM morceaux WHERE id = ?", f.id); this.sql.exec("DELETE FROM fichiers WHERE id = ?", f.id); return rep({ total: this.total() }); }
    return rep({}, 404);
  }
}

const coffre = (env, email) => env.FICHIERS.get(env.FICHIERS.idFromName(email.toLowerCase()));
const demander = (env, email, quoi, m = {}, body) => coffre(env, email).fetch("https://fichiers/" + quoi, { method: "POST", headers: { "x-meta": encodeURIComponent(JSON.stringify(m)) }, body });

export async function fichiers(req, env, url, entetes, json) {
  const quoi = url.pathname.slice(10); let r = {}, octets = null;
  if (quoi === "ecrire") {
    if (+(req.headers.get("content-length") || 0) > MAX_FICHIER + 1e5) throw new Erreur("Fichier trop lourd : 20 Mo au plus.", 413);
    let f; try { f = await req.formData(); } catch { throw new Erreur("Requête invalide.", 400); }
    const x = f.get("fichier"); if (!x || typeof x === "string") throw new Erreur("Fichier manquant.", 400);
    for (const k of ["token", "id", "base", "nom", "appli", "cle", "ia"]) r[k] = String(f.get(k) || ""); octets = await x.arrayBuffer();
  } else { try { r = await req.json(); } catch { throw new Erreur("Requête invalide.", 400); } }
  const email = await sessionEmail(env, r.token);
  if (quoi === "liste") return json(200, { ok: true, ...(await (await demander(env, email, "liste")).json()) });
  if (quoi === "lire") {
    const x = await demander(env, email, "lire", { id: String(r.id || "") }); if (!x.ok) throw new Erreur("Fichier introuvable.", 404);
    return new Response(x.body, { headers: { ...entetes, "content-type": "application/octet-stream", "x-content-type-options": "nosniff", "cache-control": "no-store", "x-fiche": x.headers.get("x-fiche"), "Access-Control-Expose-Headers": "x-fiche" } });
  }
  if (quoi === "ecrire") {
    const appli = String(r.appli || ""); if (!r.id && !/^[A-Za-z]{2,30}$/.test(appli)) throw new Erreur("Application inconnue.", 400);
    const x = await demander(env, email, "ecrire", { id: r.id, base: r.base, nom: propre(r.nom, 120), appli, cle: r.cle.slice(0, 200), ia: r.ia === "1" }, octets), o = await x.json();
    if (o.refus) throw new Erreur(o.refus, x.status);
    await tables(env, "fichiers_comptes");   // pour effacer les fichiers d'un compte supprimé
    await env.DB.prepare("INSERT INTO fichiers_comptes (email, octets, maj) VALUES (?1, ?2, ?3) ON CONFLICT(email) DO UPDATE SET octets = ?2, maj = ?3").bind(email, o.total.octets, Date.now()).run();
    return json(200, { ok: true, ...o });
  }
  if (quoi === "renommer" || quoi === "supprimer") {
    const nom = propre(r.nom, 120); if (quoi === "renommer" && !nom) throw new Erreur("Donnez un nom au fichier.", 400);
    const x = await demander(env, email, quoi, { id: String(r.id || ""), nom }); if (!x.ok) throw new Erreur("Fichier introuvable.", 404);
    return json(200, { ok: true, ...(await x.json()) });
  }
}

// Chaque nuit : le coffre d'un compte supprimé est vidé.
export async function purgerFichiers(env) {
  await tables(env, "fichiers_comptes");
  const l = (await env.DB.prepare("SELECT email FROM fichiers_comptes WHERE lower(email) NOT IN (SELECT lower(email) FROM users) LIMIT 20").all()).results;
  for (const { email } of l) { await demander(env, email, "vider"); await env.DB.prepare("DELETE FROM fichiers_comptes WHERE email = ?1").bind(email).run(); }
  return l.length;
}
