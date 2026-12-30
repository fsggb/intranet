// Adresses /auth/* : administration des comptes, des groupes et des droits.
import { journaliserAction } from "./journal.js";
import { fr, lignesAssistants } from "./partage.js";
import { Erreur, cleanEmail, sha256, slug } from "../noyau/base.js";
import { adminProtege, getUser, porteeDonnees, saveUser } from "../noyau/comptes.js";
import { PLAGE_OUTILS, lireFeuille, lireFeuilleBrut } from "../noyau/feuilles.js";
import { ROLES, normRole } from "../noyau/roles.js";
import { fermerSessions, requireAdmin, sessionEmail } from "../noyau/sessions.js";
import { tables } from "../noyau/tables.js";
import { RUBRIQUES, regleVisible } from "../noyau/visibilite.js";

// Administrateur : ferme toutes les sessions d'une personne (téléphone perdu, départ, doute).
async function adminDeconnecter({ env, r, json }) {
  const admin = await requireAdmin(env, r.token), email = cleanEmail(r.email), n = await fermerSessions(env, email, admin === email ? await sha256(String(r.token)) : "");
  await journaliserAction(env, admin, "deconnexion", { mail: email, sessions: n });
  return json(200, { ok: true, n });
}
// Administration : tous les comptes de la fédération (feuille + comptes ouverts) et, pour chacun, ce à quoi il a droit.
// Vue « Accès de la fédération » : exactement la feuille « Groupes et unités » (une ligne = une personne, avec ses adresses officielle et personnelle),
// rangée par groupe puis unité ; les accès partagés apparaissent sous la personne qui les a donnés ; les comptes hors feuille (administrateurs…) à part.
// Synthèse des droits pour l'administrateur : pour chaque profil (visiteur, membre, chef d'unité…), ce qu'il voit — pages, rubriques de
// documentation, outils, données d'inscription. Calculée à partir des mêmes règles que le reste du site (feuille Outils, feuille Menu, rubriques).
async function adminDroits({ env, r, json }) {
  await requireAdmin(env, r.token);
  // Profils : visiteur (sans compte), externe (compte non @fsggb.fr), puis les rôles de la fédération.
  const PROFILS = [
    { id: "visiteur", nom: "Visiteur", note: "sans compte" }, { id: "externe", nom: "Compte externe", note: "adresse hors fédération" },
    { id: "adherent", nom: "Adhérent", note: "adresse @fsggb.fr" }, { id: "chef_unite", nom: "Chef d’unité" }, { id: "chef_groupe", nom: "Chef de groupe" },
    { id: "equipe_nationale", nom: "Équipe nationale" }, { id: "admin", nom: "Administrateur" }
  ];
  const rang = id => id === "visiteur" || id === "externe" ? -1 : ROLES.indexOf(id);   // rang dans ROLES ; -1 : pas membre de la fédération
  const membre = id => id !== "visiteur" && id !== "externe";
  const atLeast = (id, r) => membre(id) && rang(id) >= ROLES.indexOf(r);
  // Valeur de cellule : "oui" | "non" | "selon" (selon le groupe ou l'unité de la personne)
  const ligne = (groupe, nom, detail, f) => ({ groupe, nom, detail: detail || "", acces: PROFILS.map(pr => f(pr.id)) });
  const lignes = [];
  // Pages
  lignes.push(ligne("Pages", "Accueil", "", () => "oui"), ligne("Pages", "Outils", "Selon la visibilité de chaque outil (ci-dessous)", () => "oui"),
    ligne("Pages", "Documentation", "Rubriques selon le profil (ci-dessous)", id => membre(id) ? "oui" : "non"),
    ligne("Pages", "Inscriptions", "Fiches des jeunes : dans la limite du groupe ou de l’unité", id => id === "admin" ? "oui" : id === "chef_unite" || id === "chef_groupe" ? "selon" : "non"),
    ligne("Pages", "Partage aux assistants", "Donner un accès limité dans le temps", id => atLeast(id, "chef_unite") ? "oui" : "non"),
    ligne("Pages", "ChatGDB (assistant IA)", "", id => atLeast(id, "chef_unite") ? "oui" : "non"),
    ligne("Pages", "Administration", "Accès, données, simulation, historique", id => id === "admin" ? "oui" : "non"),
    ligne("Pages", "Modifier l’interface (mode édition)", "Ordinateur seulement", id => id === "admin" ? "oui" : "non"));
  // Données d'inscription (ce que voit chacun)
  lignes.push(ligne("Données d’inscription", "Mineurs, majeurs, camps, cotisations", "Chef d’unité : son unité · chef de groupe : son groupe · administrateur : tout · équipe nationale : rien", id => id === "admin" ? "oui" : id === "chef_unite" || id === "chef_groupe" ? "selon" : "non"));
  // Rubriques de documentation (feuille Menu + règles de chaque rubrique)
  const menu = await lireFeuille(env, "", "Menu!A2:E100").catch(() => []);
  const audience = v => { const k = slug(v || "all") || "all"; return k === "all" ? "adherent" : k === "equipe-nationale" ? "equipe_nationale" : "admin"; };
  const vus = new Set();
  menu.filter(l => l[0] === "Documentation" && l[1]).forEach(l => {
    const nom = String(l[1]).trim(); if (vus.has(nom)) return; vus.add(nom);
    const def = RUBRIQUES[nom], min1 = audience(l[4]), min2 = def ? def.min : "adherent";
    const min = ROLES.indexOf(min1) > ROLES.indexOf(min2) ? min1 : min2;
    lignes.push(ligne("Documentation", nom, min === "adherent" ? "Tous les membres" : "À partir de : " + min.replace("_", " "), id => atLeast(id, min) ? "oui" : "non"));
  });
  // La page Documentation n'est « oui » que si au moins une rubrique est ouverte au profil ; sinon « selon » (documents partagés individuellement).
  const doc = lignes.find(l => l.groupe === "Pages" && l.nom === "Documentation");
  if (doc) doc.acces = doc.acces.map((a, i) => a === "oui" && !lignes.some(l => l.groupe === "Documentation" && l.acces[i] === "oui") ? "selon" : a);
  // Outils (feuille Outils) : visibilité « Public », « All », « Equipe nationale », « Chefs », ou noms de groupes/unités
  const outils = await lireFeuille(env, "", PLAGE_OUTILS).catch(() => []);
  outils.filter(l => String(l[0] || "").trim() && String(l[7] || "").trim() === "").forEach(l => {
    const vals = String(l[4] || "").split(/[,;]/).map(x => slug(x.trim())).filter(Boolean);
    const f = id => {
      if (id === "admin") return "oui";
      let r = "non";
      for (const k of vals) {
        if (k === "public") return "oui";
        if (k === "all" && id !== "visiteur") return "oui";
        if (k === "equipe-nationale" && atLeast(id, "equipe_nationale")) return "oui";
        if (k === "chefs" && atLeast(id, "chef_unite")) return "oui";
        if (k === "chefs-de-groupe" && atLeast(id, "chef_groupe")) return "oui";
        if (!["public", "all", "equipe-nationale", "chefs", "chefs-de-groupe", "admin"].includes(k) /* « vendeurs » compris : selon la personne */ && membre(id)) r = "selon";   // un groupe ou une unité précise
      }
      return r;
    };
    lignes.push(ligne("Outils", String(l[0]).trim(), "Visibilité dans la feuille : " + (String(l[4] || "").trim() || "(vide : personne)"), f));
  });
  // Effectifs par profil (comptes ouverts)
  const { results } = await env.DB.prepare("SELECT role, fsggb, COUNT(*) AS n FROM users GROUP BY role, fsggb").all();
  const eff = {}; for (const r of results) { const id = r.fsggb ? normRole(r.role) : "externe"; eff[id] = (eff[id] || 0) + r.n; }
  return json(200, { ok: true, profils: PROFILS.map(pr => ({ ...pr, comptes: eff[pr.id] || 0 })), lignes });
}
async function adminArbre({ env, r, json }) {
  await requireAdmin(env, r.token);
  const brut = await lireFeuilleBrut(env, "", "'Groupes et unités'!A1:L3000"), ent = (brut[0] || []).map(x => String(x || "").trim());
  const ix = n => ent.indexOf(n), iG = ix("Groupe"), iU = ix("Unité"), iM = ix("Mail"), iP = ix("Mail perso"), iA = ix("Mail (l ancien)"), iN = ix("Nom"), iPr = ix("Prénom");
  const users = new Map((await env.DB.prepare("SELECT email, role, name, google, created FROM users").all()).results.map(u => [u.email, u]));
  let ass = []; try { ass = await lignesAssistants(env); } catch {}
  const mailOk = m => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m) ? m : "";
  const groupes = new Map(), dansFeuille = new Set(), parMail = new Map();
  for (let i = 1; i < brut.length; i++) {
    const l = brut[i] || [], g = String(l[iG] || "").trim(), u = String(l[iU] || "").trim();
    const mails = [[iM, "officielle"], [iP, "personnelle"], [iA, "ancienne"]].map(([k, t]) => [k >= 0 ? mailOk(String(l[k] || "").trim().toLowerCase()) : "", t]).filter(x => x[0]);
    if (!g || !u || !mails.length) continue;
    const chefGroupe = /:\s*groupe$/i.test(u), roleFeuille = chefGroupe ? "chef_groupe" : "chef_unite";
    const personne = { nom: [iPr >= 0 ? l[iPr] : "", iN >= 0 ? l[iN] : ""].map(x => String(x || "").trim()).filter(Boolean).join(" "), role: roleFeuille, groupe: g, unite: u, mails: mails.map(([a, t]) => ({ a, t, connu: users.has(a) })), partages: [] };
    for (const m of mails) { dansFeuille.add(m[0]); parMail.set(m[0], personne); const us = users.get(m[0]); if (us && ROLES.indexOf(normRole(us.role)) > ROLES.indexOf(personne.role)) personne.role = normRole(us.role); }
    if (!groupes.has(g)) groupes.set(g, new Map()); const gu = groupes.get(g); if (!gu.has(u)) gu.set(u, []); gu.get(u).push(personne);
  }
  const hors = new Map();
  for (const x of ass) {
    if (x.expire && x.expire < Date.now()) continue;
    const nm = t => String(t || "").trim().replace(/\s+/g, " ").toLowerCase(), parent = [...new Set(parMail.values())].find(e => nm(e.groupe) === nm(x.groupe) && nm(e.unite) === nm(x.unite) && ["chef_unite", "chef_groupe", "equipe_nationale"].includes(normRole(e.role))), part = { a: x.mail, nom: (x.prenom + " " + x.nom).trim(), expire: x.expire, connu: users.has(x.mail) };
    if (parent) parent.partages.push(part); else hors.set(x.mail, { nom: part.nom, role: x.role || "chef_unite", mails: [{ a: x.mail, t: "partagée par " + (x.unite || x.groupe || "l'équipe nationale"), connu: part.connu }], partages: [] });
  }
  for (const [e, u] of users) if (!dansFeuille.has(e) && !hors.has(e) && ROLES.indexOf(normRole(u.role)) > 0 && !ass.some(x => x.mail === e)) hors.set(e, { nom: u.name || "", role: normRole(u.role), mails: [{ a: e, t: "compte", connu: true }], partages: [] });
  const sortie = [...groupes].sort((a, b) => a[0].localeCompare(b[0], "fr")).map(([g, us]) => ({ nom: g, unites: [...us].sort((a, b) => /:\s*groupe$/i.test(b[0]) - /:\s*groupe$/i.test(a[0]) || a[0].localeCompare(b[0], "fr")).map(([u, ps]) => ({ nom: u, personnes: ps.sort((a, b) => ROLES.indexOf(b.role) - ROLES.indexOf(a.role) || a.nom.localeCompare(b.nom, "fr")) })) }));
  return json(200, { ok: true, groupes: sortie, hors: [...hors.values()].sort((a, b) => ROLES.indexOf(b.role) - ROLES.indexOf(a.role)) });
}
async function adminComptes({ env, r, chemin, json }) {
  await requireAdmin(env, r.token);
  const habs = (await env.DB.prepare("SELECT h.email, h.role, h.personne, h.source, g.nom AS groupe, u.nom AS unite FROM habilitations h LEFT JOIN groupes g ON g.id = h.groupe_id LEFT JOIN unites u ON u.id = h.unite_id").all()).results;
  const users = (await env.DB.prepare("SELECT email, role, name, google, fsggb, created FROM users").all()).results;
  let ass = []; try { ass = await lignesAssistants(env); } catch {}
  const parMail = new Map();
  for (const h of habs) parMail.set(h.email, { email: h.email, role: h.role, personne: h.personne || "", groupe: h.groupe || "", unite: h.unite || "", origine: h.source === "partage" ? "" : "Feuille « Groupes et unités »" });
  for (const x of ass) { if (x.expire && x.expire < Date.now()) continue; const e = parMail.get(x.mail) || { email: x.mail, role: x.role || "chef_unite", groupe: x.groupe, unite: x.unite, origine: "" }; e.origine = (e.origine ? e.origine + " + " : "") + "Accès partagé par " + (x.unite || x.groupe || "l'équipe nationale") + (x.expire ? " (jusqu'au " + fr(x.expire) + ")" : ""); e.assistant = true; parMail.set(x.mail, e); }
  for (const u of users) { const e = parMail.get(u.email) || { email: u.email, role: u.role, groupe: "", unite: "", origine: "Compte ouvert (aucun accès particulier)" }; if (ROLES.indexOf(normRole(u.role)) > ROLES.indexOf(normRole(e.role))) { e.role = u.role; e.origine = (e.origine && !/aucun accès/.test(e.origine) ? e.origine + " + " : "") + "Rôle donné par l'administrateur"; } e.nom = u.name || ""; e.connu = true; e.google = !!u.google; e.membre = !!u.fsggb; e.cree = u.created; parMail.set(u.email, e); }
  for (const e of parMail.values()) e.role = normRole(e.role);
  if (chemin === "/auth/admin/comptes") {
    // Une personne = une ligne, même si elle a une adresse officielle et une personnelle (regroupées d'après la ligne de la feuille).
    const personnes = new Map();
    for (const e of [...parMail.values()].sort((a, b) => (/@fsggb\.fr$/.test(b.email) ? 1 : 0) - (/@fsggb\.fr$/.test(a.email) ? 1 : 0) || a.email.localeCompare(b.email))) {
      const cle = e.personne || "seul|" + e.email, p0 = personnes.get(cle);
      if (!p0) personnes.set(cle, { ...e, adresses: [e.email] }); else { p0.adresses.push(e.email); if (ROLES.indexOf(normRole(e.role)) > ROLES.indexOf(normRole(p0.role))) p0.role = e.role; p0.connu = p0.connu || e.connu; }
    }
    const comptes = [...personnes.values()].sort((a, b) => a.email.localeCompare(b.email)).slice(0, 3000);
    const stats = { total: comptes.length, parRole: {}, ouverts: comptes.filter(c => c.connu).length, partages: ass.filter(x => !(x.expire && x.expire < Date.now())).length };
    for (const c of comptes) stats.parRole[normRole(c.role)] = (stats.parRole[normRole(c.role)] || 0) + 1;
    return json(200, { ok: true, comptes, stats });
  }
  const email = cleanEmail(r.email), c = parMail.get(email); if (!c) throw new Erreur("Compte introuvable.", 404);
  const rang = ROLES.indexOf(c.role), p = await porteeDonnees(env, email);
  const documentation = Object.entries(RUBRIQUES).filter(([, d]) => rang >= ROLES.indexOf(d.min)).map(([n]) => n);
  const membre = c.membre !== false;
  // Même règle que la page Outils elle-même (noyau/visibilite.js), avec le groupe et l'unité affichés pour ce compte.
  const g = await env.DB.prepare("SELECT id FROM groupes WHERE nom = ?1").bind(c.groupe).first(), un = await env.DB.prepare("SELECT id FROM unites WHERE nom = ?1 AND groupe_id = ?2").bind(c.unite, g ? g.id : "").first();
  const visibleOutil = await regleVisible(env, { email: c.email, role: c.role, fsggb: membre, groupe_id: g && g.id, unite_id: un && un.id }, false);
  let outils = []; try { outils = (await lireFeuille(env, "", PLAGE_OUTILS)).filter(l => l[0] && visibleOutil(l[4]) && !/^(1|oui|x|true)$/i.test(String(l[7] || "").trim())).map(l => String(l[0]).trim()); } catch {}
  const assistants = ass.filter(x => x.groupe === (c.groupe || "") && x.unite === (c.unite || "") && !(x.expire && x.expire < Date.now())).map(x => ({ mail: x.mail, nom: (x.prenom + " " + x.nom).trim() + (x.expire ? " (jusqu'au " + fr(x.expire) + ")" : "") }));
  c.adresses = c.personne ? [...parMail.values()].filter(x => x.personne === c.personne).map(x => x.email) : [c.email];
  return json(200, { ok: true, compte: c, acces: { donnees: p.acces === "tout" ? "Toutes les inscriptions" : p.acces === "groupe" ? "Les inscriptions de son groupe (" + p.groupe + ")" : p.acces === "unite" ? "Les inscriptions de son unité (" + p.unite + ", " + p.groupe + ")" : "Aucune donnée de personnes", documentation, outils, assistants } });
}
async function journal({ env, r, json }) {
  await requireAdmin(env, r.token);
  await tables(env, "actions");
  const { results } = await env.DB.prepare("SELECT ts, email, type, detail FROM actions ORDER BY id DESC LIMIT 300").all();
  return json(200, { ok: true, actions: results });
}
async function adminList({ env, r, json }) {
  await requireAdmin(env, r.token);
  const { results } = await env.DB.prepare("SELECT u.email, u.role, u.created, u.google, p.groupe_id, p.unite_id FROM users u LEFT JOIN portees p ON p.email = u.email ORDER BY u.email").all();
  return json(200, { ok: true, users: results.map(u => ({ email: u.email, role: normRole(u.role), created: u.created, google: !!u.google, groupe_id: u.groupe_id || null, unite_id: u.unite_id || null })) });
}
async function adminGroupes({ env, r, json }) {
  await requireAdmin(env, r.token);
  const g = (await env.DB.prepare("SELECT id, nom FROM groupes ORDER BY nom").all()).results;
  const u = (await env.DB.prepare("SELECT id, groupe_id, nom FROM unites ORDER BY nom").all()).results;
  return json(200, { ok: true, groupes: g, unites: u });
}
async function adminGroupeCreer({ env, r, json }) {
  await requireAdmin(env, r.token);
  const id = slug(r.nom); if (!id) throw new Erreur("Nom de groupe invalide.");
  const nom = String(r.nom).slice(0, 100);
  // Deux noms proches (« A B » et « a-b ») donnent le même identifiant : sans ce contrôle, créer le second
  // renommerait silencieusement le premier groupe (ON CONFLICT ci-dessous), en perdant son vrai nom.
  const existant = await env.DB.prepare("SELECT nom FROM groupes WHERE id = ?1").bind(id).first();
  if (existant && existant.nom !== nom) throw new Erreur("Un autre groupe (« " + existant.nom + " ») correspond déjà à cet identifiant : choisissez un nom moins proche.");
  await env.DB.prepare("INSERT INTO groupes (id, nom) VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom").bind(id, nom).run();
  return json(200, { ok: true, id });
}
async function adminUniteCreer({ env, r, json }) {
  await requireAdmin(env, r.token);
  const groupeId = String(r.groupe_id || ""); if (!(await env.DB.prepare("SELECT 1 FROM groupes WHERE id = ?1").bind(groupeId).first())) throw new Erreur("Groupe inconnu.");
  if (!slug(r.nom)) throw new Erreur("Nom d'unité invalide.");
  const id = groupeId + "-" + slug(r.nom), nom = String(r.nom).slice(0, 100);
  const existante = await env.DB.prepare("SELECT nom FROM unites WHERE id = ?1").bind(id).first();
  if (existante && existante.nom !== nom) throw new Erreur("Une autre unité (« " + existante.nom + " ») correspond déjà à cet identifiant : choisissez un nom moins proche.");
  await env.DB.prepare("INSERT INTO unites (id, groupe_id, nom) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom").bind(id, groupeId, nom).run();
  return json(200, { ok: true, id });
}
async function adminScope({ env, r, json }) {
  await requireAdmin(env, r.token);
  const email = cleanEmail(r.email), u = await getUser(env, email);
  if (!u) throw new Erreur("Compte introuvable.");
  const groupeId = r.groupe_id ? String(r.groupe_id) : null, uniteId = r.unite_id ? String(r.unite_id) : null;
  if (groupeId && !(await env.DB.prepare("SELECT 1 FROM groupes WHERE id = ?1").bind(groupeId).first())) throw new Erreur("Groupe inconnu.");
  if (uniteId) {
    const un = await env.DB.prepare("SELECT groupe_id FROM unites WHERE id = ?1").bind(uniteId).first();
    if (!un) throw new Erreur("Unité inconnue.");
    if (!groupeId || un.groupe_id !== groupeId) throw new Erreur("Cette unité n'appartient pas au groupe indiqué.");
  }
  if (normRole(u.role) === "chef_unite" && (!groupeId || !uniteId)) throw new Erreur("Un chef d'unité doit avoir un groupe ET une unité.");
  if (normRole(u.role) === "chef_groupe" && !groupeId) throw new Erreur("Un chef de groupe doit avoir un groupe.");
  await env.DB.prepare("INSERT INTO portees (email, groupe_id, unite_id) VALUES (?1, ?2, ?3) ON CONFLICT(email) DO UPDATE SET groupe_id = excluded.groupe_id, unite_id = excluded.unite_id")
    .bind(email, groupeId, uniteId).run();
  return json(200, { ok: true });
}
async function adminRole({ env, r, json }) {
  await requireAdmin(env, r.token);
  const email = cleanEmail(r.email), u = await getUser(env, email);
  if (!u) throw new Erreur("Compte introuvable.");
  if (!ROLES.includes(r.role)) throw new Erreur("Rôle inconnu.");
  if (adminProtege(env, email) && r.role !== "admin") throw new Erreur("Ce compte administrateur garde son rôle.");
  // Un compte Google externe (fsggb=false, ACCÈS MEMBRE ouvert à tous) ne peut pas devenir chef/équipe
  // nationale/admin : ces rôles supposent un vrai compte @fsggb.fr de la fédération.
  if (!u.fsggb && r.role !== "adherent" && r.role !== "parent") throw new Erreur("Ce compte n'est pas un compte @fsggb.fr : il ne peut pas recevoir ce rôle.");
  await saveUser(env, email, { role: r.role, created: u.created, name: u.name, google: u.google, picture: u.picture, fsggb: u.fsggb });
  await journaliserAction(env, await sessionEmail(env, r.token), "role", { mail: email, avant: u.role, apres: r.role });
  return json(200, { ok: true });
}
async function adminDelete({ env, r, json }) {
  await requireAdmin(env, r.token);
  const email = cleanEmail(r.email);
  if (adminProtege(env, email)) throw new Erreur("Un compte administrateur ne peut pas être supprimé.");
  await fermerSessions(env, email, "");
  await env.DB.prepare("DELETE FROM portees WHERE email = ?1").bind(email).run();
  await env.DB.prepare("DELETE FROM users WHERE email = ?1").bind(email).run();
  return json(200, { ok: true });
}

export const routes = {
  "/auth/admin/deconnecter": adminDeconnecter,
  "/auth/admin/droits": adminDroits,
  "/auth/admin/arbre": adminArbre,
  "/auth/admin/comptes": adminComptes,
  "/auth/admin/compte": adminComptes,
  "/auth/journal": journal,
  "/auth/admin/list": adminList,
  "/auth/admin/groupes": adminGroupes,
  "/auth/admin/groupe/creer": adminGroupeCreer,
  "/auth/admin/unite/creer": adminUniteCreer,
  "/auth/admin/scope": adminScope,
  "/auth/admin/role": adminRole,
  "/auth/admin/delete": adminDelete
};
