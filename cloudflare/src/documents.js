// ---------- LES DOCUMENTS DE L'INTRANET, LUS PAR CHATGDB ----------
// ChatGDB, le volet et l'Aide cherchent et lisent les documents de la rubrique Documentation (revues, fiches administratives, bibliographie, tutos), partout où
// on les appelle. Deux règles : la personne ne trouve QUE ce que la rubrique lui montrerait (lignesVisibles, noyau/documents.js) et rien n'est jamais écrit dans le Drive.
// Le texte des fichiers est extrait une fois, gardé dans la base (table de recherche « documents_fts »), puis refait si le fichier change (indexer, toutes les 15 minutes).
import { slug } from "./noyau/base.js";
import { cleDocument, lignesVisibles } from "./noyau/documents.js";
import { lireFeuille } from "./noyau/feuilles.js";
import { jetonGoogle } from "./noyau/google.js";
import { RUBRIQUES } from "./noyau/visibilite.js";
import { ficheDe, ficher, fichesDe } from "./fiches-documents.js";

// « Lieux de camp » et « Agenda Fédé » n'y sont pas : ils contiennent des noms de personnes, qui n'ont pas à partir vers une IA.
export const RUBRIQUES_IA = ["Administratif", "Revues", "Bibliographie", "Tutos"];
export const OUTILS_DOCUMENTS = [
  { name: "chercher_documents", description: "Cherche dans les DOCUMENTS de l'intranet de la fédération (rubrique Documentation) : revues Kraal Info et Toujours !, documents administratifs et de camp (déclaration, autorisations, quotas BAFA, uniforme, intendance, projet pédagogique…), formulaires, bibliographie, tutoriels. Cherche dans les titres ET dans le texte entier des fichiers. Ne montre que ce que la personne a le droit de voir. À utiliser dès qu'une question porte sur un document, un formulaire, une revue ou une règle interne ; sans requête, donne la liste complète. Renvoie pour chacun : ref, titre, rubrique, extrait, adresse à donner à la personne.", input_schema: { type: "object", properties: { requete: { type: "string", description: "Mots-clés (vide : tout lister)." }, rubrique: { type: "string", enum: RUBRIQUES_IA, description: "Facultatif : limiter à une rubrique." } } } },
  { name: "lire_document", description: "Lit le texte d'un document de l'intranet trouvé par chercher_documents (sa « ref »). Un long document se lit en plusieurs fois avec « debut ». Cite le document et donne son adresse à la personne, qui s'ouvre dans l'intranet.", input_schema: { type: "object", properties: { ref: { type: "string" }, fiche: { type: "boolean", description: "true : ta fiche de lecture (rapide, suffit souvent quand chercher_documents indique « fiche »). Sinon : le texte exact." }, debut: { type: "integer", description: "Facultatif : caractère de départ, pour lire la suite." } }, required: ["ref"] } }
];
const LONGUEUR = 30000, MAX_TEXTE = 600000;

let prete = null;
const base = env => prete || (prete = env.DB.batch([
  env.DB.prepare("CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(cle UNINDEXED, texte, tokenize = 'unicode61 remove_diacritics 2')"),
  env.DB.prepare("CREATE TABLE IF NOT EXISTS documents_etat (cle TEXT PRIMARY KEY, modif TEXT NOT NULL DEFAULT '', vu INTEGER NOT NULL)")
]).catch(e => { prete = null; throw e; }));

