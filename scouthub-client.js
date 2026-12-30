/*
 * Client de l'intranet, chargé dans les applications de la fédération publiées sur le même site (fsggb.github.io) :
 *   <script src="/intranet/scouthub-client.js" data-app="MonAppli"></script>
 * Il n'affiche rien, n'intercepte rien et n'envoie rien de lui-même. Une seule connexion pour tout le site :
 *   ScoutHub.connecte()               → vrai si une session est ouverte
 *   await ScoutHub.utilisateur()      → { email, role, name } ou null (dernier profil connu, sans réseau)
 *   await ScoutHub.verifier()         → le même, vérifié auprès du serveur (null si la session est finie)
 *   ScoutHub.seConnecter()            → page de connexion, puis retour automatique ici
 *   await ScoutHub.seDeconnecter()    → déconnecte partout
 *   ScoutHub.surChangement(fn)        → fn(utilisateur) quand on se connecte ou se déconnecte (même dans un autre onglet)
 * Le travail est fait par noyau.js, chargé seulement au premier appel au serveur. Application sur un autre site : sso.js (docs/connexion-unifiee.md).
 */
(() => {
  "use strict";
  if (window.ScoutHub) return;
  const script = document.currentScript, BASE = script && script.src ? new URL(".", script.src).href : location.origin + "/intranet/";
  const lire = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const connecte = () => !!lire("scouthub.token"), profil = () => { try { return connecte() ? JSON.parse(lire("scouthub.user") || "null") : null; } catch { return null; } };
  const charger = nom => new Promise((ok, ko) => document.head.append(Object.assign(document.createElement("script"), { src: BASE + nom, onload: ok, onerror: () => ko(new Error("Intranet injoignable.")) })));
  const ready = window.SCOUTHUB_AUTH_API ? Promise.resolve() : charger("config.js").catch(() => {});
  let enCours = null;
  const noyau = () => window.Noyau ? Promise.resolve(window.Noyau) : enCours || (enCours = ready.then(() => charger("noyau.js")).then(() => window.Noyau).catch(e => { enCours = null; throw e; }));
  window.ScoutHub = {
    app: (script && script.dataset.app) || document.title || "Application", hubUrl: BASE, ready, connecte,
    jeton: () => lire("scouthub.token"),
    utilisateur: async () => profil(),
    async verifier() {
      if (!connecte()) return null; const n = await noyau();
      try { const { user } = await n.action("me"); n.garderProfil(user); return user; } catch (e) { if (!e.expiree) throw e; n.session.fermer(); return null; }
    },
    seConnecter(retour) {
      const ici = (retour || location.pathname + location.search).replace(new URL(BASE).pathname, "");
      location.href = BASE + "index.html?connexion=1&next=" + encodeURIComponent(ici);
    },
    async seDeconnecter() { const n = await noyau(); try { await n.action("logout"); } catch { /* sans réseau : la session est au moins oubliée ici */ } n.session.fermer(); },
    surChangement(fn) { addEventListener("storage", e => { if (e.key === "scouthub.token" || e.key === "scouthub.user") fn(profil()); }); },
    appel: async (action, donnees) => (await noyau()).action(action, donnees),
    loggedIn: connecte, user: async () => profil()   // anciens noms
  };
})();
