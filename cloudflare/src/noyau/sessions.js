// Noyau du serveur : les sessions du portail (table « sessions » ; seule l'empreinte du jeton est gardée).
import { Erreur, jetonAleatoire, sha256 } from "./base.js";
import { adminProtege, getUser, saveUser } from "./comptes.js";
import { normRole } from "./roles.js";
import { tables } from "./tables.js";

export async function nouvelleSession(env, email) {
  const token = jetonAleatoire();
  const h = await sha256(token), u = await getUser(env, email);
  // Un administrateur reste connecté 12 h seulement : un jeton volé ne sert pas longtemps (les autres : SESSION_JOURS, 14 par défaut).
  const duree = (u && normRole(u.role) === "admin") || adminProtege(env, email) ? 12 * 36e5 : (+env.SESSION_JOURS || 14) * 864e5;
  await env.DB.prepare("INSERT INTO sessions (hash, email, exp, created) VALUES (?1, ?2, ?3, ?4)").bind(h, email, Date.now() + duree, Date.now()).run();
  return token;
}
export async function sessionEmail(env, token) {
  if (!token) throw new Erreur("Session expirée : reconnectez-vous.", 401);
  const h = await sha256(String(token));
  const s = await env.DB.prepare("SELECT * FROM sessions WHERE hash = ?1").bind(h).first();
  if (!s || s.exp < Date.now()) { if (s) await env.DB.prepare("DELETE FROM sessions WHERE hash = ?1").bind(h).run(); throw new Erreur("Session expirée : reconnectez-vous.", 401); }
  // Compte existant = session valide, qu'il soit @fsggb.fr ou un compte Google externe (ACCÈS MEMBRE) : le
  // domaine ne conditionne plus la validité de la session, seulement l'accès aux applications « protege »
  // (filtré côté client avec Hub.estFederation, à partir de user.fsggb renvoyé par publicUser).
  if (!(await getUser(env, s.email))) throw new Erreur("Session expirée : reconnectez-vous.", 401);
  return s.email;
}
export async function fermerSessions(env, email, sauf) {
  const x = await env.DB.prepare("DELETE FROM sessions WHERE email = ?1 AND hash <> ?2").bind(email, sauf || "").run();
  try { await tables(env, "app_autorisations", "app_codes", "app_jetons"); await env.DB.prepare("DELETE FROM app_jetons WHERE email = ?1").bind(email).run(); } catch { /* sans importance */ }
  return x.meta && x.meta.changes || 0;
}
export async function requireAdmin(env, token) {
  const email = await sessionEmail(env, token);
  const u = await getUser(env, email);
  if (!u || u.role !== "admin") throw new Erreur("Réservé à l'administrateur.", 403);
  return email;
}
// Ouvre le compte au premier passage (adresse déjà prouvée par Google ou par le code) puis ouvre une session.
export async function provisionner(env, email, nom, google, photo, fsggb) {
  const u = await getUser(env, email);
  if (!u) await saveUser(env, email, { role: "adherent", created: Date.now(), name: nom || "", google: !!google, picture: photo || "", fsggb: fsggb !== false });
  else if ((google && !u.google) || (!u.name && nom) || (photo && photo !== u.picture))
    await saveUser(env, email, { role: u.role, created: u.created, name: u.name || nom || "", google: !!u.google || !!google, picture: photo || u.picture || "", fsggb: u.fsggb === undefined ? fsggb !== false : !!u.fsggb });
  return nouvelleSession(env, email);
}