// ---------- texte d'un fichier du Drive ----------
const lectureSeule = async env => ({ headers: { authorization: "Bearer " + await jetonGoogle(env, "https://www.googleapis.com/auth/drive.readonly", "") } });
const drive = async (env, chemin, auto) => { const r = await fetch("https://www.googleapis.com/drive/v3/files" + chemin, auto); if (!r.ok) throw new Error("Drive " + r.status); return r; };
const echap = t => String(t).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
let dossierRevues = "";
async function fiche(env, cle, auto) {   // { id, mimeType, modifiedTime, size }
  const champs = "id,name,mimeType,modifiedTime,size";
  if (cle.startsWith("i:")) return (await drive(env, "/" + encodeURIComponent(cle.slice(2)) + "?supportsAllDrives=true&fields=" + champs, auto)).json();
  const liste = async q => (await (await drive(env, "?pageSize=2&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(" + champs + ")&q=" + encodeURIComponent(q), auto)).json()).files[0];
  if (!dossierRevues) dossierRevues = ((await liste(`'${echap(env.DRIVE_IMAGES_ID)}' in parents and name = 'Revues_Files_' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`)) || {}).id || "";
  const f = dossierRevues && await liste(`'${dossierRevues}' in parents and name = '${echap(cle.split("/")[1])}' and mimeType = 'application/pdf' and trashed = false`);
  if (!f) throw new Error("Drive 404"); return f;
}
const EXPORTS = { "application/vnd.google-apps.document": "text/markdown", "application/vnd.google-apps.presentation": "text/plain", "application/vnd.google-apps.spreadsheet": "text/csv" };
const propre = t => String(t).replace(/!?\[[^\]]*\]\(data:[^)]*\)|^\[[^\]]+\]:\s*<?data:\S+/gm, "").replace(/^# .*\n## Metadata\n[\s\S]*?\n## Contents\n/, "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_TEXTE);
async function extraire(env, f, auto) {
  const id = encodeURIComponent(f.id);
  if (EXPORTS[f.mimeType]) return propre(await (await drive(env, "/" + id + "/export?mimeType=" + encodeURIComponent(EXPORTS[f.mimeType]), auto)).text());
  if (!env.AI || !/pdf|officedocument|opendocument|^text\//.test(f.mimeType) || +f.size > 2e7) return "";
  const octets = await (await drive(env, "/" + id + "?alt=media&supportsAllDrives=true", auto)).blob();
  const ext = /pdf/.test(f.mimeType) ? ".pdf" : /word/.test(f.mimeType) ? ".docx" : /sheet/.test(f.mimeType) ? ".xlsx" : "";
  const r = await env.AI.toMarkdown([{ name: "document" + ext, blob: new Blob([octets], { type: f.mimeType }) }]);
  const x = Array.isArray(r) ? r[0] : r; return x && x.data ? propre(x.data) : "";
}
async function mettreAJour(env, cle) {   // renvoie le texte (nouveau ou déjà connu)
  await base(env); const auto = await lectureSeule(env), f = await fiche(env, cle, auto), etat = await env.DB.prepare("SELECT modif FROM documents_etat WHERE cle = ?1").bind(cle).first();
  const vu = env.DB.prepare("INSERT INTO documents_etat (cle, modif, vu) VALUES (?1, ?2, ?3) ON CONFLICT(cle) DO UPDATE SET modif = excluded.modif, vu = excluded.vu").bind(cle, f.modifiedTime || "", Date.now());
  if (etat && etat.modif && etat.modif === f.modifiedTime) { await vu.run(); return texteConnu(env, cle); }
  const texte = await extraire(env, f, auto);
  await env.DB.batch([env.DB.prepare("DELETE FROM documents_fts WHERE cle = ?1").bind(cle), env.DB.prepare("INSERT INTO documents_fts (cle, texte) VALUES (?1, ?2)").bind(cle, texte), vu]);
  return texte;
}
const texteConnu = async (env, cle) => ((await env.DB.prepare("SELECT texte FROM documents_fts WHERE cle = ?1").bind(cle).first()) || { texte: null }).texte;

// Tâche régulière : quelques documents à la fois, d'abord ceux jamais lus, puis ceux qui n'ont pas été revus depuis un jour. Un document retiré des rubriques est oublié.
export async function indexer(env, max = 5) {
  await base(env); const cles = new Map();
  for (const nom of ["Revues", "Administratif"]) { const d = RUBRIQUES[nom]; for (const l of await lireFeuille(env, "", "'" + d.feuille + "'!" + d.plage)) { const o = {}; d.cols.forEach((c, i) => { o[c] = String(l[i] || "").trim(); }); const c = cleDocument(o); if (c && !cles.has(c)) cles.set(c, { cle: c, titre: titreDe(nom, o) || "Document", rubrique: nom }); } }
  if (!cles.size) return { lus: 0 };   // feuille illisible : on ne touche à rien
  const connus = new Map((await env.DB.prepare("SELECT cle, vu FROM documents_etat").all()).results.map(x => [x.cle, x.vu]));
  for (const c of connus.keys()) if (!cles.has(c)) await env.DB.batch([env.DB.prepare("DELETE FROM documents_fts WHERE cle = ?1").bind(c), env.DB.prepare("DELETE FROM documents_etat WHERE cle = ?1").bind(c)]);
  const aFaire = [...cles.keys()].filter(c => !connus.has(c) || Date.now() - connus.get(c) > 864e5).sort((a, b) => (connus.get(a) || 0) - (connus.get(b) || 0)).slice(0, max);
  let lus = 0;
  for (const c of aFaire) try { await mettreAJour(env, c); lus++; }
    catch (e) { console.log("document " + c.slice(0, 60) + " : " + (e && e.message)); await env.DB.prepare("INSERT INTO documents_etat (cle, vu) VALUES (?1, ?2) ON CONFLICT(cle) DO UPDATE SET vu = excluded.vu").bind(c, Date.now()).run(); }   // nouvel essai demain
  // Le texte est là : ChatGDB écrit ses fiches (fiches-documents.js)
  const octetsDe = async c => { const auto = await lectureSeule(env), f = await fiche(env, c, auto); if (f.mimeType !== "application/pdf" || +f.size > 8e6) return null; return { type: f.mimeType, octets: new Uint8Array(await (await drive(env, "/" + encodeURIComponent(f.id) + "?alt=media&supportsAllDrives=true", auto)).arrayBuffer()) }; };
  const fiches = await ficher(env, [...cles.values()], octetsDe).catch(e => { console.log("fiches : " + (e && e.message || e)); return { faites: 0 }; });
  return { lus, fiches, reste: [...cles.keys()].filter(c => !connus.has(c)).length - lus };
}

// ---------- ce que voit la personne ----------
const titreDe = (nom, l) => nom === "Revues" ? (l.nom + " n° " + l.numero).trim() : l.titre || l.nom || "";
async function catalogue(env, email, rubrique) {
  const sortie = [];
  for (const nom of RUBRIQUES_IA.filter(n => !rubrique || slug(n) === slug(rubrique))) {
    let v; try { v = await lignesVisibles(env, email, nom, false); } catch { continue; }   // rubrique non destinée à la personne : ignorée
    v.lignes.forEach((l, i) => {
      const titre = titreDe(nom, l); if (!titre) return; const cle = cleDocument(l), u = cle.startsWith("p:") ? "/fichier/" + l.fichier.split("/").map(encodeURIComponent).join("/") : l.video || l.lien || "";
      const integre = u && (cle || /youtu|canva\.com\/design|docs\.google/.test(u));
      sortie.push({ ref: cle || slug(nom) + "-" + (i + 1) + "-" + slug(titre).slice(0, 40), cle, titre, rubrique: nom, infos: [l.menu, l.categorie, l.type, l.auteur, l.branches, l.remarques, l.description].filter(Boolean).join(" · "),
        adresse: !u ? "https://intranet.fsggb.workers.dev/rubrique.html?r=" + encodeURIComponent(nom) : integre ? "https://intranet.fsggb.workers.dev/document.html?r=" + encodeURIComponent(nom) + "&t=" + encodeURIComponent(titre) + "&u=" + encodeURIComponent(u) : u });
    });
  }
  return sortie;
}
const VIDES = new Set("le la les un une des de du d l et ou a au aux en dans sur pour par avec que qui quoi quel quelle quels quelles est sont ce cette ces mon ma mes son sa ses se je tu il elle nous vous comment trouver document documents fiche revue".split(" "));
const plat = t => "-" + String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-";
const mots = q => [...new Set(plat(q).split("-").filter(m => m.length > 1 && !VIDES.has(m)))].slice(0, 10);

export async function chercherDocuments(env, email, e) {
  const tous = await catalogue(env, email, e.rubrique); if (!tous.length) return "Aucun document de l'intranet n'est ouvert à cette personne" + (e.rubrique ? " dans cette rubrique" : " (la Documentation est réservée aux chefs)") + ".";
  const q = mots(String(e.requete || "").slice(0, 300));
  if (!q.length) return JSON.stringify(tous.map(({ ref, titre, rubrique }) => ({ ref, titre, rubrique })));
  const permis = new Map(tous.filter(d => d.cle).map(d => [d.cle, d])), extraits = new Map();
  try {
    await base(env);
    const r = (await env.DB.prepare("SELECT cle, snippet(documents_fts, 1, '', '', ' … ', 40) AS extrait FROM documents_fts WHERE documents_fts MATCH ?1 ORDER BY bm25(documents_fts) LIMIT 60").bind(q.map(m => '"' + m + '"' + (m.length > 3 ? "*" : "")).join(" OR ")).all()).results;
    r.filter(x => permis.has(x.cle)).forEach((x, i) => extraits.set(x.cle, { extrait: x.extrait.replace(/\s+/g, " "), note: 3 - i / 25 }));
  } catch (err) { console.log("recherche de documents : " + (err && err.message)); }
  const fiches = await fichesDe(env);
  const note = d => { const f = fiches.get(d.cle), t = plat(d.titre), s = plat(d.infos + " " + (f ? f.mots + " " + f.resume : "")); return q.reduce((n, m) => { const racine = "-" + (m.length > 4 ? m.replace(/s$/, "") : m); return n + (t.includes(racine) ? 4 : 0) + (s.includes(racine) ? 1.5 : 0); }, 0) + (d.cle && extraits.has(d.cle) ? extraits.get(d.cle).note : 0); };
  const trouves = tous.map(d => ({ d, n: note(d) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 10).map(({ d }) => ({ ref: d.ref, titre: d.titre, rubrique: d.rubrique, ...(d.infos ? { infos: d.infos.slice(0, 300) } : {}), ...(fiches.has(d.cle) ? { resume: fiches.get(d.cle).resume, fiche: true } : {}), ...(d.cle && extraits.has(d.cle) ? { extrait: extraits.get(d.cle).extrait } : {}), adresse: d.adresse }));
  return trouves.length ? JSON.stringify(trouves) : "Aucun document ne correspond. Essaie d'autres mots, ou sans requête pour avoir la liste complète.";
}
export async function lireDocument(env, email, e) {
  const d = (await catalogue(env, email, "")).find(x => x.ref === String(e.ref || "")); if (!d) return "Document introuvable, ou non ouvert à cette personne. Utilise chercher_documents.";
  const entete = "# " + d.titre + " (" + d.rubrique + ")\nAdresse à donner : " + d.adresse + "\n" + (d.infos ? d.infos + "\n" : "") + "\n";
  if (!d.cle) return entete + "Ce document n'a pas de texte lisible par toi (vidéo, page web ou livre) : seules les informations ci-dessus sont connues.";
  if (e.fiche) { const f = await ficheDe(env, d.cle); if (f) return entete + "[Ta fiche de lecture ; pour le texte exact, relis sans « fiche »]\n\n" + f; }
  await base(env); let texte = await texteConnu(env, d.cle); if (texte === null) texte = await mettreAJour(env, d.cle);
  if (!texte) return entete + "Le texte de ce fichier ne peut pas être extrait (pages scannées en image). Donne son adresse à la personne.";
  const debut = Math.max(0, Math.min(texte.length, parseInt(e.debut, 10) || 0)), fin = debut + LONGUEUR;
  return entete + texte.slice(debut, fin) + (fin < texte.length ? "\n\n[Suite : lire_document avec debut = " + fin + " ; " + texte.length + " caractères en tout]" : "");
}
export const estOutilDocument = nom => nom === "chercher_documents" || nom === "lire_document";
export const outilDocument = (env, email, nom, e) => (nom === "chercher_documents" ? chercherDocuments : lireDocument)(env, email, e || {});
