// Outils de ChatGDB exécutés côté serveur, sans Apps Script : base de connaissances (fiches publiées par le dépôt ChatGDB,
// lues dans le Worker « chatgdb » par liaison de service : toujours la version déployée depuis GitHub).
import { quiEstCe } from "./noyau/comptes.js";
import { signaler } from "./messagerie.js";
import { OUTILS_DOCUMENTS, estOutilDocument, outilDocument } from "./documents.js";

export const OUTIL_IMAGE = { name: "voir_image", description: "Télécharge une image à partir de son adresse directe (https) pour que tu la VOIES réellement (photo, schéma, carte, capture…). À utiliser sur les adresses d'images trouvées dans les résultats de recherche ou données par l'utilisateur, et librement sur Wikimedia et la NASA (fichier de Commons dont tu connais le nom : https://commons.wikimedia.org/wiki/Special:FilePath/Nom_du_fichier.jpg?width=1280). Formats : JPEG, PNG, GIF, WebP, 4 Mo au plus.", input_schema: { type: "object", properties: { url: { type: "string", description: "Adresse directe de l'image, en https." } }, required: ["url"] } };
// Le seul moyen de prévenir l'équipe : n'annonce rien d'autre comme « transmis »
export const OUTIL_SIGNALER = { name: "signaler_probleme", description: "Transmet un problème au service informatique de la fédération (l'administrateur) : panne, fonction manquante, erreur d'un outil de l'intranet ou de toi-même. Il arrive dans l'Aide et par e-mail. À utiliser quand la personne demande de signaler quelque chose, ou quand un défaut certain, constaté deux fois, l'empêche d'avancer (jamais pour une simple lenteur). La page lui montre le message et c'est elle qui décide de l'envoyer. Une fois par problème. Ne dis « c'est signalé » que si cet outil l'a confirmé.", input_schema: { type: "object", properties: { titre: { type: "string", description: "Le problème en quelques mots." }, description: { type: "string", description: "Ce que la personne voulait faire, ce qui se passe, ce que tu as constaté, la cause si elle est connue. Pas de donnée personnelle ou sensible." } }, required: ["titre", "description"] } };
export const OUTILS_BASE = [
  { name: "chercher_connaissances", description: "Cherche dans la base de connaissances de la fédération : fiches de synthèse détaillées tirées de la documentation (froissartage, nœuds et matelotage, cuisine de camp, feu, entretien des outils, pyrotechnie, topographie, cryptographie, documents religieux, carnet de chants) et notices complètes des applications de ScoutHub. À consulter AVANT le web pour toute question technique scoute ou sur une application. Cherche dans le texte entier, section par section, et tolère les fautes. Renvoie les sections les plus proches : identifiant de la fiche, titre, thème, section, extrait.", input_schema: { type: "object", properties: { requete: { type: "string", description: "Quelques mots-clés ou la question." }, theme: { type: "string", description: "Facultatif : limiter à un thème (ex. Froissartage)." } }, required: ["requete"] } },
  { name: "carte_connaissances", description: "Montre ce que contient la base de connaissances : sans thème, la liste des thèmes ; avec un thème, toutes ses fiches et leurs sections. À utiliser quand chercher_connaissances ne trouve pas, ou pour savoir ce qui existe sur un sujet.", input_schema: { type: "object", properties: { theme: { type: "string", description: "Facultatif : un thème de la carte (ex. Applications)." } } } },
  { name: "lire_fiche", description: "Lit une fiche de la base de connaissances en entier (identifiant donné par chercher_connaissances), ou seulement une section. Indique ses sources (documents du Drive) et ses fiches liées.", input_schema: { type: "object", properties: { id: { type: "string" }, section: { type: "string", description: "Facultatif : titre (ou début du titre) de la section voulue." } }, required: ["id"] } },
  ...OUTILS_DOCUMENTS
];
// Base de connaissances (SQLite, construite par GitHub depuis les fiches Markdown du dépôt ChatGDB) : un seul moteur, dans le Worker « chatgdb ».
async function base(env, quoi, params) {
  const r = await env.CHATGDB.fetch(new Request("https://outil.interne/connaissances/api/" + quoi + "?" + new URLSearchParams(params)));
  return r.ok ? r.json() : r.status === 404 ? null : Promise.reject(new Error("base " + r.status));
}
// Sections complètes les plus proches de la question (pour l'Aide, qui favorise les fiches des applications)
export const passages = (env, q, n = 5, prefere = "Applications") => base(env, "sections", { q, n, prefere });
let memoCarte = null, memoDate = 0;
// La carte : une ligne par thème, donnée d'office aux deux assistants pour qu'ils sachent ce qui existe et où chercher
export async function carteTexte(env) {
  if (memoCarte && Date.now() - memoDate < 600000) return memoCarte;
  try { memoCarte = (await base(env, "carte", {})).map(t => "- " + t.theme + " (" + t.fiches + " fiches) : " + t.description).join("\n"); memoDate = Date.now(); } catch { return memoCarte || ""; }
  return memoCarte;
}
// Les outils de lecture, communs à ChatGDB et à l'Aide. Toujours un texte. « email » : la personne qui parle, dont les droits s'appliquent aux documents.
export async function outilConnaissances(env, nom, e, email) {
  if (estOutilDocument(nom)) return outilDocument(env, email, nom, e);
  if (nom === "chercher_connaissances") { const r = await base(env, "chercher", { q: String(e.requete || "").slice(0, 300), theme: String(e.theme || "") }); return r && r.length ? JSON.stringify(r) : "Aucune fiche ne correspond : essaie d'autres mots, ou carte_connaissances pour voir ce qui existe."; }
  if (nom === "carte_connaissances") { const r = await base(env, "carte", { theme: String(e.theme || "") }); return r && r.length ? JSON.stringify(r).slice(0, 30000) : "Thème inconnu. Sans thème, l'outil donne la liste."; }
  const f = await base(env, "fiche", { id: String(e.id || "").slice(0, 100), section: String(e.section || "") }); if (!f) return "Fiche introuvable : " + String(e.id || "").slice(0, 100) + ". Utilise chercher_connaissances.";
  const src = (f.sources || []).map(x => "- " + (x.titre || "") + (x.pages ? " (p. " + x.pages + ")" : "") + (x.drive ? " https://drive.google.com/file/d/" + x.drive + "/view" : x.url ? " " + x.url : "")).join("\n");
  return "# " + f.titre + " [" + f.theme + "]\n" + (f.resume ? f.resume + "\n\n" : "") + f.contenu.slice(0, 40000) + (src ? "\n\nSources :\n" + src : "") + ((f.liens || []).length ? "\nFiches liées : " + f.liens.join(", ") : "");
}
// Grandes bibliothèques publiques d'images : toute adresse y est permise (même liste d'esprit que images-web.js du dépôt ChatGDB)
const SITES_IMAGES = /(^|\.)(wikimedia\.org|wikipedia\.org|nasa\.gov|esa\.int|esahubble\.org|eso\.org|noaa\.gov|usgs\.gov|bnf\.fr)$/i;
// Image distante, ailleurs : seulement une adresse https vue dans la conversation (résultat de recherche, message), jamais une adresse inventée ou interne.
async function imageDistante(url, permis) {
  url = String(url || "").slice(0, 2000);
  if (!/^https:\/\/[^\s]+$/.test(url)) return "Adresse invalide (https obligatoire).";
  const h = new URL(url).hostname; if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || !h.includes(".") || /\.(internal|local)$/.test(h)) return "Adresse refusée.";
  if (!permis.has(url) && !SITES_IMAGES.test(h)) return "Refusé : cette adresse n'a pas été vue dans la conversation. N'utilise que des adresses d'images issues des résultats de recherche ou données par la personne.";
  const r = await fetch(url, { redirect: "follow", headers: { "user-agent": "ChatGDB/1.0" } });
  const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(new URL(r.url || url).hostname) || !r.ok || !/^image\/(jpeg|png|gif|webp)$/.test(type)) return "Ce n'est pas une image lisible (JPEG, PNG, GIF ou WebP).";
  const buf = new Uint8Array(await r.arrayBuffer()); if (buf.length > 4 * 1024 * 1024) return "Image trop lourde (4 Mo au plus).";
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return [{ type: "image", source: { type: "base64", media_type: type, data: btoa(bin) } }];
}
export async function chatgdbOutil(req, env, json, erreur) {
  const r = await req.json().catch(() => ({}));
  let qui; try { qui = await quiEstCe(env, r.token); } catch (e) { return erreur(e && e.code || 401, "Session expirée : reconnectez-vous."); }
  if (!qui.f) return erreur(403, "ChatGDB est réservé aux membres de la fédération.");
  const e = r.input && typeof r.input === "object" ? r.input : {};
  // Simulation « voir comme » : l'administrateur obtient les documents de la personne simulée, jamais l'inverse.
  let vu = qui; const comme = typeof r.comme === "string" ? r.comme.trim().toLowerCase() : "";
  if (comme && qui.r === "admin" && comme !== qui.e) { try { vu = await quiEstCe(env, null, comme); } catch { return erreur(404, "Adresse inconnue."); } }
  let res;
  try {
    if (estOutilDocument(r.nom)) res = await outilDocument(env, vu.e, r.nom, e);
    else if (r.nom === "signaler_probleme") res = comme ? "Signalement impossible pendant une simulation." : await signaler(env, qui, e);
    else if (!env.CHATGDB) res = "Base de connaissances indisponible.";
    else if (/^(chercher_connaissances|lire_fiche|carte_connaissances)$/.test(r.nom)) res = await outilConnaissances(env, r.nom, e);
    else if (r.nom === "voir_image") res = await imageDistante(e.url, new Set((Array.isArray(r.urls) ? r.urls : []).slice(0, 300).map(u => String(u).slice(0, 2000))));
    else res = "Outil non disponible pour le moment.";
  } catch { res = "Lecture impossible pour le moment."; }
  return json(200, { ok: true, resultat: res, propositions: [], aides: [], depots: [] });
}
