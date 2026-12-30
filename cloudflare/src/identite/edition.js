// Adresses /auth/* : modifications par l'administrateur, écrites dans la feuille.
import { journaliserAction } from "./journal.js";
import { Erreur, jetonAleatoire, slug } from "../noyau/base.js";
import { PLAGE_OUTILS, PLAGE_SECTIONS, PLAGE_TEXTES, ajouterFeuille, ecrireFeuille, lireFeuilleBrut } from "../noyau/feuilles.js";
import { requireAdmin, sessionEmail } from "../noyau/sessions.js";
import { tables } from "../noyau/tables.js";
import { SECTIONS, defDe } from "../noyau/visibilite.js";

async function entreeEcrire({ env, r, json }) {
  await requireAdmin(env, r.token);
  const section = SECTIONS.includes(r.section) ? r.section : ""; if (!section) throw new Erreur("Section inconnue.");
  const nom = String(r.nom || "").trim().slice(0, 60); if (!nom) throw new Erreur("Donnez un nom.");
  const desc = String(r.description || "").trim().slice(0, 200);
  const lien = String(r.url || "").trim(); if (!/^https:\/\/[^\s"'<>\\]{3,1500}$/.test(lien)) throw new Erreur("L'adresse doit commencer par https://.");
  const aud = [...new Set((Array.isArray(r.audience) ? r.audience : []).map(String))].slice(0, 12);
  if (!aud.length) throw new Erreur("Choisissez qui est concerné.");
  for (const a of aud) {
    if (/^(all|chef_unite|chef_groupe|equipe_nationale|admin)$/.test(a)) continue;
    if (a.startsWith("g:") && await env.DB.prepare("SELECT 1 FROM groupes WHERE id = ?1").bind(a.slice(2)).first()) continue;
    if (a.startsWith("u:") && await env.DB.prepare("SELECT 1 FROM unites WHERE id = ?1").bind(a.slice(2)).first()) continue;
    throw new Erreur("Public inconnu : " + a.slice(0, 40));
  }
  // Nouvelle application : elle est ajoutée à la feuille « Outils » (la feuille est la seule source de la grille).
  if (section === "outils" && !r.id) {
      const NOMS = { all: "All", chef_unite: "Chefs", chef_groupe: "Chefs de groupe", equipe_nationale: "Equipe nationale", admin: "Admin" };
      const vis = [];
      for (const a of aud) {
        if (NOMS[a]) vis.push(NOMS[a]);
        else if (a.startsWith("g:")) { const g = await env.DB.prepare("SELECT nom FROM groupes WHERE id = ?1").bind(a.slice(2)).first(); if (g) vis.push(g.nom); }
        else if (a.startsWith("u:")) { const u = await env.DB.prepare("SELECT nom FROM unites WHERE id = ?1").bind(a.slice(2)).first(); if (u) vis.push(u.nom); }
      }
      const brut = await lireFeuilleBrut(env, "", PLAGE_OUTILS), titre = String(r.sectionTitre || "").trim().slice(0, 60);
      const cles = new Set(brut.map(l => (/^o:/.test(String(l[8] || "").trim()) ? String(l[8]).trim() : "o:" + slug(l[0]))));
      let cle = "o:" + (slug(nom) || "outil"), k = 1; while (cles.has(cle)) cle = "o:" + slug(nom).slice(0, 90) + "-" + (++k);
      const ordre = Math.max(0, ...brut.filter(l => String(l[5] || "").trim() === titre).map(l => parseInt(l[6], 10) || 0)) + 1;
      await ajouterFeuille(env, "Outils!A:J", [nom, desc, String(r.image || "").trim().slice(0, 300), lien, vis.join(", ") || "All", titre, ordre, "", cle, ""], [PLAGE_OUTILS]);
      return json(200, { ok: true, id: cle.slice(2), cle });
  }
  const id = /^[a-z0-9-]{3,80}$/.test(String(r.id || "")) && await env.DB.prepare("SELECT 1 FROM entrees WHERE id = ?1").bind(r.id).first() ? r.id : (slug(nom) || "entree") + "-" + jetonAleatoire(3);
  await env.DB.prepare("INSERT INTO entrees (id, section, nom, description, url, audience, maj) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(id) DO UPDATE SET section = excluded.section, nom = excluded.nom, description = excluded.description, url = excluded.url, audience = excluded.audience, maj = excluded.maj")
    .bind(id, section, nom, desc, lien, aud.join(","), Date.now()).run();
  return json(200, { ok: true, id });
}
// Disposition (section, ordre, nom/description affichés) des outils dynamiques : stockée À PART de la mise en page partagée,
// et renvoyée seulement avec les outils que la personne peut voir (aucune fuite d'un outil restreint).
async function outilsDisposer({ env, r, json }) {
  await requireAdmin(env, r.token);
  const items = Array.isArray(r.items) ? r.items.slice(0, 300) : [];
  await journaliserAction(env, await sessionEmail(env, r.token), "disposition", { n: items.length });
  for (const it of items) {
    if (!/^[oeas]:[a-z0-9-]{1,100}$/.test(String(it.cle || ""))) throw new Erreur("Outil inconnu : " + String(it.cle || "").slice(0, 40));
    const sec = String(it.section || "").slice(0, 60); if (sec && !/^[a-z0-9-]{1,60}$/.test(sec)) throw new Erreur("Section invalide.");
  }
  // Écriture dans la feuille (sections, ordre, noms), seule source de la disposition ; si elle est refusée, rien n'est gardé et l'erreur est dite.
  const titres = new Map(items.filter(it => String(it.cle).startsWith("s:")).map(it => [String(it.cle).slice(2), String(it.nom || "").trim()]));
  const rangs = new Map();
  const secs = items.filter(it => String(it.cle).startsWith("s:")).sort((x, y) => (+x.ordre || 0) - (+y.ordre || 0));
  secs.forEach(it => { if (!rangs.has(it.section)) rangs.set(it.section, "r" + (rangs.size + 1)); });
  const brut = await lireFeuilleBrut(env, "", PLAGE_OUTILS), data = [];
  for (const it of items) {
    const cle = String(it.cle); if (!cle.startsWith("o:")) continue;
    const i = brut.findIndex(l => (/^o:/.test(String(l[8] || "").trim()) ? String(l[8]).trim() : "o:" + slug(l[0])) === cle); if (i < 0) continue;
    const n = i + 2, l = brut[i];
    data.push({ range: "Outils!A" + n + ":B" + n, values: [[String(it.nom || l[0] || "").trim(), String(it.description !== undefined ? it.description : l[1] || "").trim()]] });
    data.push({ range: "Outils!F" + n + ":G" + n, values: [[titres.get(String(it.section)) || l[5] || "", Math.max(0, Math.min(999, parseInt(it.ordre, 10) || 0)) + 1]] });
  }
  if (secs.length) {   // on réécrit la plage en la complétant de lignes vides : jamais d'effacement avant l'écriture
    let avant = 0; try { avant = (await lireFeuilleBrut(env, "", PLAGE_SECTIONS)).length; } catch {}
    const lignes = secs.map((it, k) => [String(it.nom || "").trim(), k + 1, rangs.get(it.section)]);
    while (lignes.length < avant) lignes.push(["", "", ""]);
    data.push({ range: "Sections!A2:C" + (lignes.length + 1), values: lignes });
  }
  if (data.length) await ecrireFeuille(env, data, [PLAGE_OUTILS, PLAGE_SECTIONS]);
  return json(200, { ok: true, n: items.length });
}
// Modification d'une cellule d'une rubrique (Documentation, Bibliographie, Revues, Tutos, Agenda) par l'administrateur, directement dans la feuille.
// Sécurité : colonne connue, ligne vérifiée (la valeur actuelle doit être celle que la personne a vue), annulable (journal + ancienne valeur).
async function cellule({ env, r, json }) {
  const email = await requireAdmin(env, r.token), def = await defDe(env, String(r.rubrique || ""));
  if (!def || r.rubrique === "Lieux de camp") throw new Erreur("Rubrique non modifiable.");
  const n = parseInt(r.n, 10), ci = def.cols.indexOf(String(r.colonne || ""));
  if (!(n >= 2 && n <= 3000) || ci < 0) throw new Erreur("Cellule inconnue.");
  const lettre = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[ci], valeur = String(r.valeur === undefined ? "" : r.valeur).slice(0, 4000);
  const plage = "'" + def.feuille + "'!" + lettre + n;
  const actuel = String(((await lireFeuilleBrut(env, "", plage))[0] || [])[0] || "").trim();
  if (r.ancien !== undefined && actuel !== String(r.ancien).trim()) throw new Erreur("La feuille a changé depuis l'affichage : rechargez la page.", 409);
  try { await ecrireFeuille(env, [{ range: plage, values: [[valeur]] }], ["'" + def.feuille + "'!" + def.plage]); }
  catch (e) { if (e.lectureSeule) throw new Erreur("Le serveur n'a pas le droit d'écrire dans la feuille : elle doit être partagée avec lui en « Éditeur »."); throw e; }
  await journaliserAction(env, email, "cellule", { rubrique: r.rubrique, ligne: n, colonne: r.colonne, avant: actuel.slice(0, 80), apres: valeur.slice(0, 80) });
  return json(200, { ok: true });
}
// Ajout d'une ligne dans une rubrique (administrateur) : écrite à la fin de la feuille correspondante.
async function ligneAjouter({ env, r, json }) {
  const email = await requireAdmin(env, r.token), def = await defDe(env, String(r.rubrique || ""));
  if (!def || r.rubrique === "Lieux de camp") throw new Erreur("Rubrique non modifiable.");
  const v = r.valeurs && typeof r.valeurs === "object" ? r.valeurs : {};
  const DEFAUT = { etat: "Propre", camp: "Non", acces: "" };
  const ligne = def.cols.map(c => String(v[c] === undefined ? (DEFAUT[c] || "") : v[c]).trim().slice(0, 4000));
  if (!ligne.some(x => x)) throw new Erreur("Remplissez au moins un champ.");
  const lettre = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[def.cols.length - 1];
  try { await ajouterFeuille(env, "'" + def.feuille + "'!A:" + lettre, ligne, ["'" + def.feuille + "'!" + def.plage]); }
  catch (e) { if (e.lectureSeule) throw new Erreur("Le serveur n'a pas le droit d'écrire dans la feuille : elle doit être partagée avec lui en « Éditeur »."); throw e; }
  await journaliserAction(env, email, "ligne+", { rubrique: r.rubrique, titre: ligne[def.cols.indexOf("titre") >= 0 ? def.cols.indexOf("titre") : 0] });
  return json(200, { ok: true });
}
async function textesEcrire({ env, r, json }) {
  await requireAdmin(env, r.token);
  const orig = String(r.orig || "").trim().slice(0, 400), valeur = String(r.valeur || "").trim().slice(0, 800);
  if (!orig) throw new Erreur("Texte d'origine manquant.");
  await journaliserAction(env, await sessionEmail(env, r.token), "texte", { orig, valeur });
  const effacer = !valeur || valeur === orig;
  const brut = await lireFeuilleBrut(env, "", PLAGE_TEXTES), i = brut.findIndex(l => String(l[0] || "").trim() === orig);
  if (i >= 0) await ecrireFeuille(env, [{ range: "Textes!A" + (i + 2) + ":B" + (i + 2), values: [effacer ? ["", ""] : [orig, valeur]] }], [PLAGE_TEXTES]);
  else if (!effacer) await ajouterFeuille(env, "Textes!A:B", [orig, valeur], [PLAGE_TEXTES]);
  return json(200, { ok: true });
}
// Modification complète d'un outil par l'administrateur : nom, description, adresse, image, public, masquage.
// Outil de la feuille « Outils » (o:…) : écrit dans la feuille elle-même (elle pilote la grille); si le serveur n'a pas le
// droit d'y écrire, rien n'est gardé et l'administrateur en est averti. Outil ajouté (e:…) : sa fiche est mise à jour.
async function outilModifier({ env, r, chemin, json }) {
  await requireAdmin(env, r.token);
  const cle = String(r.cle || ""); if (!/^[oe]:[a-z0-9-]{1,100}$/.test(cle)) throw new Erreur("Outil inconnu.");
  const nom = String(r.nom || "").trim().slice(0, 60), desc = String(r.description || "").trim().slice(0, 200), image = String(r.image || "").trim().slice(0, 300);
  let adr = String(r.url || "").trim().slice(0, 1500); if (adr && !/^https:\/\/[^\s"'<>\\]{3,1500}$/.test(adr)) throw new Erreur("L'adresse doit commencer par https://.");
  if (image && !/^(Images\/[^"'<>\\]{1,250}|https:\/\/[^\s"'<>\\]{3,290})$/i.test(image)) throw new Erreur("Image : un chemin « Images/… » du Drive ou une adresse https://.");
  const publique = String(r.publique || "").trim().slice(0, 200), masque = r.masque ? 1 : 0;
  await journaliserAction(env, await sessionEmail(env, r.token), "outil", { cle, nom, url: adr, masque: !!masque, publique });
  await tables(env, "outil_modifs");
  if (cle.startsWith("e:")) {
    const AUD = { all: "all", chefs: "chef_unite", "chefs-de-groupe": "chef_groupe", "equipe-nationale": "equipe_nationale", admin: "admin" };
    const aud = masque ? "admin" : (AUD[slug(publique)] || "");
    await env.DB.prepare("UPDATE entrees SET nom = COALESCE(NULLIF(?2, ''), nom), description = ?3, url = COALESCE(NULLIF(?4, ''), url), audience = COALESCE(NULLIF(?5, ''), audience), maj = ?6 WHERE id = ?1").bind(cle.slice(2), nom, desc, adr, aud, Date.now()).run();
    adr = "";
  }
  if (cle.startsWith("o:")) {
      const brut = await lireFeuilleBrut(env, "", PLAGE_OUTILS), i = brut.findIndex(l => (/^o:/.test(String(l[8] || "").trim()) ? String(l[8]).trim() : "o:" + slug(l[0])) === cle);
      if (i < 0) throw new Erreur("Outil introuvable dans la feuille.", 404);
      const l = brut[i], n = i + 2, VIS = { all: "All", public: "Public", chefs: "Chefs", "chefs-de-groupe": "Chefs de groupe", "equipe-nationale": "Equipe nationale", vendeurs: "Vendeurs", admin: "Admin" };
      const vis = VIS[slug(publique)] || l[4] || "";
      await ecrireFeuille(env, [
        { range: "Outils!A" + n + ":E" + n, values: [[nom || l[0] || "", desc, image || l[2] || "", adr || l[3] || "", vis]] },
        { range: "Outils!H" + n, values: [[masque ? "1" : ""]] },
        { range: "Outils!J" + n, values: [[String(l[9] || "").split(",").map(x => x.trim()).filter(x => x && x !== "defaut").concat(r.defaut ? ["defaut"] : []).join(",")]] }], [PLAGE_OUTILS]);
      return json(200, { ok: true });
  }
  await env.DB.prepare("INSERT INTO outil_modifs (cle, nom, description, url, image, publique, masque, maj) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(cle) DO UPDATE SET nom = excluded.nom, description = excluded.description, url = excluded.url, image = excluded.image, publique = excluded.publique, masque = excluded.masque, maj = excluded.maj")
    .bind(cle, nom, desc, adr, image, publique, masque, Date.now()).run();
  return json(200, { ok: true });
}
async function entreeSupprimer({ env, r, json }) {
  await requireAdmin(env, r.token);
  await env.DB.prepare("DELETE FROM entrees WHERE id = ?1").bind(String(r.id || "")).run();
  return json(200, { ok: true });
}

export const routes = {
  "/auth/entree/ecrire": entreeEcrire,
  "/auth/outils/disposer": outilsDisposer,
  "/auth/cellule": cellule,
  "/auth/ligne/ajouter": ligneAjouter,
  "/auth/textes/ecrire": textesEcrire,
  "/auth/outil/modifier": outilModifier,
  "/auth/entree/supprimer": entreeSupprimer
};
