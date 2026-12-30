// Noyau du serveur : les documents de la rubrique Documentation. QUI a le droit de voir QUOI se décide ici, une seule fois :
// l'explorateur du portail (/auth/rubrique), la visionneuse (/auth/document) et ChatGDB (documents.js) passent tous par lignesVisibles.
import { Erreur, egal, enc, deB64url, hmac, slug, versB64url } from "./base.js";
import { porteeDonnees, profilVue } from "./comptes.js";
import { lireFeuille } from "./feuilles.js";
import { ROLES } from "./roles.js";
import { defDe } from "./visibilite.js";

export const idDrive = u => { const m = String(u || "").match(/^https:\/\/(?:drive|docs)\.google\.com\/(?:file|document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([\w-]{20,60})/) || String(u || "").match(/^https:\/\/drive\.google\.com\/open\?id=([\w-]{20,60})/); return m ? m[1] : ""; };
export const estRevue = f => /^Revues_Files_\/[^/]+$/i.test(f || "");
// Clé d'un document : « i:<identifiant Drive> » ou « p:Revues_Files_/<fichier> » ; vide si la ligne n'a pas de fichier lisible par le serveur.
export const cleDocument = l => estRevue(l.fichier) ? "p:" + l.fichier : idDrive(l.lien) ? "i:" + idDrive(l.lien) : "";
const lienHttps = v => /^https:\/\/[^\s"'<>\\]{4,1500}$/.test(String(v || "").trim()) ? String(v).trim() : "";

// Les lignes d'une rubrique que cette personne a le droit de voir (rôle, branche, groupe). « numeros » : ajoute le numéro de ligne (modification par l'administrateur).
export async function lignesVisibles(env, email, nom, numeros) {
  const def = await defDe(env, String(nom || ""));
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
  }).map(l => { const o = {}; def.cols.forEach((c, i) => { if (sortie.includes(c)) o[c] = String(l[i] === undefined ? "" : l[i]).trim().slice(0, 4000); }); if (p.role === "admin" && numeros) o._n = numero.get(l); if (o.lien !== undefined) o.lien = lienHttps(o.lien); if (o.video !== undefined) o.video = lienHttps(o.video); return o; });
  return { colonnes: sortie, lignes, portee: portee ? portee.acces : "tout" };
}

// Laissez-passer pour UN document : délivré après contrôle des droits, vérifié par le Worker « intranet ». Valable une à deux heures (heure ronde : l'adresse
// ne change pas à chaque ouverture, le navigateur réutilise donc sa copie). Le préfixe « d: » le distingue des jetons de miniature, qui n'ouvrent pas le document.
const HEURE = 3600e3;
export async function signerDocument(env, cle) {
  const texte = "d:" + (Math.floor(Date.now() / HEURE) + 2) + ":" + cle;
  return versB64url(enc.encode(texte)) + "." + versB64url(await hmac(env.MINIATURE_CLE, texte));
}
export async function verifierDocument(env, jeton) {
  const [t, sig] = String(jeton).split("."); if (!env.MINIATURE_CLE || !t || !sig || t.length > 400) return "";
  let texte; try { texte = new TextDecoder().decode(deB64url(t)); } catch { return ""; }
  if (!egal(versB64url(await hmac(env.MINIATURE_CLE, texte)), sig)) return "";
  const m = /^d:(\d+):([ip]:.+)$/.exec(texte); return m && +m[1] * HEURE > Date.now() ? m[2] : "";
}
