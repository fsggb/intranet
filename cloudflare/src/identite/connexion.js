// Adresses /auth/* : se connecter (Google ou code reçu par e-mail), se déconnecter, préférences.
import { journaliserAction } from "./journal.js";
import { fr } from "./partage.js";
import { lierCle, limiteReseau } from "../noyau/appareil.js";
import { Erreur, cleanEmail, egal, jetonAleatoire, sha256 } from "../noyau/base.js";
import { adminGoogleSeul, effectif, estFsggb, publicUser } from "../noyau/comptes.js";
import { envoyerMail, verifyGoogle } from "../noyau/google.js";
import { MSG_ROBOT, verifierHumain } from "../noyau/robots.js";
import { fermerSessions, provisionner, sessionEmail } from "../noyau/sessions.js";
import { tables } from "../noyau/tables.js";

const MSG_DEBIT = "Trop de demandes depuis votre connexion : patientez une heure ou connectez-vous avec Google.";
async function envoyerCode(env, email, code) {
  await envoyerMail(env, email, "Votre code de connexion à l'intranet FSGGB : " + code,
    "Votre code de connexion à l'intranet FSGGB : " + code + "\n\nIl est valable 10 minutes et ne sert qu'une fois.\nSi vous n'êtes pas à l'origine de cette demande, ignorez simplement ce message.");
}
// ---------- quota et anti-abus (D1 remplace CacheService + PropertiesService du compteur journalier) ----------
async function purgerCodesExpires(env) { await env.DB.prepare("DELETE FROM login_codes WHERE exp < ?1").bind(Date.now()).run(); }
async function quotaJour(env) {
  const jour = new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ
  const q = await env.DB.prepare("SELECT n FROM login_codes_quota WHERE jour = ?1").bind(jour).first();
  return { jour, n: q ? q.n : 0 };
}
async function quotaIncrementer(env, jour) {
  await env.DB.prepare("INSERT INTO login_codes_quota (jour, n) VALUES (?1, 1) ON CONFLICT(jour) DO UPDATE SET n = n + 1").bind(jour).run();
}
// Première visite après la connexion : le navigateur dépose la partie publique de sa clé.
async function cleLier({ env, r, json }) {
  await sessionEmail(env, r.token);
  const motif = await lierCle(env, r.token, r.cle);
  return motif ? json(403, { type: "error", error: { code: "appareil", message: motif } }) : json(200, { ok: true });
}
// « Déconnecter mes autres appareils » : toutes les sessions de la personne sauf celle-ci, et les sites branchés.
async function sessionsFermer({ env, r, json }) {
  const email = await sessionEmail(env, r.token), n = await fermerSessions(env, email, await sha256(String(r.token)));
  await journaliserAction(env, email, "deconnexion", { mail: email, sessions: n });
  return json(200, { ok: true, n });
}
async function google({ env, r, json }) {
  if (!env.GOOGLE_CLIENT_ID) throw new Erreur("La connexion Google n'est pas encore activée.", 503);
  const info = await verifyGoogle(env, r.credential);
  const email = cleanEmail(info.email);
  // Accès ouvert (26/11) à tout compte Google vérifié par Google (« ACCÈS MEMBRE ») : seul un compte @fsggb.fr
  // réellement Google Workspace de la fédération (hd confirmé, pas seulement l'allure de l'adresse) devient
  // membre de la fédération (fsggb=true, donne accès aux applications « protege » : ChatGDB, bibliothèque…).
  // Le code par e-mail (/auth/code/*) reste lui réservé aux adresses @fsggb.fr, inchangé.
  const estMembreFede = estFsggb(env, email) && String(info.hd || "").toLowerCase() === (env.GOOGLE_DOMAINE || "fsggb.fr");
  const photo = /^https:\/\/[^\s"<>]{1,500}$/.test(String(info.picture || "")) ? info.picture : "";
  const token = await provisionner(env, email, info.name, true, photo, estMembreFede);
  return json(200, { ok: true, token, user: publicUser(await effectif(env, email)) });
}
async function codeDemander({ req, env, r, json }) {
  const email = cleanEmail(r.email);
  if (!email) throw new Erreur("Adresse e-mail invalide.");   // n'importe quelle adresse : le code prouve qu'elle appartient à la personne (accès membre ; les droits de chef viennent de la feuille)
  if (await adminGoogleSeul(env, email)) throw new Erreur("Les comptes administrateur se connectent uniquement avec Google.");
  if (!(await verifierHumain(env, req, r.humain))) throw new Erreur(MSG_ROBOT, 403);
  if (!(await limiteReseau(env, req, "code", 20))) throw new Erreur(MSG_DEBIT, 429);
  await purgerCodesExpires(env);
  const existant = await env.DB.prepare("SELECT * FROM login_codes WHERE email = ?1").bind(email).first();
  const maintenant = Date.now();
  if (existant && maintenant - existant.envoye < 45000) throw new Erreur("Un code vient d'être envoyé : patientez un instant avant d'en demander un autre.");
  let demandes = 1, demandesDepuis = maintenant;
  if (existant && maintenant - existant.demandes_depuis < 3600000) { demandes = existant.demandes + 1; demandesDepuis = existant.demandes_depuis; if (demandes > 5) throw new Erreur("Trop de demandes pour cette adresse. Réessayez dans une heure."); }
  const { jour, n } = await quotaJour(env);
  if (n >= (+env.CODE_QUOTA_JOUR || 90)) throw new Erreur("Envoi de codes momentanément indisponible : réessayez un peu plus tard ou utilisez Google.");
  const code = ("000000" + (parseInt((await sha256(crypto.randomUUID() + crypto.randomUUID())).slice(0, 8), 16) % 1000000)).slice(-6);
  const sel = jetonAleatoire(8);
  await env.DB.prepare(
    "INSERT INTO login_codes (email, hash, sel, essais, envoye, demandes, demandes_depuis, exp) VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?7) " +
    "ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, sel = excluded.sel, essais = 0, envoye = excluded.envoye, demandes = excluded.demandes, demandes_depuis = excluded.demandes_depuis, exp = excluded.exp"
  ).bind(email, await sha256(sel + ":" + email + ":" + code), sel, maintenant, demandes, demandesDepuis, maintenant + 600000).run();
  await quotaIncrementer(env, jour);
  await envoyerCode(env, email, code);
  return json(200, { ok: true });
}
async function codeVerifier({ req, env, r, json }) {
  const email = cleanEmail(r.email);
  if (!email || await adminGoogleSeul(env, email)) throw new Erreur("Adresse non autorisée pour cette connexion.");
  if (!(await limiteReseau(env, req, "essai", 60))) throw new Erreur(MSG_DEBIT, 429);
  const c = await env.DB.prepare("SELECT * FROM login_codes WHERE email = ?1 AND exp > ?2").bind(email, Date.now()).first();
  if (!c) throw new Erreur("Code expiré ou inconnu : demandez-en un nouveau.");
  const code = String(r.code || "").replace(/\D/g, "");
  if (code.length !== 6) throw new Erreur("Le code comporte 6 chiffres.");
  if (c.essais >= 5) { await env.DB.prepare("DELETE FROM login_codes WHERE email = ?1").bind(email).run(); throw new Erreur("Trop d'essais : demandez un nouveau code."); }
  if (!egal(await sha256(c.sel + ":" + email + ":" + code), c.hash)) { await env.DB.prepare("UPDATE login_codes SET essais = essais + 1 WHERE email = ?1").bind(email).run(); throw new Erreur("Code incorrect."); }
  await env.DB.prepare("DELETE FROM login_codes WHERE email = ?1").bind(email).run();
  const token = await provisionner(env, email, "", false, "", estFsggb(env, email));
  return json(200, { ok: true, token, user: publicUser(await effectif(env, email)) });
}
async function moi({ env, r, json }) {
  const email = await sessionEmail(env, r.token);
  const moi = publicUser(await effectif(env, email));
  // Accès partagé par quelqu'un d'autre : la personne doit le voir en clair (qui partage, jusqu'à quand).
  try {
    const hp = await env.DB.prepare("SELECT h.expire, g.nom AS gn, u.nom AS un FROM habilitations h LEFT JOIN groupes g ON g.id = h.groupe_id LEFT JOIN unites u ON u.id = h.unite_id WHERE h.email = ?1 AND h.source = 'partage' AND (h.expire IS NULL OR h.expire > ?2)").bind(email, Date.now()).first();
    if (hp && moi) moi.partage = { par: hp.un || hp.gn || "l'équipe nationale", expire: hp.expire ? fr(hp.expire) : "" };
  } catch { /* sans incidence */ }
  return json(200, { ok: true, user: moi });
}
async function logout({ env, r, json }) {
  if (r.token) {
    const h = await sha256(String(r.token)), s = await env.DB.prepare("SELECT email FROM sessions WHERE hash = ?1").bind(h).first();
    await env.DB.prepare("DELETE FROM sessions WHERE hash = ?1").bind(h).run();
    if (s) { try { await tables(env, "app_autorisations", "app_codes", "app_jetons"); await env.DB.prepare("DELETE FROM app_jetons WHERE email = ?1").bind(s.email).run(); } catch { /* sans importance */ } }   // déconnexion du portail = déconnexion des sites branchés
  }
  return json(200, { ok: true });
}
// Serveur à serveur (Apps Script, ancienne version du portail) : « ce jeton de session est-il valide, et pour qui ? ».
// Ne renvoie que l'identité et le rôle effectif, jamais de données de la feuille.
async function sessionValider({ env, r, json }) {
  const email = await sessionEmail(env, r.token);
  const u = await effectif(env, email);
  if (!u) throw new Erreur("Compte introuvable.", 403);
  return json(200, { ok: true, user: publicUser(u) });
}
// Préférences de la personne (ex. conditions d'utilisation de ChatGDB déjà acceptées) : suivent le compte, quel que soit l'appareil ou le site.
async function prefs({ env, r, chemin, json }) {
  const email = await sessionEmail(env, r.token);
  await tables(env, "prefs");
  if (chemin === "/auth/prefs") { const { results } = await env.DB.prepare("SELECT cle, valeur FROM prefs WHERE email = ?1 LIMIT 100").bind(email).all(); return json(200, { ok: true, prefs: Object.fromEntries(results.map(x => [x.cle, x.valeur])) }); }
  const cle = String(r.cle || ""), valeur = String(r.valeur === undefined ? "" : r.valeur).slice(0, 500);
  if (!/^[a-z0-9_.-]{1,60}$/.test(cle)) throw new Erreur("Préférence inconnue.");
  await env.DB.prepare("INSERT INTO prefs (email, cle, valeur, maj) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(email, cle) DO UPDATE SET valeur = excluded.valeur, maj = excluded.maj").bind(email, cle, valeur, Date.now()).run();
  return json(200, { ok: true });
}

export const routes = {
  "/auth/cle/lier": cleLier,
  "/auth/sessions/fermer": sessionsFermer,
  "/auth/google": google,
  "/auth/code/demander": codeDemander,
  "/auth/code/verifier": codeVerifier,
  "/auth/me": moi,
  "/auth/logout": logout,
  "/auth/session/valider": sessionValider,
  "/auth/prefs": prefs,
  "/auth/prefs/ecrire": prefs
};
