// Adresses /auth/* : ce que le portail affiche. Tout vient de la feuille et tout est filtré ICI selon la personne.
import { Erreur, enc, hmac, slug, versB64url } from "../noyau/base.js";
import { effectif, habilitation, personneVue, porteeDonnees, profilVue } from "../noyau/comptes.js";
import { PLAGE_OUTILS, PLAGE_SECTIONS, PLAGE_TEXTES, feuilleFacultative, lireFeuille } from "../noyau/feuilles.js";
import { ROLES, normRole } from "../noyau/roles.js";
import { sessionEmail } from "../noyau/sessions.js";
import { tables } from "../noyau/tables.js";
import { RUBRIQUES, SECTIONS, audienceVisible, defDe, regleVisible } from "../noyau/visibilite.js";

async function signerMini(env, payload) {
  if (!env.MINIATURE_CLE) return "";
  return versB64url(enc.encode(payload)) + "." + versB64url(await hmac(env.MINIATURE_CLE, payload)).slice(0, 27);
}
const idDrive = u => { const m = String(u || "").match(/^https:\/\/(?:drive|docs)\.google\.com\/(?:file|document|presentation|spreadsheets)\/d\/([\w-]{20,60})/); return m ? m[1] : ""; };
const lienHttps = v => /^https:\/\/[^\s"'<>\\]{4,1500}$/.test(String(v || "").trim()) ? String(v).trim() : "";
async function outils({ env, r, json }) {
  // Outils de la fédération : feuille « Outils » du classeur, lue par le compte de service. Visibilité par outil :
  // « All » = tout membre de la fédération connecté (@fsggb.fr) ; « Equipe nationale » = ce rôle et au-dessus ;
  // autre valeur (une ou plusieurs, séparées par des virgules) = nom d'un groupe ou d'une unité (le chef ou le membre de cette portée).
  // Visiteur sans compte (aucune session) : même site, même page ; il ne reçoit que les outils marqués « Public ».
  const invite = !r.token && !r.comme;
  const { email } = invite ? { email: "" } : await personneVue(env, r);
  let u = invite ? { email: "", role: "adherent", fsggb: 0 } : await effectif(env, email);
  if (!u && r.comme) { const h = await habilitation(env, email); if (h) u = { email, role: h.role, groupe_id: h.groupe_id, unite_id: h.unite_id, fsggb: 1 }; }
  if (!u) throw new Erreur("Adresse inconnue.", 404);
  const admin = normRole(u.role) === "admin", visible = await regleVisible(env, u, invite);
  // La feuille « Outils » pilote la grille : A nom, B description, C image, D lien, E visibilité, F section, G ordre, H masqué,
  // I clé, J options (featured, crop). La feuille « Sections » donne l'ordre et la rangée des sections.
  const lignes = await lireFeuille(env, "", PLAGE_OUTILS);
  const feuilleSections = await feuilleFacultative(env, PLAGE_SECTIONS);
  const lien = l => /^https?:\/\//i.test(l) ? l : /^(?![a-z][a-z0-9+.-]*:)[\w.\/-]+(\?[\w=&%.\/-]*)?$/i.test(l) ? l : (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(l) ? "https://" + l : "");
  const cleDe = l => /^o:[a-z0-9-]{1,100}$/.test(String(l[8] || "").trim()) ? String(l[8]).trim() : "o:" + slug(l[0]);
  const oui = v => /^(1|oui|x|true|vrai|yes)$/i.test(String(v || "").trim());
  // La feuille est la SEULE source : rien n'est ajouté, modifié ou masqué par ailleurs. Seules les colonnes A à E (nom, description, image, lien,
  // visibilité) sont nécessaires ; sans section, tout est sous « Outils » ; sans ordre, c'est l'ordre des lignes (feuille d'origine de l'AppSheet).
  const outils = lignes.map((l, i) => ({ l, i })).filter(({ l }) => l[0] && lien(String(l[3] || "").trim()) && visible(l[4]) && (admin || !oui(l[7])))
    .map(({ l, i }) => {
      const opts = String(l[9] || "").toLowerCase(), titreSec = String(l[5] || "").trim() || "Outils", adresse = lien(String(l[3]).trim());
      return { cle: cleDe(l), nom: String(l[0]).trim(), desc: String(l[1] || "").trim(), lien: adresse, image: String(l[2] || "").trim().slice(0, 300),
        masque: oui(l[7]), featured: /featured/.test(opts), crop: /crop/.test(opts), fede: /fede/.test(opts) || /^fede$/i.test(String(l[10] || "").trim()), fsspx: /fsspx/.test(opts) || /^fsspx$/i.test(String(l[10] || "").trim()), vignette: String(l[10] || "").trim().slice(0, 200), defaut: /defaut/.test(opts), local: !/^https?:\/\//i.test(adresse),
        section: slug(titreSec), sectionTitre: titreSec, ordre: parseInt(l[6], 10) || i + 1, visibilite: admin ? String(l[4] || "").trim().slice(0, 200) : undefined };
    });
  const layout = { sections: [], apps: [] };
  feuilleSections.filter(x => x[0]).forEach((x, i) => layout.sections.push({ id: slug(x[0]), titre: String(x[0]).trim(), ligne: String(x[2] || "").trim() || "r-" + slug(x[0]), ordre: parseInt(x[1], 10) || i + 1 }));
  for (const o of outils) if (!layout.sections.some(x => x.id === o.section)) layout.sections.push({ id: o.section, titre: o.sectionTitre, ligne: "r-" + o.section, ordre: 99 });
  return json(200, { ok: true, outils, layout, pilote: true });
}
// ---- Entrées ajoutées par l'administrateur (applications, documentation), chacune avec SON public ----
// Le filtrage se fait ICI, côté serveur : une entrée qui ne concerne pas la personne ne lui est jamais envoyée (ni son
// nom, ni son adresse, ni la liste de ceux qui la voient). Seul l'administrateur reçoit aussi le public de chaque entrée.
async function entrees({ env, r, json }) {
  const { email } = await personneVue(env, r);
  const section = SECTIONS.includes(r.section) ? r.section : ""; if (!section) throw new Erreur("Section inconnue.");
  const p = await profilVue(env, email);
  const admin = !r.comme && p.role === "admin";
  const { results } = await env.DB.prepare("SELECT id, nom, description, url, audience FROM entrees WHERE section = ?1 ORDER BY nom").bind(section).all();
  const vues = results.filter(e => admin || (section !== "outils" && audienceVisible(p, e.audience)));   // applications : seule la feuille « Outils » compte ; une ancienne fiche restée en base n'est montrée qu'à l'administrateur, signalée
  await tables(env, "dispo_attente");
  const dispo = new Map((await env.DB.prepare("SELECT cle, section, ordre FROM disposition UNION ALL SELECT cle, section, ordre FROM dispo_attente").all()).results.map(d => [d.cle, d]));
  const pos = e => { const d = dispo.get("e:" + e.id); return { cle: "e:" + e.id, section: d ? d.section : "", ordre: d ? d.ordre : null }; };
  await tables(env, "outil_modifs");
  const imgs = new Map((await env.DB.prepare("SELECT cle, image FROM outil_modifs WHERE cle LIKE 'e:%'").all()).results.map(m => [m.cle, m.image || ""]));
  return json(200, { ok: true, admin, entrees: vues.map(e => admin ? { ...e, audience: e.audience.split(","), image: imgs.get("e:" + e.id) || "", ...pos(e) } : { id: e.id, nom: e.nom, description: e.description, url: e.url, image: imgs.get("e:" + e.id) || "", ...pos(e) }) });
}
// Contenu d'une rubrique de Documentation, DÉJÀ FILTRÉ selon la personne (rôle, groupe, unité). Simulation : admin seulement.
async function rubrique({ env, r, json }) {
  const { email } = await personneVue(env, r);
  const def = await defDe(env, String(r.rubrique || ""));
  if (!def) throw new Erreur("Rubrique inconnue.", 404);
  const p = await profilVue(env, email), rang = ROLES.indexOf(p.role);
  if (!p.membre || rang < ROLES.indexOf(def.min)) throw new Erreur("Cette rubrique ne vous est pas destinée.", 403);
  const brut = await lireFeuille(env, "", "'" + def.feuille + "'!" + def.plage);
  let portee = null; if (def.portee && p.role !== "admin" && rang < ROLES.indexOf("equipe_nationale")) { portee = await porteeDonnees(env, email); if (portee.acces === "aucun") throw new Erreur("Cette rubrique ne vous est pas destinée.", 403); }
  // Branches : un chef d'unité ne voit que les documents de sa branche (jaune : meute, clairière ; verte : troupe, compagnie ; rouge : clan, feu) et ceux de « Toutes ».
  let branche = "";
  if (def.cols.includes("branches") && rang < ROLES.indexOf("chef_groupe")) { const pp = await porteeDonnees(env, email), un = slug(pp.unite || ""); branche = /meute|clairiere|louveteau|louvette/.test(un) ? "jaune" : /troupe|compagnie|scout|guide/.test(un) ? "verte" : /clan|feu|routier/.test(un) ? "rouge" : ""; }
  const iBr = def.cols.indexOf("branches");
  const sortie = def.sortie || def.cols;
  const numero = new Map(brut.map((l, i) => [l, i + 2]));   // numéro de ligne dans la feuille (pour la modification par l'administrateur)
  const lignes = brut.filter(l => l.some(c => String(c || "").trim())).filter(l => !def.filtre || def.filtre(l, rang)).filter(l => { if (!branche || iBr < 0) return true; const b = slug(l[iBr] || ""); return !b || b === "toutes" || b.includes(branche); }).filter(l => {
    if (!portee || portee.acces === "tout") return true;
    const g = slug(l[0]), u = slug(l[1]);   // « Lieux de camp » : Groupe, Unité en colonnes A et B
    return g === portee.gk && (portee.acces === "groupe" || u === portee.uk);
  }).map(l => { const o = {}; def.cols.forEach((c, i) => { if (sortie.includes(c)) o[c] = String(l[i] === undefined ? "" : l[i]).trim().slice(0, 4000); }); if (p.role === "admin" && !r.comme) o._n = numero.get(l); if (o.lien !== undefined) o.lien = lienHttps(o.lien); if (o.video !== undefined) o.video = lienHttps(o.video); return o; });
  for (const o of lignes) {   // jetons de miniature (1re page) pour les revues et les documents du Drive
    if (r.rubrique === "Revues" && /^Revues_Files_\/[^/]+$/i.test(o.fichier || "")) o.mini = await signerMini(env, "p:" + o.fichier);
    else if ((r.rubrique === "Administratif" || r.rubrique === "Formulaires") && idDrive(o.lien)) o.mini = await signerMini(env, "i:" + idDrive(o.lien));
  }
  return json(200, { ok: true, rubrique: r.rubrique, colonnes: sortie, lignes, portee: portee ? portee.acces : "tout" });
}
// Textes de l'interface modifiables par l'administrateur (double-clic) : « texte d'origine » → « texte affiché ».
// Lecture ouverte (ce sont des libellés, rien de sensible) ; écriture réservée à l'administrateur.
// Lecture du « portail » : plus de disposition partagée à lire (la feuille « Outils » pilote la grille) ; renvoie seulement si la personne est administratrice.
async function portailLire({ env, r, json }) {
  let admin = false; try { const email = await sessionEmail(env, r.token); const u = await effectif(env, email); admin = !!u && normRole(u.role) === "admin"; } catch {}
  return json(200, { ok: true, admin, portail: null });
}
async function textes({ env, json }) {
  const m = new Map(); try { (await feuilleFacultative(env, PLAGE_TEXTES)).forEach(l => { if (l[0] && l[1]) m.set(String(l[0]).trim(), String(l[1]).trim()); }); } catch {}
  return json(200, { ok: true, textes: [...m].map(([orig, valeur]) => ({ orig, valeur })) });
}
// Rubriques d'un menu de l'ancien intranet (feuille « Menu », colonne Visible), déjà filtrées selon la personne.
async function menu({ env, r, json }) {
  const { email } = await personneVue(env, r);
  if (r.menu === "Accueil") {   // images des boutons de la page d'accueil (feuille « Accueil » : nom, lien, image)
    const pa = await profilVue(env, email);
    if (!pa.membre) return json(200, { ok: true, rubriques: [] });
    return json(200, { ok: true, rubriques: (await lireFeuille(env, "", "Accueil!A2:C30")).filter(l => l[0]).map(l => ({ nom: String(l[0]).trim(), lien: String(l[1] || "").trim().slice(0, 300), image: String(l[2] || "").trim().slice(0, 200) })) });
  }
  const rubrique = ["Documentation", "Inscriptions"].includes(r.menu) ? r.menu : ""; if (!rubrique) throw new Erreur("Menu inconnu.");
  const p = await profilVue(env, email);
  const lignes = await lireFeuille(env, "", "Menu!A2:E100");
  const regle = await regleVisible(env, p, false), vis = v => p.role === "admin" || (p.membre && regle(v || "All"));   // réservé aux membres, puis colonne « Visible »
  const lisible = nom => { const d = RUBRIQUES[nom]; return !d || p.role === "admin" || (p.membre && ROLES.indexOf(p.role) >= ROLES.indexOf(d.min)); };
  const visibles = lignes.filter(l => l[0] === rubrique && l[1] && vis(l[4]) && lisible(String(l[1]).trim())).map(l => ({ nom: String(l[1]).trim(), image: String(l[3] || "").trim().slice(0, 200) }));
  // Rubrique dont l'onglet existe dans le classeur : elle s'ouvre toute seule (voir defDe).
  await Promise.all(visibles.map(async v => { if (RUBRIQUES[v.nom]) { v.dyn = true; return; } try { await lireFeuille(env, "", "'" + v.nom + "'!A1:A1"); v.dyn = true; } catch { /* pas d'onglet : « Bientôt disponible » */ } }));
  return json(200, { ok: true, rubriques: visibles });
}

export const routes = {
  "/auth/outils": outils,
  "/auth/entrees": entrees,
  "/auth/rubrique": rubrique,
  "/auth/portail/lire": portailLire,
  "/auth/textes": textes,
  "/auth/menu": menu
};
