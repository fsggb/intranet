// Adresses /auth/* : connexion unifiée des autres applications (OAuth + PKCE, et codes à usage unique). Voir docs/connexion-unifiee.md
import { sessionSansDonnees } from "../noyau/appareil.js";
import { Erreur, jetonAleatoire, sha256, sha256b64url } from "../noyau/base.js";
import { effectif, getUser, publicUser } from "../noyau/comptes.js";
import { nouvelleSession, sessionEmail } from "../noyau/sessions.js";
import { tables } from "../noyau/tables.js";

// Applications autorisées à recevoir un code d'échange (var APPS_AUTORISEES, identifiants séparés par des virgules).
const appAutorisee = (env, aud) => !!aud && String(env.APPS_AUTORISEES || "").split(",").map(s => s.trim()).filter(Boolean).includes(aud);
// Origine acceptée comme adresse de retour : https partout ; http seulement sur la machine ou le réseau local (essais) ; « null » = page ouverte depuis un fichier.
function origineApp(o) {
  o = String(o || "");
  if (o === "null" || o === "file://") return "null";
  try {
    const u = new URL(o);
    if (u.protocol === "https:") return u.origin;
    if (u.protocol === "http:" && (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) || /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname))) return u.origin;
  } catch { /* invalide */ }
  return "";
}
function scopesApp(v) { return [...new Set(String(v || "profil").split(/[\s,]+/).filter(x => /^[a-z0-9._:\/-]{1,80}$/i.test(x)))].slice(0, 20).sort(); }
// ---- Connexion unifiée « libre » (voir docs/connexion-unifiee.md) ----
// appelée par la page d'autorisation du portail (personne connectée)
async function appCode({ env, r, json }) {
  const email = await sessionEmail(env, r.token), origine = origineApp(r.origine), scopes = scopesApp(r.scopes);
  if (!origine) throw new Erreur("Adresse de retour non acceptée (https obligatoire, http seulement en local).", 400);
  if (!/^[A-Za-z0-9_-]{43}$/.test(String(r.challenge || ""))) throw new Erreur("Preuve (challenge) invalide.", 400);
  await tables(env, "app_autorisations", "app_codes", "app_jetons");
  const dej = await env.DB.prepare("SELECT scopes FROM app_autorisations WHERE email = ?1 AND origine = ?2").bind(email, origine).first();
  const accorde = new Set(dej ? String(dej.scopes).split(" ") : []);
  if (!r.consentir && (origine === "null" || !scopes.every(x => accorde.has(x)))) return json(200, { ok: true, consentement: true, origine, scopes, nouveaux: scopes.filter(x => !accorde.has(x)) });
  if (r.consentir) {
    const tous = [...new Set([...accorde, ...scopes])].filter(Boolean).sort().join(" "), nom = String(r.nom || "").slice(0, 60), maintenant = Date.now();
    await env.DB.prepare("INSERT INTO app_autorisations (email, origine, scopes, nom, cree, maj) VALUES (?1, ?2, ?3, ?4, ?5, ?5) ON CONFLICT(email, origine) DO UPDATE SET scopes = ?3, nom = CASE WHEN ?4 <> '' THEN ?4 ELSE nom END, maj = ?5").bind(email, origine, tous, nom, maintenant).run();
  }
  const code = jetonAleatoire();
  await env.DB.prepare("DELETE FROM app_codes WHERE exp < ?1").bind(Date.now()).run();
  await env.DB.prepare("INSERT INTO app_codes (hash, email, origine, challenge, scopes, exp) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(await sha256(code), email, origine, String(r.challenge), scopes.join(" "), Date.now() + 120000).run();
  return json(200, { ok: true, code });
}
// appelée par l'application elle-même (de n'importe quelle origine) : code + verifier
async function appEchanger({ req, env, r, json }) {
  await tables(env, "app_autorisations", "app_codes", "app_jetons");
  const e = await env.DB.prepare("DELETE FROM app_codes WHERE hash = ?1 RETURNING email, origine, challenge, scopes, exp").bind(await sha256(String(r.code || ""))).first();   // usage unique, même en cas d'erreur ensuite
  if (!e || e.exp < Date.now()) throw new Erreur("Ce code a expiré ou a déjà servi : recommencez la connexion.", 403);
  if ((await sha256b64url(String(r.verifier || ""))) !== e.challenge) throw new Erreur("Preuve invalide.", 403);
  const orig = req.headers.get("Origin") || "";
  if (e.origine !== "null" && orig !== e.origine) throw new Erreur("Ce code n'a pas été demandé pour ce site.", 403);
  if (e.origine === "null" && orig && orig !== "null") throw new Erreur("Ce code n'a pas été demandé pour ce site.", 403);
  const u = await getUser(env, e.email); if (!u) throw new Erreur("Compte introuvable.", 403);
  const jeton = jetonAleatoire(40), duree = 24 * 3600000, maintenant = Date.now();   // 24 h : la page redemande l'identité au gestionnaire à chaque ouverture
  await env.DB.prepare("INSERT INTO app_jetons (hash, email, origine, scopes, cree, exp) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(await sha256(jeton), e.email, e.origine, e.scopes, maintenant, maintenant + duree).run();
  return json(200, { ok: true, jeton, user: publicUser(await effectif(env, e.email)), scopes: e.scopes.split(" "), origine: e.origine, expire: maintenant + duree });
}
// application (navigateur ou serveur) : « ce jeton est-il valide, et pour qui ? »
async function appMoi({ env, r, json }) {
  await tables(env, "app_autorisations", "app_codes", "app_jetons");
  const j = await env.DB.prepare("SELECT email, origine, scopes, exp FROM app_jetons WHERE hash = ?1").bind(await sha256(String(r.jeton || ""))).first();
  if (!j || j.exp < Date.now()) throw new Erreur("Session de l'application expirée : reconnectez-vous.", 401);
  const u = await getUser(env, j.email); if (!u) throw new Erreur("Compte introuvable.", 401);
  return json(200, { ok: true, user: publicUser(await effectif(env, j.email)), scopes: j.scopes.split(" "), origine: j.origine });
}
async function appDeconnecter({ env, r, json }) {
  await tables(env, "app_autorisations", "app_codes", "app_jetons");
  if (r.jeton) await env.DB.prepare("DELETE FROM app_jetons WHERE hash = ?1").bind(await sha256(String(r.jeton))).run();
  return json(200, { ok: true });
}
// « Mon compte » : applications autorisées par la personne
async function appListe({ env, r, json }) {
  const email = await sessionEmail(env, r.token); await tables(env, "app_autorisations", "app_codes", "app_jetons");
  const { results } = await env.DB.prepare("SELECT origine, scopes, nom, cree, maj FROM app_autorisations WHERE email = ?1 ORDER BY maj DESC").bind(email).all();
  return json(200, { ok: true, applications: results.map(a => ({ origine: a.origine, nom: a.nom, scopes: String(a.scopes).split(" ").filter(Boolean), cree: a.cree, maj: a.maj })) });
}
async function appRevoquer({ env, r, json }) {
  const email = await sessionEmail(env, r.token); await tables(env, "app_autorisations", "app_codes", "app_jetons"); const origine = String(r.origine || "").slice(0, 200);
  await env.DB.batch([env.DB.prepare("DELETE FROM app_autorisations WHERE email = ?1 AND origine = ?2").bind(email, origine), env.DB.prepare("DELETE FROM app_jetons WHERE email = ?1 AND origine = ?2").bind(email, origine)]);
  return json(200, { ok: true });
}
// ---- Échange de code à usage unique (SSO vers les applications hors domaine, dont Apps Script) ----
// 1) Le portail, session ouverte, demande un code pour une application précise (« aud », à lister dans
//    APPS_AUTORISEES : jamais une valeur libre, pour qu'un site tiers ne puisse pas s'en faire délivrer).
// 2) Il envoie la personne vers l'application avec ?code=… ; 3) l'application (navigateur ou serveur, ex. Apps
//    Script) appelle /auth/echange/valider avec ce code et le même aud : le code ne sert qu'une fois, 60 secondes.
async function echangeEmettre({ env, r, json }) {
  const email = await sessionEmail(env, r.token);
  const aud = String(r.aud || "");
  if (!appAutorisee(env, aud)) throw new Erreur("Application non autorisée.", 403);
  const code = jetonAleatoire();
  await env.DB.prepare("DELETE FROM echanges WHERE exp < ?1").bind(Date.now()).run();
  await env.DB.prepare("INSERT INTO echanges (hash, email, aud, exp) VALUES (?1, ?2, ?3, ?4)").bind(await sha256(code), email, aud, Date.now() + 60000).run();
  return json(200, { ok: true, code, expire_dans: 60 });
}
async function echangeValider({ env, r, json }) {
  const code = String(r.code || ""), aud = String(r.aud || "");
  if (!code || !appAutorisee(env, aud)) throw new Erreur("Code ou application invalide.", 403);
  // Suppression et lecture en une seule instruction : deux appels simultanés ne peuvent pas le consommer deux fois.
  const e = await env.DB.prepare("DELETE FROM echanges WHERE hash = ?1 RETURNING email, aud, exp").bind(await sha256(code)).first();
  if (!e || e.exp < Date.now() || e.aud !== aud) throw new Erreur("Ce code a expiré ou a déjà servi.", 403);
  const u = await getUser(env, e.email);
  if (!u) throw new Erreur("Compte introuvable.", 403);
  const rep = { ok: true, user: publicUser(await effectif(env, e.email)) };
  if (r.session) { rep.token = await nouvelleSession(env, e.email); await sessionSansDonnees(env, rep.token); }   // applications web hors domaine : leur propre session
  return json(200, rep);
}

export const routes = {
  "/auth/app/code": appCode,
  "/auth/app/echanger": appEchanger,
  "/auth/app/moi": appMoi,
  "/auth/app/deconnecter": appDeconnecter,
  "/auth/app/liste": appListe,
  "/auth/app/revoquer": appRevoquer,
  "/auth/echange/emettre": echangeEmettre,
  "/auth/echange/valider": echangeValider
};
