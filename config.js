// Réglages publics du portail (aucune clé secrète ici). Le même code sert fsggb.github.io/intranet et intranet.fsggb.workers.dev, avec les mêmes serveurs.
// Identifiant client Google (« Intranet general - Web ») : le même que GOOGLE_CLIENT_ID des serveurs (cloudflare/auth/wrangler.jsonc).
window.SCOUTHUB_GOOGLE_CLIENT_ID = "746804418411-qp582kgsv182ljo33vs0hh3dbcu75kie.apps.googleusercontent.com";
// Serveurs (cloudflare/) : identité et contenu ; inscriptions (chiffrées) ; ChatGDB et messagerie d'aide.
window.SCOUTHUB_AUTH_API = "https://auth.fsggb.workers.dev";
window.SCOUTHUB_DONNEES_API = "https://donnees.fsggb.workers.dev";
window.SCOUTHUB_CHAT_API = "https://scouthub.fsggb.workers.dev";
window.SCOUTHUB_API = window.SCOUTHUB_AUTH_API;   // ancien nom, encore lu par ScoutMap
// Site qui sert les images et les documents du Drive, et où le portail pose un cookie de session.
window.SCOUTHUB_INTRANET = "intranet.fsggb.workers.dev";
// Contrôle anti-robot Cloudflare Turnstile : clé PUBLIQUE du widget (vide = contrôle désactivé). Voir docs/anti-robot.md.
window.SCOUTHUB_TURNSTILE = "0x4AAAAAAG_tV0GN6uHb-bK-";
// ChatGDB : valeurs affichées avant la réponse du serveur (1 crédit ≈ une question courte ; limites par 5 heures et par semaine).
window.SCOUTHUB_CHATGDB = { live: false, windowHours: 5, windowCredits: 100, weekCredits: 120 };
// Applications : la feuille « Outils » du classeur est la SEULE liste, il n'y en a aucune ici. SCOUTHUB_APPS reste lisible pour les applications qui
// s'en servent (ChatGDB) : c'est la dernière vue de la feuille reçue par la personne connectée (common.js, « scouthub.outils »).
Object.defineProperty(window, "SCOUTHUB_APPS", { configurable: true, get() {
  try { return (JSON.parse(localStorage.getItem("scouthub.outils") || "null") || {}).outils.filter(t => t.lien && !t.masque).map(t => ({ group: t.sectionTitre || "", name: t.nom, desc: t.desc || "", url: window.Hub ? Hub.adresseOutil(t.lien) : t.lien, icon: t.image || "", local: !!t.local })); } catch { return []; }
} });
