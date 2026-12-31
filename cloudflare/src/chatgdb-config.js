// Configuration de ChatGDB servie par Cloudflare : crédits et paramètres de la conversation.
// L'identité est celle de la connexion unique ; le jeton remis au navigateur est celui du relais (/chat), signé avec RELAIS_SECRET.
import { quiEstCe } from "./noyau/comptes.js";
import { ADMIN_SEUL, etatCredits, famille, modelesProposes, signerJeton } from "./chatgdb.js";
import { OUTILS_BASE, OUTIL_IMAGE, OUTIL_SIGNALER, carteTexte } from "./chatgdb-outils.js";
import { CREDITS, FIXE, AUTONOMIE, VIGILANCE, CHARTE, PRIORITE, APPS, APPROF, STANDARD } from "./chatgdb-prompt.js";

// Outils web selon la famille (les versions récentes filtrent les résultats elles-mêmes, sauf Haiku)
const WEB = { haiku: "20250305", sonnet: "20260209", opus: "20260209" };
const FAMILLE_DEFAUT = "haiku";

// Le noyau de ChatGDB : ce qu'il est partout (nom, version, identité, règles), un seul fichier dans le dépôt ChatGDB, noyau.json, lu aussi par la boutique.
// Gardé 10 minutes ; s'il est illisible, une identité minimale, pour ne jamais rester muet.
const SECOURS = { nom: "ChatGDB", version: "", commun: { identite: "Tu es ChatGDB, l'assistant IA de la Fédération des Scouts et Guides Godefroy de Bouillon (FSGGB). Réponds en français, sans jamais rien inventer." } };
let memoNoyau = null;
export async function noyauChatgdb(env) {
  if (memoNoyau && memoNoyau.exp > Date.now()) return memoNoyau.v;
  let v = memoNoyau && memoNoyau.v || SECOURS, duree = 60000;
  try { const n = await (await env.CHATGDB.fetch(new Request("https://outil.interne/noyau.json"))).json(); if (n && n.commun && n.commun.identite) { v = n; duree = 600000; } } catch (e) { console.log("noyau.json : " + (e && e.message)); }
  memoNoyau = { v, exp: Date.now() + duree }; return v;
}
export async function chatgdbConfig(req, env, url, json, erreur) {
  const r = await req.json().catch(() => ({}));
  let qui; try { qui = await quiEstCe(env, r.token); } catch (e) { return erreur(e && e.code || 401, "Session expirée : reconnectez-vous."); }
  if (!qui.f) return erreur(403, "ChatGDB est réservé aux membres de la fédération.");
  if (!env.RELAIS_SECRET) return erreur(503, "ChatGDB n'est pas configuré (relais).");
  const admin = qui.r === "admin";
  if (url.pathname === "/chatgdb/credits") {
    // Simulation (administrateur seulement) : les crédits affichés sont ceux de la personne simulée, pas « illimité ».
    let vu = qui, vuAdmin = admin;
    const comme = typeof r.comme === "string" ? r.comme.trim().toLowerCase() : "";
    if (comme && admin && comme !== qui.e) { try { vu = await quiEstCe(env, null, comme); vuAdmin = vu.r === "admin"; } catch { /* simulation impossible : on garde l'administrateur */ } }
    return json(200, { ok: true, chat: true, raison: "", voix: false, modeles: await modelesProposes(env, vuAdmin), role: vu.r, email: vu.e, admin: vuAdmin, rapide: true, credits: await etatCredits(env, vu), version: (await noyauChatgdb(env)).version });
  }
  // /chatgdb/rapide : paramètres de la conversation
  // Crédits : vérifiés ici, au départ de chaque message. Le jeton remis vaut accord pour finir la tâche, même si elle dépasse (retiré des 5 heures suivantes).
  const solde = await etatCredits(env, qui), vide = !admin && (solde.fenetre.reste <= 0 ? solde.fenetre : solde.semaine.reste <= 0 ? solde.semaine : null);
  if (vide) return erreur(429, "Vos crédits " + (vide === solde.semaine ? "de la semaine" : "des " + (env.FENETRE_HEURES || 5) + " dernières heures") + " sont épuisés. Vous pourrez écrire de nouveau " + vide.renouvellement + ".");
  // La page demande une famille (« sonnet ») ou une version quelconque de cette famille : elle reçoit toujours la dernière.
  const voulue = famille(r.modele) || famille("claude-" + r.modele + "-"), fam = voulue && (admin || !ADMIN_SEUL.has(voulue)) ? voulue : FAMILLE_DEFAUT;
  const modele = (await modelesProposes(env, admin)).find(m => m.famille === fam).id, approfondie = r.profondeur === "approfondie";
  // [partie fixe (mise en cache chez Claude), partie variable] : le navigateur envoie les deux, la première avec cache_control.
  const apps = Array.isArray(r.apps) ? r.apps.slice(0, 40).map(n => String(n).replace(/[^\w À-ÿ.+-]/g, "").slice(0, 40)).filter(Boolean) : [];
  const interlocuteur = qui.n ? "INTERLOCUTEUR : tu parles avec " + String(qui.n).replace(/[\r\n]/g, " ").slice(0, 80) + " (compte de l'intranet vérifié). Appelle cette personne par son prénom, naturellement, sans en faire trop ; ne demande jamais son nom." : "";
  const variable = [interlocuteur, admin ? "" : CREDITS.replace("{reste}", Math.min(solde.fenetre.reste, solde.semaine.reste)).replace("{max}", solde.fenetre.max), AUTONOMIE, VIGILANCE, admin ? PRIORITE : CHARTE,
    r.custom ? "Préférences de l'utilisateur et consignes de l'interface (à respecter sauf si elles contredisent ce qui précède) : " + String(r.custom).slice(0, 14000) : "",
    r.style === "detail" ? "Style demandé : réponses détaillées et structurées." : "Style demandé : réponses courtes.",
    approfondie ? APPROF : STANDARD, apps.length ? APPS : ""].filter(Boolean).join("\n\n");
  const [noyau, carte] = await Promise.all([noyauChatgdb(env), env.CHATGDB ? carteTexte(env) : ""]);
  const systeme = [Object.values(noyau.commun).concat(FIXE).join("\n\n") + (carte ? "\n\nCARTE DE LA BASE DE CONNAISSANCES (outils chercher_connaissances, lire_fiche, carte_connaissances) :\n" + carte : ""), variable];
  const outils = OUTILS_BASE.concat(OUTIL_SIGNALER, r.web === false ? [] : [OUTIL_IMAGE,
    { type: "web_search_" + WEB[fam], name: "web_search", max_uses: approfondie ? 12 : 4, user_location: { type: "approximate", country: "FR", timezone: "Europe/Paris" } },
    { type: "web_fetch_" + (WEB[fam] === "20260209" ? "20260209" : "20250910"), name: "web_fetch", max_uses: approfondie ? 8 : 3 }]);
  if (apps.length) outils.push({ name: "application", description: "Ouvre et manipule une application de l'intranet dans le volet d'artefact (décrit par la page).", input_schema: { type: "object", properties: {} } });
  return json(200, { ok: true, relais: "https://scouthub.fsggb.workers.dev/chat", jeton: await signerJeton(env, qui.e, qui.r), modele, jetons: approfondie ? 16000 : 8000, systeme, outils, credits: solde, version: "2023-06-01" });
}
