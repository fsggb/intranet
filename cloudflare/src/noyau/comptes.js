// Noyau du serveur : les personnes. Compte, rôle effectif (compte + feuille « Groupes et unités »), portée (groupe, unité).
import { Erreur, cleanEmail, liste } from "./base.js";
import { ROLES, normRole } from "./roles.js";
import { sessionEmail } from "./sessions.js";

export function estFsggb(env, email) { return new RegExp("^[^@\\s+]+@" + (env.GOOGLE_DOMAINE || "fsggb.fr").replace(/\./g, "\\.") + "$").test(String(email || "")); }
export function adminProtege(env, email) { return email === env.ADMIN_EMAIL || liste(env.ADMIN_GOOGLE).includes(email); }
export async function portee(env, email) { return (await env.DB.prepare("SELECT groupe_id, unite_id FROM portees WHERE email = ?1").bind(email).first()) || { groupe_id: null, unite_id: null }; }
export async function getUser(env, email) {
  const u = await env.DB.prepare("SELECT * FROM users WHERE email = ?1").bind(email).first();
  if (u) { const p = await portee(env, email); return { ...u, groupe_id: p.groupe_id, unite_id: p.unite_id }; }
  if (email === env.ADMIN_EMAIL) {
    await env.DB.prepare("INSERT OR IGNORE INTO users (email, role, name, google, fsggb, created) VALUES (?1, 'admin', '', 0, 1, ?2)").bind(email, Date.now()).run();
    return { email, role: "admin", name: "", google: 0, fsggb: 1, created: Date.now(), groupe_id: null, unite_id: null };
  }
  return null;
}
export async function saveUser(env, email, base) {
  const role = adminProtege(env, email) ? "admin" : normRole(base.role);
  await env.DB.prepare(
    "INSERT INTO users (email, role, name, google, picture, fsggb, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) " +
    "ON CONFLICT(email) DO UPDATE SET role = excluded.role, name = excluded.name, google = excluded.google, picture = excluded.picture, fsggb = excluded.fsggb"
  ).bind(email, role, base.name || "", base.google ? 1 : 0, base.picture || "", base.fsggb ? 1 : 0, base.created || Date.now()).run();
}
// Accès donné par la feuille (« Groupes et unités », « Partage aux assistants ») et encore valable, ou null.
export const habilitation = (env, email) => env.DB.prepare("SELECT role, groupe_id, unite_id, source, expire FROM habilitations WHERE email = ?1 AND (expire IS NULL OR expire > ?2)").bind(email, Date.now()).first();
// Noms du groupe et de l'unité d'une personne ("" si aucun).
export async function nomsPortee(env, u) {
  const nom = async (table, id) => ((id && await env.DB.prepare("SELECT nom FROM " + table + " WHERE id = ?1").bind(id).first()) || { nom: "" }).nom;
  const [groupe, unite] = await Promise.all([nom("groupes", u && u.groupe_id), nom("unites", u && u.unite_id)]);
  return { groupe, unite };
}
// Accès chef fondé sur l'adresse de connexion : la table « habilitations » (remplie à chaque synchronisation de la feuille
// « Groupes et unités » par le Worker donnees) donne le rôle et la portée d'une adresse. Valeur CALCULÉE à la volée, jamais
// recopiée dans « users » : retirer l'adresse de la feuille retire l'accès. Ne diminue jamais un rôle plus élevé.
export async function effectif(env, email) {
  const u = await getUser(env, email);
  if (!u || adminProtege(env, email)) return u;
  // Une adresse listée dans la feuille (chef, adresse personnelle d'un chef, assistant) a l'accès prévu, même si ce n'est pas une adresse @fsggb.fr :
  // la connexion (Google ou code reçu par e-mail) prouve qu'elle appartient bien à la personne.
  const h = await habilitation(env, email);
  if (!h || ROLES.indexOf(h.role) <= ROLES.indexOf(normRole(u.role))) return u;
  return { ...u, role: h.role, groupe_id: u.groupe_id || h.groupe_id, unite_id: u.unite_id || h.unite_id, fsggb: 1 };
}
// fsggb : compte @fsggb.fr (Google Workspace de la fédération, ou code e-mail) ; false pour un compte Google
// personnel externe (ACCÈS MEMBRE ouvert à tous, voir /auth/google) — réserve les applications « protege » aux
// membres réels de la fédération, pas à quiconque possède un compte Google.
// Nom à afficher : celui du compte (Google, feuille), sinon déduit de l'adresse « prenom.nom@ » (Jean Dupont).
export function nomAffichable(u) {
  if (u && u.name) return String(u.name);
  const loc = String((u && u.email) || "").split("@")[0].replace(/\+.*/, "");
  if (!/^[a-zà-ÿ]+([._-][a-zà-ÿ]+)+$/i.test(loc)) return "";
  return loc.split(/[._-]+/).map(x => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()).join(" ");
}
export function publicUser(u) { return { email: u.email, role: normRole(u.role), name: nomAffichable(u), google: !!u.google, picture: u.picture || "", fsggb: u.fsggb === undefined ? true : !!u.fsggb, groupe_id: u.groupe_id || null, unite_id: u.unite_id || null }; }
// ---------- portée d'un compte : quel groupe/quelle unité voit-il (préparation des futures données sensibles) ----------
// équipe nationale et admin voient tout ; chef_groupe voit tout son groupe (toutes ses unités) ; chef_unite ne voit
// que la sienne ; adhérent/parent ne voient que leur propre groupe/unité (jamais ceux des autres).
export const VOIT_TOUT = new Set(["equipe_nationale", "admin"]);
// « Voir le groupe » = voir l'ensemble du groupe (toutes ses unités) : seuls le chef de groupe (sur le sien) et
// l'équipe nationale/admin (sur tous) ont cette vue d'ensemble. Un chef d'unité, un parent ou un adhérent ne
// voient JAMAIS le groupe en général, seulement leur propre unité (peutVoirUnite ci-dessous).
export function peutVoirGroupe(user, groupeId) {
  if (!groupeId) return false;
  const r = normRole(user.role);
  if (VOIT_TOUT.has(r)) return true;
  return r === "chef_groupe" && user.groupe_id === groupeId;
}
export function peutVoirUnite(user, groupeId, uniteId) {
  if (!groupeId || !uniteId) return false;
  const r = normRole(user.role);
  if (VOIT_TOUT.has(r)) return true;
  if (r === "chef_groupe") return user.groupe_id === groupeId;   // voit toutes les unités de son groupe
  if (r === "chef_unite" || r === "parent" || r === "adherent") return user.groupe_id === groupeId && user.unite_id === uniteId;
  return false;
}
export async function adminGoogleSeul(env, email) { const u = await getUser(env, email); return adminProtege(env, email) || (!!u && u.role === "admin"); }
// Adresses autorisées à ouvrir les données sensibles (var DONNEES_ADMINS, séparées par des virgules ; par défaut ADMIN_EMAIL seul).
export const adminDonnees = (env, email) => liste(String(env.DONNEES_ADMINS || env.ADMIN_EMAIL || "").toLowerCase()).includes(String(email || "").toLowerCase());
// Portée de lecture des données : { acces: "tout" | "groupe" | "unite" | "aucun", email, role, gk, uk, groupe, unite }.
// gk / uk = identifiants (slug) du groupe et de l'unité, comparés aux colonnes gk / uk du miroir (jamais aux noms bruts).
export async function porteeDonnees(env, email) {
  const base = { email, acces: "aucun", role: "adherent", gk: null, uk: null, groupe: "", unite: "" };
  if (adminDonnees(env, email)) return { ...base, acces: "tout", role: "admin" };
  let u = await effectif(env, email);
  if (!u) {   // adresse jamais connectée (simulation) : l'habilitation seule définit la portée
    const h = await habilitation(env, email);
    if (!h) return base;
    u = { email, role: h.role, groupe_id: h.groupe_id, unite_id: h.unite_id };
  }
  const role = normRole(u.role);
  const noms = await nomsPortee(env, u);
  const r = { ...base, role, gk: u.groupe_id || null, uk: u.unite_id && u.groupe_id ? u.unite_id.slice(u.groupe_id.length + 1) : null, groupe: noms.groupe, unite: noms.unite };
  if (role === "chef_groupe" && r.gk) return { ...r, acces: "groupe" };
  if (role === "chef_unite" && r.gk && r.uk) return { ...r, acces: "unite" };
  return r;   // adhérent, parent, équipe nationale… : aucune donnée de personnes
}
// Profil d'une adresse pour décider de ce qu'elle voit (administrateur qui simule : adresse jamais connectée acceptée si habilitée).
export async function profilVue(env, email) {
  let u = await effectif(env, email);
  if (!u) { const h = await habilitation(env, email); u = h ? { email, role: h.role, groupe_id: h.groupe_id, unite_id: h.unite_id, fsggb: 1 } : { email, role: "adherent", fsggb: estFsggb(env, email) ? 1 : 0 }; }
  return { role: normRole(u.role), membre: u.fsggb === undefined ? true : !!u.fsggb, groupe_id: u.groupe_id || null, unite_id: u.unite_id || null };
}
// Personne dont on calcule la vue : celle qui est connectée, ou (administrateur des données seulement) l'adresse qu'elle simule.
export async function personneVue(env, r) {
  const reel = await sessionEmail(env, r.token);
  if (r.comme && !adminDonnees(env, reel)) throw new Erreur("Simulation réservée à l'administrateur.", 403);
  return { reel, email: r.comme ? cleanEmail(r.comme) : reel };
}
// Identité courte utilisée par ChatGDB et l'Aide : e adresse, f membre de la fédération, r rôle, n nom.
export async function quiEstCe(env, token, emailForce) {
  const email = emailForce || await sessionEmail(env, token), u = await effectif(env, email), role = normRole(u.role);
  return { e: email, f: !!u.fsggb || role !== "adherent" && role !== "parent", r: role, n: nomAffichable({ ...u, email }), groupe_id: u.groupe_id, unite_id: u.unite_id };
}
