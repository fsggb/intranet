// Adresses /auth/* : portée d'une personne, simulation, partage de son accès à des assistants.
import { journaliserAction } from "./journal.js";
import { verifierPreuve } from "../noyau/appareil.js";
import { Erreur, cleanEmail } from "../noyau/base.js";
import { adminDonnees, effectif, estFsggb, habilitation, nomsPortee, personneVue, porteeDonnees, publicUser } from "../noyau/comptes.js";
import { ajouterFeuille, ecrireFeuille, lireFeuilleBrut } from "../noyau/feuilles.js";
import { ROLES, dateFin, normRole, roleDeLigne } from "../noyau/roles.js";
import { sessionEmail } from "../noyau/sessions.js";

// ---------- assistants (accès chef partagé) et vue d'ensemble des comptes ----------
// Feuille « Partage aux assistants » : A date, B groupe, C unité, D mail, E nom, F prénom, G expire. Le groupe et l'unité (B, C) disent QUI partage et avec QUEL rôle :
// B et C vides = équipe nationale ; B seul (ou unité « … : Groupe ») = chef de groupe ; B et C = chef d'unité. Pas de colonnes « partagé par » ni « rôle ».
export const PLAGE_ASSISTANTS = "'Partage aux assistants'!A2:G5000";
export const fr = ms => { const d = new Date(ms); return String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + d.getUTCFullYear(); };
export const lignesAssistants = async env => (await lireFeuilleBrut(env, "", PLAGE_ASSISTANTS)).map((l, i) => ({ n: i + 2, date: String(l[0] || ""), groupe: String(l[1] || "").trim(), unite: String(l[2] || "").trim(), mail: String(l[3] || "").trim().toLowerCase(), nom: String(l[4] || "").trim(), prenom: String(l[5] || "").trim(), expire: dateFin(l[6]) })).filter(x => x.mail).map(x => ({ ...x, role: roleDeLigne(x.groupe, x.unite) }));
const PARTAGEABLES = ["chef_unite", "chef_groupe", "equipe_nationale"];
// ---- Portée de lecture des données du registre (appelé par le Worker « donnees ») ----
// Renvoie ce que la personne a le droit de voir : administrateur des données (DONNEES_ADMINS) = tout ; chef de groupe =
// son groupe ; chef d'unité = son unité ; tout autre profil = rien. Seul un administrateur peut demander « comme »
// (voir ce que verrait une autre adresse) : la portée simulée est calculée exactement comme pour la vraie personne.
async function portee({ env, r, json }) {
  const { reel, email } = await personneVue(env, r);
  const preuve = r.controle ? await verifierPreuve(env, r.token, String(r.controle.chemin || ""), String(r.controle.corps || ""), r.controle.preuve) : "absente";   // demandé par le Worker « donnees »
  return json(200, { ok: true, preuve, reel, admin_reel: adminDonnees(env, reel), ...(await porteeDonnees(env, email)), simule: !!r.comme });
}
// Profil d'une adresse, pour qu'un administrateur voie TOUT le site comme cette personne (lecture seule : le serveur
// n'accepte « comme » que sur des lectures, jamais sur une écriture). Réservé à DONNEES_ADMINS.
async function profil({ env, r, json }) {
  if (!adminDonnees(env, await sessionEmail(env, r.token))) throw new Erreur("Simulation réservée à l'administrateur.", 403);
  const email = cleanEmail(r.comme);
  let u = await effectif(env, email);
  if (!u) {
    const h = await habilitation(env, email);
    u = { email, role: h ? h.role : "adherent", name: "", google: 0, picture: "", fsggb: estFsggb(env, email) ? 1 : 0, groupe_id: h ? h.groupe_id : null, unite_id: h ? h.unite_id : null };
  }
  const noms = await nomsPortee(env, u);
  const h = await habilitation(env, email);
  return json(200, { ok: true, user: { ...publicUser(u), simule: true }, groupe_nom: noms.groupe.trim(), unite_nom: noms.unite.trim(), connu: !!(await env.DB.prepare("SELECT 1 AS x FROM users WHERE email = ?1").bind(email).first()), chef: !!h });
}
// Adresses qu'un administrateur peut simuler : les accès chef déduits de la feuille « Groupes et unités ».
async function habilites({ env, r, json }) {
  if (!adminDonnees(env, await sessionEmail(env, r.token))) throw new Erreur("Réservé à l'administrateur.", 403);
  const { results } = await env.DB.prepare("SELECT h.email, h.role, h.personne, h.source, h.expire, g.nom AS groupe, u.nom AS unite FROM habilitations h LEFT JOIN groupes g ON g.id = h.groupe_id LEFT JOIN unites u ON u.id = h.unite_id ORDER BY g.nom, u.nom, h.email").all();
  return json(200, { ok: true, habilites: results });
}
// Partage aux assistants : chaque membre partage SON propre accès professionnel avec les adresses de son choix, pour une durée facultative.
// Les personnes choisies se connectent avec leur adresse (officielle ou personnelle) et ont les mêmes droits que lui ; elles ne peuvent pas repartager.
async function assistants({ env, r, chemin, json }) {
  const reel = await sessionEmail(env, r.token), u = await effectif(env, reel);
  const role = u ? normRole(u.role) : "adherent";
  const h = await habilitation(env, reel);
  const peutPartager = (PARTAGEABLES.includes(role) || role === "admin") && !(h && h.source === "partage");
  const roleDonne = role === "admin" ? "equipe_nationale" : role;
  const { groupe: gnom, unite: unom } = role === "admin" ? { groupe: "", unite: "" } : await nomsPortee(env, u);
  const norm = t => String(t || "").trim().replace(/\s+/g, " ").toLowerCase();
  const sontLesMiens = x => role === "admin" || (norm(x.groupe) === norm(gnom) && norm(x.unite) === norm(unom));   // administrateur : toutes les lignes ; sinon même groupe et même unité que moi (colonnes B et C)   // l'administrateur partage un accès « équipe nationale » (toutes les données, sans les droits d'administration)
  if (chemin === "/auth/assistants") {
    const rows = peutPartager ? (await lignesAssistants(env).catch(() => [])).filter(sontLesMiens) : [];   // sans accès à partager : rien. Un compte sans groupe ni unité « correspondait » aux lignes nationales (groupe et unité vides).
    return json(200, { ok: true, peut: peutPartager, role, motif: peutPartager ? "" : (role === "admin" ? "Les droits d'administrateur ne se partagent pas." : h && h.source === "partage" ? "Un accès partagé ne peut pas être repartagé." : "Votre profil n'a pas d'accès à partager."), assistants: rows.map(x => ({ mail: x.mail, nom: x.nom, prenom: x.prenom, expire: x.expire, termine: !!x.expire && x.expire < Date.now(), date: x.date })) });
  }
  if (!peutPartager) throw new Erreur("Vous ne pouvez pas partager votre accès.", 403);
  const mail = cleanEmail(r.mail);
  const rows = (await lignesAssistants(env)).filter(sontLesMiens);
  if (chemin === "/auth/assistants/ajouter") {
    if (mail === reel) throw new Erreur("C'est déjà votre adresse.");
    if (rows.length >= 20) throw new Erreur("20 personnes au plus.");
    if (rows.some(x => x.mail === mail && (role !== "admin" || (!x.groupe && !x.unite)))) throw new Erreur("Cette adresse est déjà dans votre liste (retirez-la d'abord pour changer la date).");
    let fin = null; if (r.expire) { fin = dateFin(String(r.expire)); if (!fin || fin < Date.now() || fin > Date.now() + 400 * 86400000) throw new Erreur("Date de fin invalide (dans le futur, un an au plus)."); }
            try { await ajouterFeuille(env, "'Partage aux assistants'!A:G", [new Date().toLocaleDateString("fr-FR"), gnom, unom, mail, String(r.nom || "").trim().slice(0, 60), String(r.prenom || "").trim().slice(0, 60), fin ? fr(fin) : ""], [PLAGE_ASSISTANTS]); }
    catch (e) { if (e.lectureSeule) throw new Erreur("Le serveur ne peut pas écrire dans la feuille : elle doit être partagée avec lui en « Éditeur »."); throw e; }
    const ex = await env.DB.prepare("SELECT role FROM habilitations WHERE email = ?1").bind(mail).first();
    if (!ex || ROLES.indexOf(roleDonne) > ROLES.indexOf(ex.role)) await env.DB.prepare("INSERT INTO habilitations (email, role, groupe_id, unite_id, maj, expire, source) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'partage') ON CONFLICT(email) DO UPDATE SET role = excluded.role, groupe_id = excluded.groupe_id, unite_id = excluded.unite_id, maj = excluded.maj, expire = excluded.expire, source = 'partage'").bind(mail, roleDonne, u.groupe_id || null, roleDonne === "chef_unite" ? (u.unite_id || null) : null, Date.now(), fin).run();
    await journaliserAction(env, reel, "partage+", { mail, jusqu_au: fin ? fr(fin) : "sans limite" });
    return json(200, { ok: true });
  }
  const ligne = rows.find(x => x.mail === mail); if (!ligne) throw new Erreur("Cette personne n'est pas dans votre liste.", 404);
  await ecrireFeuille(env, [{ range: "'Partage aux assistants'!A" + ligne.n + ":G" + ligne.n, values: [["", "", "", "", "", "", ""]] }], [PLAGE_ASSISTANTS]);
  await env.DB.prepare("DELETE FROM habilitations WHERE email = ?1 AND source = 'partage'").bind(mail).run();
  await journaliserAction(env, reel, "partage-", { mail });
  return json(200, { ok: true });
}

export const routes = {
  "/auth/portee": portee,
  "/auth/profil": profil,
  "/auth/habilites": habilites,
  "/auth/assistants": assistants,
  "/auth/assistants/ajouter": assistants,
  "/auth/assistants/retirer": assistants
};
