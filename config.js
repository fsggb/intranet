// Identifiant client OAuth « Application Web » du projet Google Cloud (identifiant PUBLIC, pas une clé secrète).
// Tant qu'il est vide, le bouton « Continuer avec Google » reste masqué.
// Nouveau client « Intranet general - Web » (projet intranet-general) : doit correspondre au GOOGLE_CLIENT_ID du
// Worker Cloudflare (cloudflare/wrangler.jsonc), qui vérifie le jeton. Site de test uniquement sur cette branche :
// la production (main) garde encore l'ancien client, utilisé par Apps Script (backend/Code.gs), inchangé.
// DEUX MODES, choisis par l'adresse du site (le même code sert les deux) :
//  - version GitHub (fsggb.github.io) : fonctionne SEULE, comme avant la migration : connexion par Apps Script (ancien client Google),
//    aucune dépendance à Cloudflare, aucune donnée sensible (inscriptions, documentation dynamique) ;
//  - intranet (Cloudflare, tout autre nom) : connexion unique par le Worker « auth », données sensibles, outils dynamiques.
window.SCOUTHUB_LEGACY = false;   // plus de mode « GitHub seul » : GitHub Pages et Cloudflare servent le même site, avec le même serveur (Cloudflare)
window.SCOUTHUB_GOOGLE_CLIENT_ID = "746804418411-qp582kgsv182ljo33vs0hh3dbcu75kie.apps.googleusercontent.com";
// ChatGDB : assistant IA de la fédération. « live: false » = interface seule, envoi désactivé.
// Crédits (unité : 1 crédit ≈ une question courte). Limites glissantes façon Claude : une par session de 5 heures
// et une par semaine. Les valeurs sont des points de départ à ajuster ; voir ChatGDB/docs/projet-chatgdb.md.
window.SCOUTHUB_CHATGDB = {
  live: false,
  windowHours: 5, windowCredits: 60, weekCredits: 120,
  // Crédits gagnés en utilisant les outils : 1 crédit par tranche de 5 minutes d'activité réelle, plafonné par semaine.
  earn: { minutes: 5, credits: 1, weekCap: 40 }
};
// Adresse du déploiement Apps Script (backend/Code.gs), terminée par /exec. Sert encore tout ce qui n'est pas
// l'identité (portail, ChatGDB, boutique…) : voir cloudflare/MIGRATION.md.
window.SCOUTHUB_API = "https://auth.fsggb.workers.dev";   // le serveur Apps Script d'origine est abandonné : tout passe par Cloudflare
// Identité (Google, code, comptes) : Worker d'identité auth.fsggb.workers.dev (cloudflare/auth/, code de cloudflare/src/identite/), qui remplace Apps Script
// pour ces actions précises. Common.js route automatiquement vers l'une ou l'autre adresse selon l'action appelée.
window.SCOUTHUB_AUTH_API = "https://auth.fsggb.workers.dev";
// Intranet servi par Cloudflare (cloudflare/intranet/) : après une connexion, le portail y pose le cookie de session (Hub.sessionIntranet).
window.SCOUTHUB_INTRANET = "intranet.fsggb.workers.dev";   // en mode GitHub, aucune des adresses Cloudflare ci-dessus n'est utilisée
// Miroir chiffré des feuilles Google (cloudflare/donnees/) : administrateur seul, après confirmation Google.
window.SCOUTHUB_DONNEES_API = "https://donnees.fsggb.workers.dev";
window.SCOUTHUB_CHAT_API = "https://scouthub.fsggb.workers.dev";   // ChatGDB sans Apps Script (crédits, paramètres de conversation)
// Contrôle anti-robot Cloudflare Turnstile : clé PUBLIQUE du widget (vide = contrôle désactivé). Voir docs/anti-robot.md.
window.SCOUTHUB_TURNSTILE = "";
// Applications : la feuille « Outils » du classeur est la SEULE liste, il n'y en a aucune ici. SCOUTHUB_APPS reste lisible pour les applications qui
// s'en servent (ChatGDB) : c'est la dernière vue de la feuille reçue par la personne connectée (common.js, « scouthub.outils »).
Object.defineProperty(window, "SCOUTHUB_APPS", { configurable: true, get() {
  try { return (JSON.parse(localStorage.getItem("scouthub.outils") || "null") || {}).outils.filter(t => t.lien && !t.masque).map(t => ({ group: t.sectionTitre || "", name: t.nom, desc: t.desc || "", url: window.Hub ? Hub.adresseOutil(t.lien) : t.lien, icon: t.image || "", local: !!t.local })); } catch { return []; }
} });
