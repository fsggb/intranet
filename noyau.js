// Noyau du navigateur : LE seul endroit qui connaît la session, les rôles, la signature de l'appareil et les adresses des serveurs.
// N'affiche rien. Utilisé par le portail (common.js), ChatGDB et les applications (scouthub-client.js) ; mode d'emploi : docs/noyau.md.
//
//   Noyau.session.jeton()                       session en cours ("" si personne) ; .ouvrir(jeton) ; .fermer()
//   Noyau.profil() / Noyau.garderProfil(u)      dernier profil connu (celui de la simulation pendant une simulation)
//   Noyau.simulation.adresse()                  « voir le site comme » (administrateur, cet onglet seulement)
//   Noyau.auMoins(role, "chef_unite")           droits d'un rôle
//   await Noyau.action("outils", { … })         une action de la table ACTIONS
//   await Noyau.appeler("donnees", "/donnees/moi", { … })   une adresse d'un serveur
//
// Une erreur porte : message (affichable), statut, reseau (panne, à ne pas confondre avec une déconnexion), expiree (session terminée).
(() => {
  "use strict";
  if (window.Noyau) return;
  const RACINE = new URL(".", document.currentScript.src);
  const SERVEURS = { auth: () => window.SCOUTHUB_AUTH_API, donnees: () => window.SCOUTHUB_DONNEES_API, chat: () => window.SCOUTHUB_CHAT_API };
  // Adresses dont la demande doit être signée par l'appareil : même règle que SIGNEES dans cloudflare/src/auth.js (contrôlé par scripts/verifier-routes.mjs).
  const SIGNEES = /^\/auth\/(admin\/|assistants(\/|$)|cellule$|ligne\/|entree\/|outil\/|outils\/disposer$|textes\/ecrire$|journal$|habilites$|sessions\/)/;
  const ACTIONS = {
    // connexion et profil
    google: "/auth/google", codeDemander: "/auth/code/demander", codeVerifier: "/auth/code/verifier", me: "/auth/me", logout: "/auth/logout", profil: "/auth/profil", prefs: "/auth/prefs", prefEcrire: "/auth/prefs/ecrire", sessionsFermer: "/auth/sessions/fermer",
    // applications reliées
    echange: "/auth/echange/emettre", appCode: "/auth/app/code", appListe: "/auth/app/liste", appRevoquer: "/auth/app/revoquer",
    // contenu piloté par la feuille
    outils: "/auth/outils", entrees: "/auth/entrees", menu: "/auth/menu", rubrique: "/auth/rubrique", document: "/auth/document", textes: "/auth/textes", portailLire: "/auth/portail/lire",
    outilsDisposer: "/auth/outils/disposer", outilModifier: "/auth/outil/modifier", entreeEcrire: "/auth/entree/ecrire", entreeSupprimer: "/auth/entree/supprimer", texteEcrire: "/auth/textes/ecrire", ligneAjouter: "/auth/ligne/ajouter", cellule: "/auth/cellule",
    // partage aux assistants
    assistants: "/auth/assistants", assistantAjouter: "/auth/assistants/ajouter", assistantRetirer: "/auth/assistants/retirer",
    // administration
    groupes: "/auth/admin/groupes", adminArbre: "/auth/admin/arbre", adminDroits: "/auth/admin/droits", adminComptes: "/auth/admin/comptes", adminCompte: "/auth/admin/compte", adminList: "/auth/admin/list", adminSetRole: "/auth/admin/role", adminDelete: "/auth/admin/delete", adminDeconnecter: "/auth/admin/deconnecter", journal: "/auth/journal",
    // ChatGDB
    credits: ["chat", "/chatgdb/credits"], rapide: ["chat", "/chatgdb/rapide"], outil: ["chat", "/chatgdb/outil"]
  };

  // ---------- mémoire du navigateur (jamais d'erreur : navigation privée, stockage plein…) ----------
  const memoire = zone => ({
    lire: k => { try { return zone().getItem(k); } catch { return null; } },
    ecrire: (k, v) => { try { v == null || v === "" ? zone().removeItem(k) : zone().setItem(k, v); } catch { /* sans importance */ } },
    json(k) { try { return JSON.parse(zone().getItem(k) || "null"); } catch { return null; } }
  });
  const site = memoire(() => localStorage), onglet = memoire(() => sessionStorage);

  // ---------- erreurs ----------
  const erreur = (message, plus) => Object.assign(new Error(message), plus);
  const panne = () => erreur(navigator.onLine === false ? "Vous êtes hors ligne : cette action demande le réseau." : "Serveur injoignable.", { reseau: true });

  // ---------- session, profil, simulation ----------
  const JETON = "scouthub.token", PROFIL = "scouthub.user", LIE = "scouthub.lie", SIM = "scouthub.simule", SIM_PROFIL = "scouthub.simule.user";
  const DE_LA_SESSION = [JETON, PROFIL, LIE, "scouthub.portail.vue", "scouthub.outils", "scouthub.accueil"];   // oubliés à la déconnexion
  const session = {
    jeton: () => site.lire(JETON) || "",
    ouvrir(j) { site.ecrire(JETON, j); lierAppareil(); },
    fermer() { DE_LA_SESSION.forEach(k => site.ecrire(k, null)); }
  };
  // La simulation vit dans l'onglet, jamais sur disque ; le profil simulé n'écrase JAMAIS le vrai.
  const simulation = {
    adresse: () => onglet.lire(SIM) || "",
    async entrer(email) {
      const e = String(email || "").trim().toLowerCase(); if (!e) throw erreur("Choisissez une adresse.");
      onglet.ecrire(SIM, e); onglet.ecrire(SIM_PROFIL, null);
      try { onglet.ecrire(SIM_PROFIL, JSON.stringify((await action("profil", { comme: e })).user)); } catch (x) { onglet.ecrire(SIM, null); throw x; }   // vérifiée par le serveur avant de rien changer
    },
    quitter() { onglet.ecrire(SIM, null); onglet.ecrire(SIM_PROFIL, null); }
  };
  const profil = () => simulation.adresse() ? onglet.json(SIM_PROFIL) : session.jeton() ? site.json(PROFIL) : null;
  const garderProfil = u => simulation.adresse() ? onglet.ecrire(SIM_PROFIL, u && JSON.stringify(u)) : site.ecrire(PROFIL, u && JSON.stringify(u));

  // ---------- rôles (même ordre que cloudflare/src/noyau/roles.js) ----------
  const ROLES = ["adherent", "parent", "chef_unite", "chef_groupe", "equipe_nationale", "admin"];
  const normRole = r => ROLES.includes(r) ? r : "adherent";   // « membre » : ancien nom d'« adherent »
  const auMoins = (role, minimum) => ROLES.indexOf(normRole(role)) >= ROLES.indexOf(normRole(minimum));

  // ---------- appareil lié (docs/protection-des-donnees.md) ----------
  // Paire de clés fabriquée sur cet appareil ; la partie privée ne peut être ni lue ni copiée, même par un script : un jeton de session volé ne donne
  // accès ni aux inscriptions, ni aux comptes. Même calcul dans cloudflare/src/noyau/appareil.js.
  const b64url = octets => btoa(String.fromCharCode(...new Uint8Array(octets))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  let cleEnCours = null, liaison = null, decalage = 0;
  const cleAppareil = () => cleEnCours || (cleEnCours = (async () => {
    const attendre = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
    const ouvrir = indexedDB.open("scouthub-appareil", 1); ouvrir.onupgradeneeded = () => ouvrir.result.createObjectStore("cles");
    const b = await attendre(ouvrir), lire = () => attendre(b.transaction("cles").objectStore("cles").get("k"));
    let k = await lire();
    if (!k) {
      const n = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
      try { await attendre(b.transaction("cles", "readwrite").objectStore("cles").add(n, "k")); } catch { /* un autre onglet vient de la créer */ }
      k = await lire();
    }
    b.close(); return k;
  })().catch(e => { cleEnCours = null; throw e; }));
  // Confie la partie publique au serveur, une fois par session (le marqueur ne contient que la fin du jeton).
  function lierAppareil() {
    const t = session.jeton(); if (!t || !SERVEURS.auth() || !window.indexedDB || !window.crypto || !crypto.subtle) return Promise.resolve();
    const marque = t.slice(-10); if (site.lire(LIE) === marque) return Promise.resolve();
    if (liaison && liaison.t === t) return liaison.p;
    const p = (async () => {
      const { x, y } = await crypto.subtle.exportKey("jwk", (await cleAppareil()).publicKey);
      const r = await poster(SERVEURS.auth() + "/auth/cle/lier", JSON.stringify({ token: t, cle: { x, y } }));
      if ((await r.json()).ok) site.ecrire(LIE, marque); else liaison = null;
    })().catch(() => { liaison = null; });
    liaison = { t, p }; return p;
  }
  async function signer(chemin, donnees) {
    const corps = JSON.stringify(donnees);
    try {
      await lierAppareil();
      const t = Date.now() + decalage, s = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, (await cleAppareil()).privateKey, new TextEncoder().encode(t + "\n" + chemin + "\n" + corps));
      return corps.slice(0, -1) + "," + JSON.stringify({ preuve: { t, s: b64url(s) } }).slice(1);
    } catch { return corps; }   // navigateur sans coffre de clés : le serveur décide
  }

  // ---------- appels aux serveurs ----------
  // « text/plain » : évite au navigateur une demande d'autorisation préalable à chaque appel (un aller-retour de moins).
  const poster = (adresse, body, signal) => fetch(adresse, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, cache: "no-store", signal });
  // Réponse brute (documents, flux). Les demandes sensibles sont signées ; si l'horloge de l'appareil est décalée, le serveur donne l'heure juste et un second essai suffit.
  async function envoyer(serveur, chemin, corps, { signal } = {}) {
    const base = SERVEURS[serveur](); if (!base) throw erreur("Le serveur de l’intranet n’est pas configuré.");
    const donnees = { token: session.jeton() || null, ...corps }, signee = serveur === "donnees" || (serveur === "auth" && SIGNEES.test(chemin));
    const envoi = async () => { const texte = signee ? await signer(chemin, donnees) : JSON.stringify(donnees); try { return await poster(base + chemin, texte, signal); } catch (e) { throw e && e.name === "AbortError" ? e : panne(); } };
    const r = await envoi(); if (!signee || r.status !== 403) return r;
    const o = await r.clone().json().catch(() => null), code = o && o.error && o.error.code;
    if (code === "heure") { decalage = +o.error.heure - Date.now(); return envoi(); }
    if (code === "appareil") site.ecrire(LIE, null);
    return r;
  }
  async function appeler(serveur, chemin, corps, options) {
    const r = await envoyer(serveur, chemin, corps, options), o = await r.json().catch(() => null);
    if (o && o.ok) return o;
    if (!o || r.status >= 500) throw erreur(o && o.error && o.error.message || "Le serveur ne répond pas correctement : réessayez dans un instant.", { statut: r.status, reseau: true });   // panne du serveur : comme une coupure
    const message = o.error && o.error.message || o.error || "Erreur.";
    throw erreur(message, { statut: r.status, code: o.error && o.error.code, expiree: /Session expirée/.test(message) });
  }
  // Lectures qui acceptent « comme » (le serveur le refuse à tout autre que l'administrateur, et jamais sur une écriture).
  const COMME = new Set(["outils", "entrees", "menu", "rubrique", "document", "outil", "credits"]);
  async function action(nom, donnees = {}) {
    const a = ACTIONS[nom]; if (!a) throw erreur("Fonction indisponible.");
    const comme = simulation.adresse();
    if (comme && nom === "me") return { ok: true, user: (await action("profil", { comme })).user };
    if (comme && COMME.has(nom) && !donnees.comme) donnees = { ...donnees, comme };
    const o = Array.isArray(a) ? await appeler(a[0], a[1], donnees) : await appeler("auth", a, donnees);
    if (nom === "outils" && !donnees.comme) site.ecrire("scouthub.outils", JSON.stringify({ t: Date.now(), outils: o.outils }));   // liste de la feuille, pour les menus et ChatGDB
    return o;
  }

  const intranet = () => window.SCOUTHUB_INTRANET || "", surIntranet = () => !!intranet() && location.hostname === intranet();
  window.Noyau = Object.freeze({ RACINE, session, profil, garderProfil, simulation, ROLES, normRole, auMoins, ACTIONS, action, appeler, envoyer, lierAppareil, erreur, panne, site, onglet, intranet, surIntranet });
  if (session.jeton()) setTimeout(lierAppareil, 800);
})();
