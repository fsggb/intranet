// Serveur « scouthub » (scouthub.fsggb.workers.dev) : ChatGDB, messagerie d'aide et services de ScoutMap. Ce fichier ne fait que l'aiguillage.
// L'identité et le contenu du portail sont sur le Worker « auth » ; les règles communes (sessions, rôles, réponses) dans noyau/.
//
//   Adresse                                Module               Rôle
//   /chatgdb/credits, /chatgdb/rapide      chatgdb-config.js    Crédits et paramètres de la conversation
//   /chatgdb/outil                         chatgdb-outils.js    Outils de l'assistant (base de connaissances, images…)
//   /chat, /credits, /claude/modeles, /dictee   chatgdb.js      Relais Claude, crédits, dictée vocale
//   (documents)                            documents.js         Recherche et lecture des documents de l'intranet (outils de ChatGDB et de l'Aide)
//   /fiches/*                              fiches.js            Brouillons de connaissances (ChatGDB → GitHub → administrateur)
//   /aide/*                                messagerie.js        Messagerie d'aide
//   /fichiers/*                            fichiers.js          « Mes fichiers » : documents de chaque personne
//   /ign/*, /scan25/*, /lien, /direct/*    cartes.js, liens.js, partage.js   ScoutMap : fonds IGN, liens courts, partage en direct
//   (toutes les 15 minutes)                synchro.js           Synchronisation des applications ; purge nocturne de l'aide
//
// Secrets : ANTHROPIC_KEY (clé Claude), RELAIS_SECRET (signature du jeton du relais).
import { enc, hex } from "./noyau/base.js";
import { serveur } from "./noyau/http.js";
import { verifierJeton, famille, ADMIN_SEUL, MAX_JETONS, modelesProposes, etatCredits, enregistrer, cleClaude, envoyerClaude, dicteeServeur } from "./chatgdb.js";
import { fiches } from "./fiches.js";
import { jetonCartes, tuileIgn } from "./cartes.js";
import { lienCourt } from "./liens.js";
import { direct, Partage } from "./partage.js";
import { lancerSynchro } from "./synchro.js";
import { chatgdbConfig } from "./chatgdb-config.js";
import { chatgdbOutil } from "./chatgdb-outils.js";
import { indexer } from "./documents.js";
import { messagerie, purgerAide } from "./messagerie.js";
import { Fichiers, fichiers, purgerFichiers } from "./fichiers.js";

export { Partage, Fichiers };

function lecture({ req, env, ctx, url, chemin }) {
  if (chemin.startsWith("/direct/")) return direct(req, env, url);
  if (chemin === "/lien") return lienCourt(req, env, url);
  if (chemin.startsWith("/ign/") || chemin.startsWith("/scan25/")) return tuileIgn(req, env, ctx, url);
}
async function traiter({ req, env, ctx, url, chemin, entetes, json, erreur }) {
  // Identité par le jeton de session (dans le corps)
  if (chemin === "/chatgdb/credits" || chemin === "/chatgdb/rapide") return chatgdbConfig(req, env, url, json, erreur);
  if (chemin === "/chatgdb/outil") return chatgdbOutil(req, env, json, erreur);
  if (chemin.startsWith("/aide/")) return messagerie(req, env, ctx, url, json, erreur);
  if (chemin.startsWith("/fichiers/")) return fichiers(req, env, url, entetes, json);
  if (chemin === "/ign/jeton") return jetonCartes(req, env, json, erreur);   // page exportée par ScoutMap (ouverte à toutes nos pages, sans compte)
  // Identité par le jeton du relais (45 minutes), remis par /chatgdb/rapide
  const qui = await verifierJeton(req.headers.get("x-scouthub-jeton"), env.RELAIS_SECRET);
  if (!qui) return erreur(401, "Session ScoutHub invalide ou expirée : rechargez la page.");
  const admin = qui.r === "admin";

  if (chemin === "/dictee") return dicteeServeur(req, env, qui, admin, json, erreur);
  if (chemin.startsWith("/fiches/")) return admin ? fiches(req, env, url, qui, json, erreur) : erreur(403, "Réservé à l'administrateur.");
  if (chemin === "/claude/modeles") return json(200, { ok: true, modeles: await modelesProposes(env, admin) });
  if (chemin === "/credits") return json(200, { ok: true, ...(await etatCredits(env, qui)) });

  if (chemin === "/chat" || chemin === "/") {
    if (!admin) {
      const etat = await etatCredits(env, qui);
      // Le jeton n'est remis que s'il reste des crédits (chatgdb-config.js) : la tâche commencée peut finir. Coupe-circuit au-delà d'une fenêtre entière de dépassement.
      if (Math.max(etat.fenetre.depasse, etat.semaine.depasse) >= etat.fenetre.max) return erreur(429, "Cette tâche a dépassé deux fois vos crédits : elle est arrêtée ici.");
    }
    let corps; try { corps = await req.json(); } catch { return erreur(400, "Requête invalide."); }
    const fam = famille(corps.model);
    if (!fam || !/^claude-[a-z]+-[0-9][0-9a-z.\-]*$/.test(corps.model)) return erreur(400, "Modèle non autorisé.");
    if (ADMIN_SEUL.has(fam) && !admin) return erreur(403, "Ce modèle est réservé à l'administrateur.");
    corps.max_tokens = Math.min(+corps.max_tokens || 2000, MAX_JETONS);
    corps.stream = true;
    corps.metadata = { user_id: hex(await crypto.subtle.digest("SHA-256", enc.encode(String(qui.e)))).slice(0, 32) };   // identifiant opaque
    // La clé vient du Secrets Store du compte (liaison avec .get()) ou d'un secret propre au Worker (texte)
    const cle = await cleClaude(env);
    if (!cle) return erreur(503, "Clé Claude absente du serveur Cloudflare.");
    const res = await envoyerClaude(env, cle, corps);   // choisit la dernière version de la famille et met corps.model à jour
    if (!res.ok || !res.body) return new Response(res.body, { status: res.status, headers: { ...entetes, "content-type": res.headers.get("content-type") || "application/json" } });
    const [pourNavigateur, pourCompte] = res.body.tee();
    ctx.waitUntil(enregistrer(env, qui.e, corps.model, pourCompte).catch(() => {}));
    return new Response(pourNavigateur, { status: 200, headers: { ...entetes, "content-type": "text/event-stream", "cache-control": "no-store", "x-modele": corps.model, "Access-Control-Expose-Headers": "x-modele" } });
  }
}

export default {
  ...serveur({ service: "scouthub", lecture, traiter }),
  // Déclencheur régulier (toutes les 15 minutes, voir wrangler.jsonc) : lance le workflow « Synchroniser les applications » de ScoutHub.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(lancerSynchro(env));
    ctx.waitUntil(indexer(env).catch(e => console.log("documents : " + (e && e.message || e))));   // texte des documents de l'intranet, pour ChatGDB
    const d = new Date(event.scheduledTime || Date.now());
    if (d.getUTCHours() === 2 && d.getUTCMinutes() < 15) ctx.waitUntil(purgerFichiers(env).catch(e => console.log("purge des fichiers : " + (e && e.message || e))));
    if (d.getUTCHours() === 2 && d.getUTCMinutes() < 15) ctx.waitUntil(purgerAide(env, d.getTime()).catch(e => console.log("purge de l'aide : " + (e && e.message || e))));
  }
};
