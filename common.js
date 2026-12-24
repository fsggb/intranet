// Socle commun des pages ScoutHub : session, appels au serveur, barre de navigation.
(() => {
  "use strict";
  // Copies des images du Drive (version GitHub, sans serveur) : « chemin du Drive en minuscules » → fichier du dépôt.
  const IMAGES_LOCALES = {"images/accueil_images/3.documentation.jpg": "images/Accueil_Images-3.Documentation.webp", "images/accueil_images/4.image.082418.jpg": "images/Accueil_Images-4.Image.082418.webp", "images/accueil_images/5.image.121659.jpg": "images/Accueil_Images-5.Image.121659.webp", "images/menu_images/gestion_unite": "images/Menu_images-Gestion_unite.webp", "images/menu_images/comptabilité": "images/Menu_images-Comptabilite.webp", "images/menu_images/procuration": "images/Menu_images-Procuration.webp", "images/menu_images/contact_unite": "images/Menu_images-Contact_unite.webp", "images/menu_images/agenda": "images/Menu_images-Agenda.webp", "images/menu_images/préparation de raids.jpg": "images/Menu_images-Preparation_de_raids.webp"};
  const TOKEN_KEY = "scouthub.token";
  const store = {
    get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
    set: v => { try { v ? (localStorage.setItem(TOKEN_KEY, v), lierAppareil()) : (localStorage.removeItem(TOKEN_KEY), localStorage.removeItem("scouthub.user"), localStorage.removeItem("scouthub.portail.vue"), localStorage.removeItem("scouthub.outils"), localStorage.removeItem("scouthub.accueil"), localStorage.removeItem("scouthub.lie")); } catch {} }
  };
  // Racine du portail (adresse de ce script), pour que les pages dans des sous-dossiers (ChatGDB) retrouvent index.html.
  const ROOT = new URL(".", document.currentScript.src);
  const USER_KEY = "scouthub.user";
  // Simulation (administrateur) : « voir le site comme » une adresse. L'état vit dans sessionStorage (cet onglet seulement, jamais
  // sur disque) ; le profil simulé est gardé à part et n'écrase JAMAIS le profil réel mis en cache.
  const SIM_KEY = "scouthub.simule", SIM_USER = "scouthub.simule.user";
  const simule = () => { try { return sessionStorage.getItem(SIM_KEY) || ""; } catch { return ""; } };
  const cachedUser = () => { try { if (simule()) return JSON.parse(sessionStorage.getItem(SIM_USER) || "null"); return store.get() ? JSON.parse(localStorage.getItem(USER_KEY) || "null") : null; } catch { return null; } };
  const cacheUser = u => { try { if (simule()) { u ? sessionStorage.setItem(SIM_USER, JSON.stringify(u)) : sessionStorage.removeItem(SIM_USER); return; } u ? localStorage.setItem(USER_KEY, JSON.stringify(u)) : localStorage.removeItem(USER_KEY); } catch {} };
  // Lectures qui acceptent « comme » (le serveur le refuse à tout autre que l'administrateur, et ne l'accepte jamais sur une écriture).
  const LEGACY_APPS_SCRIPT = new Set(["google", "codeDemander", "codeVerifier", "me", "logout", "adminList", "adminSetRole", "adminDelete"]);   // actions d'identité que l'ancien serveur sait faire
  const LECTURES_COMME = new Set(["outils", "entrees", "menu", "rubrique", "credits"]);
  // « adherent » remplace l'ancien « membre » (même rôle de base, nouveau nom) ; les comptes encore enregistrés sous
  // l'ancien nom sont traités comme « adherent » ci-dessous (normRole), indépendamment de la mise à jour du serveur.
  const ROLE_LABELS = { adherent: "Adhérent", parent: "Parent", chef_unite: "Chef d’unité", chef_groupe: "Chef de groupe", equipe_nationale: "Équipe nationale", admin: "Administrateur" };
  const ROLE_ORDER = ["adherent", "parent", "chef_unite", "chef_groupe", "equipe_nationale", "admin"];
  // Mention à côté du logo (fixe, ne change pas d'une page à l'autre — reprend « ACCES CHEFS » de l'ancien
  // intranet) : le rôle décide, pas le type de compte. « parent » = accès famille ; les rôles d'encadrement =
  // accès chefs ; le reste (compte Google ou e-mail @fsggb.fr sans rôle particulier) = accès membre.
  const ACCES_LABELS = { adherent: "ACCÈS MEMBRE", parent: "ACCÈS FAMILLE", chef_unite: "ACCÈS CHEFS", chef_groupe: "ACCÈS CHEFS", equipe_nationale: "ACCÈS CHEFS", admin: "ACCÈS ADMIN" };
  const normRole = r => (!r || r === "membre" || r === "user" ? "adherent" : (ROLE_ORDER.includes(r) ? r : "adherent"));
  const $ = id => document.getElementById(id);
  const say = (el, text, err = false) => { if (!el) return; el.textContent = text; el.classList.toggle("error", err); };

  // Applications masquées par la personne elle-même (icône ✕ sur l'accueil) : choix propre à cet appareil,
  // indépendant de la mise en page que l'administrateur enregistre pour tout le monde (portail.js/admin-portail.js).
  const PERSO_KEY = "scouthub.masquees.perso";
  const mesMasquees = () => { try { const l = JSON.parse(localStorage.getItem(PERSO_KEY) || "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
  const masquePerso = id => mesMasquees().includes(id);
  const toggleMasquePerso = id => { const l = mesMasquees(), i = l.indexOf(id); if (i >= 0) l.splice(i, 1); else l.push(id); try { localStorage.setItem(PERSO_KEY, JSON.stringify(l)); } catch {} };

  // ---------- appareil lié (voir docs/protection-des-donnees.md) ----------
  // Paire de clés fabriquée sur cet appareil ; la partie privée ne peut être ni lue ni copiée, même par un script. Les demandes sensibles
  // sont signées : un jeton de session volé ne donne accès ni aux inscriptions, ni aux comptes. Même calcul dans cloudflare/src/noyau/appareil.js.
  const LIE = "scouthub.lie", b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const SIGNEES = /^\/auth\/(admin\/|assistants(\/|$)|cellule$|ligne\/|entree\/|outil\/|outils\/disposer$|textes\/ecrire$|journal$|habilites$|sessions\/)/;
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
    const t = store.get(); if (!t || !window.SCOUTHUB_AUTH_API || !window.indexedDB || !window.crypto || !crypto.subtle) return Promise.resolve();
    const marque = t.slice(-10); try { if (localStorage.getItem(LIE) === marque) return Promise.resolve(); } catch {}
    if (liaison && liaison.t === t) return liaison.p;
    const p = (async () => {
      const { x, y } = await crypto.subtle.exportKey("jwk", (await cleAppareil()).publicKey);
      const r = await fetch(window.SCOUTHUB_AUTH_API + "/auth/cle/lier", { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ token: t, cle: { x, y } }) });
      if ((await r.json()).ok) { try { localStorage.setItem(LIE, marque); } catch {} } else liaison = null;
    })().catch(() => { liaison = null; });
    liaison = { t, p }; return p;
  }
  async function signer(chemin, data) {
    const corps = JSON.stringify(data);
    try {
      await lierAppareil();
      const t = Date.now() + decalage, s = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, (await cleAppareil()).privateKey, new TextEncoder().encode(t + "\n" + chemin + "\n" + corps));
      return corps.slice(0, -1) + "," + JSON.stringify({ preuve: { t, s: b64u(s) } }).slice(1);
    } catch { return corps; }   // navigateur sans coffre de clés : le serveur décide
  }
  // Envoi signé. Horloge de l'appareil décalée : le serveur donne l'heure juste, un second essai suffit.
  async function envoyerSigne(base, chemin, data, type) {
    const envoi = async () => fetch(base + chemin, { method: "POST", headers: { "Content-Type": type || "application/json" }, body: await signer(chemin, data), cache: "no-store" });
    const r = await envoi(); if (r.status !== 403) return r;
    const o = await r.clone().json().catch(() => null), code = o && o.error && o.error.code;
    if (code === "heure") { decalage = +o.error.heure - Date.now(); return envoi(); }
    if (code === "appareil") { try { localStorage.removeItem(LIE); } catch {} }
    return r;
  }

  const Hub = window.Hub = {
    // Serveur des inscriptions : toujours par ici (demande signée, simulation comprise si « comme » est donné).
    demanderDonnees: (chemin, corps) => envoyerSigne(window.SCOUTHUB_DONNEES_API, chemin, { token: store.get(), ...corps }),
    $, say, store, user: null, root: ROOT.href, ROLE_LABELS, ROLE_ORDER, ACCES_LABELS,
    // Vrai si l'utilisateur a au moins le rôle demandé (« parent » n'est pas au-dessus de « membre » : voir ChatGDB/docs/projet-chatgdb.md).
    can: (user, min) => !min || min === "public" || (!!user && ROLE_ORDER.indexOf(normRole(user.role)) >= ROLE_ORDER.indexOf(normRole(min))), cachedUser, cacheUser, normRole,
    // Vrai pour un compte @fsggb.fr (Google Workspace de la fédération, ou code e-mail @fsggb.fr) ; faux pour un
    // compte Google personnel externe (« ACCÈS MEMBRE » ouvert à tous : voir auth.js). Sert à réserver les
    // applications « protege » (ChatGDB, bibliothèque…) aux membres de la fédération, pas à quiconque se connecte.
    // u.fsggb absent (anciens jetons mis en cache avant ce champ) : traité comme membre, pas comme externe.
    estFederation: user => !!user && user.fsggb !== false,
    // Sur l'intranet (Cloudflare), le Worker contrôle l'accès AVANT d'envoyer les pages : il lit un cookie de session. Après
    // une connexion (ou à chaque ouverture de l'accueil avec une session valide), on lui confie le jeton pour qu'il le pose.
    async sessionIntranet() {
      if (!window.SCOUTHUB_INTRANET || location.hostname !== window.SCOUTHUB_INTRANET || !store.get()) return;
      try { await fetch("/_session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: store.get() }), credentials: "same-origin", cache: "no-store" }); } catch { /* sans réseau : sans importance */ }
    },
    simule,
    // Image de fond d'une carte (Drive, servie par l'intranet seulement ; hors intranet : le dégradé habituel). Chargée en différé.
    // Adresse d'une image du Drive (« Images/… ») : servie par l'intranet ; sur la version GitHub, copie du dépôt si elle existe, sinon demandée à l'intranet (poserImage).
    urlImage(chemin) {
      const p = String(chemin || "").split("/").filter(Boolean).join("/");
      if (!/^images\//i.test(p)) return "";
      return (!Hub.surIntranet() && IMAGES_LOCALES[p.toLowerCase()]) || (window.SCOUTHUB_INTRANET ? "/img/" + p.split("/").map(encodeURIComponent).join("/") : "");
    },
    surIntranet: () => !!window.SCOUTHUB_INTRANET && location.hostname === window.SCOUTHUB_INTRANET,
    // Fichier que seul l'intranet sait servir (/img/, /miniature/, /taille/, /fichier/). Depuis la version GitHub, la session est jointe à la demande :
    // l'intranet applique les mêmes droits que sur ses propres pages.
    fichierIntranet(chemin) {
      if (Hub.surIntranet()) return fetch(chemin, { credentials: "same-origin" });
      const j = store.get(); return fetch("https://" + window.SCOUTHUB_INTRANET + chemin, { credentials: "omit", headers: j ? { Authorization: "Bearer " + j } : {} });
    },
    // Version GitHub : image lue une fois, gardée sur l'appareil (visible hors ligne, relue au bout d'un jour). Renvoie une adresse affichable.
    imageDistante(u) {
      const vues = Hub._images || (Hub._images = new Map()); if (vues.has(u)) return vues.get(u);
      const lire = (async () => {
        const c = await (window.caches ? caches.open("scouthub-images-v1") : Promise.reject()).catch(() => null), cle = "https://" + window.SCOUTHUB_INTRANET + u;
        const prendre = async () => { const r = await Hub.fichierIntranet(Hub.tailleImage(u)); if (!r.ok) throw new Error("Image " + r.status); const b = await r.blob(); if (c) c.put(cle, new Response(b, { headers: { "content-type": b.type, "x-lue": String(Date.now()) } })).catch(() => {}); return b; };
        const copie = c && await c.match(cle).catch(() => null);
        if (copie && Date.now() - (+copie.headers.get("x-lue") || 0) > 864e5) prendre().catch(() => {});
        return URL.createObjectURL(copie ? await copie.blob() : await prendre());
      })();
      vues.set(u, lire); lire.catch(() => vues.delete(u)); return lire;
    },
    // Donne son image à une balise <img>, d'où qu'elle vienne. Balise « lazy » : demandée seulement quand elle approche de l'écran.
    poserImage(im, u) {
      if (Hub.surIntranet() || !/^\/(img|miniature)\//.test(u || "")) { im.src = Hub.tailleImage(u); return; }
      const aller = () => Hub.imageDistante(u).then(s => { im.src = s; }, () => im.dispatchEvent(new Event("error")));
      if (im.loading !== "lazy" || !window.IntersectionObserver) { aller(); return; }
      const o = new IntersectionObserver(l => { if (l.some(x => x.isIntersecting)) { o.disconnect(); aller(); } }, { rootMargin: "300px" }); o.observe(im);
    },
    // Photo servie directement à la taille de l'écran : 400 px de large suffisent à une tuile, 800 px pour un écran haute densité (téléphone, Retina).
    tailleImage: u => /^\/img\//.test(u || "") ? u + "?l=" + ((window.devicePixelRatio || 1) > 1.25 ? 800 : 400) : u,
    estPhoto: i => /^(\/img\/|images\/|assets\/images\/)/.test(i || ""),
    // Photo d'une carte ou d'une tuile. En attendant : un fond clair uni, jamais un autre logo ; elle apparaît d'un coup (déjà en mémoire) ou en fondu.
    photo(carte, u) {
      if (!u) return;
      const im = Object.assign(document.createElement("img"), { className: "photo", alt: "", decoding: "async", draggable: false });
      const pret = () => { carte.classList.remove("attend-photo"); carte.classList.add("avec-image"); };
      carte.classList.add("attend-photo"); carte.prepend(im);
      im.onload = pret; im.onerror = () => { im.remove(); carte.classList.remove("attend-photo"); };
      Hub.poserImage(im, u); if (im.complete && im.naturalWidth) { im.classList.add("directe"); pret(); }
    },
    fondCarte(carte, image) { Hub.photo(carte, Hub.urlImage(image)); },
    // Petit rond qui tourne + texte, pour toute zone en cours de chargement.
    chargement(texte) { const d = document.createElement("div"); d.className = "zone-chargement"; d.setAttribute("role", "status"); d.append(Object.assign(document.createElement("span"), { className: "chargement" }), Object.assign(document.createElement("span"), { textContent: texte || "Chargement…" })); return d; },
    // Entrer dans la simulation : l'adresse est vérifiée par le serveur (administrateur seulement) avant de rien changer.
    async simulerComme(email) {
      const e = String(email || "").trim().toLowerCase(); if (!e) throw new Error("Choisissez une adresse.");
      let o; try { sessionStorage.setItem(SIM_KEY, e); sessionStorage.removeItem(SIM_USER); o = await Hub.call("profil", { comme: e }); } catch (x) { try { sessionStorage.removeItem(SIM_KEY); } catch {} throw x; }
      try { sessionStorage.setItem(SIM_USER, JSON.stringify(o.user)); } catch {}
    },
    quitterSimulation() { try { sessionStorage.removeItem(SIM_KEY); sessionStorage.removeItem(SIM_USER); } catch {} location.href = ROOT.href + "admin.html"; },
    // Rond de profil : la photo Google si elle charge, sinon les initiales sur fond doré bien lisible (jamais un rond vide).
    avatar(user, classe) {
      const a = document.createElement(classe === "tb-avatar" ? "a" : "span"); a.className = classe;
      const nom = (user.name || "").trim(), brut = nom ? nom.split(/\s+/).slice(0, 2).map(m => m.charAt(0)).join("") : (user.email || "?").split("@")[0].split(/[._-]+/).slice(0, 2).map(m => m.charAt(0)).join("");
      a.append(Object.assign(document.createElement("span"), { className: "av-ini", ariaHidden: "true", textContent: (brut || "?").toUpperCase() }));
      if (user.picture) { const img = Object.assign(document.createElement("img"), { src: user.picture, alt: "", referrerPolicy: "no-referrer" }); img.onerror = () => img.remove(); a.append(img); }
      return a;
    },
    mesMasquees, masquePerso, toggleMasquePerso,
    // Prénom pour l'accueil : le vrai prénom Google (user.name) si on l'a, sinon on le devine dans l'adresse.
    prenom: user => { const n = (user && user.name || "").trim().split(/\s+/)[0] || (user && user.email || "").split("@")[0].split(/[._-]+/)[0] || ""; return n.charAt(0).toUpperCase() + n.slice(1); },
    get token() { return store.get(); },
    here: () => location.pathname.split("/").pop() || "index.html",

    // Identité (Google, code, « moi », déconnexion, gestion des comptes) : bascule vers le nouveau serveur Cloudflare
    // (cloudflare/src/identite/), qui remplace ces actions de l'ancien backend Apps Script (voir MIGRATION.md). Tout le
    // reste (portail, ChatGDB, boutique…) continue d'appeler Apps Script via SCOUTHUB_API, inchangé ci-dessous.
    IDENTITE: { google: "/auth/google", codeDemander: "/auth/code/demander", codeVerifier: "/auth/code/verifier",
      me: "/auth/me", logout: "/auth/logout", echange: "/auth/echange/emettre", profil: "/auth/profil", rubrique: "/auth/rubrique", outilsDisposer: "/auth/outils/disposer", outils: "/auth/outils", groupes: "/auth/admin/groupes", entrees: "/auth/entrees", entreeEcrire: "/auth/entree/ecrire", entreeSupprimer: "/auth/entree/supprimer", textes: "/auth/textes", adminArbre: "/auth/admin/arbre", adminDroits: "/auth/admin/droits", appCode: "/auth/app/code", appListe: "/auth/app/liste", appRevoquer: "/auth/app/revoquer", ligneAjouter: "/auth/ligne/ajouter", cellule: "/auth/cellule", journal: "/auth/journal", prefs: "/auth/prefs", prefEcrire: "/auth/prefs/ecrire", adminComptes: "/auth/admin/comptes", adminCompte: "/auth/admin/compte", assistants: "/auth/assistants", assistantAjouter: "/auth/assistants/ajouter", assistantRetirer: "/auth/assistants/retirer", portailLire: "/auth/portail/lire", outilModifier: "/auth/outil/modifier", texteEcrire: "/auth/textes/ecrire", menu: "/auth/menu", adminList: "/auth/admin/list", adminSetRole: "/auth/admin/role", adminDelete: "/auth/admin/delete", adminDeconnecter: "/auth/admin/deconnecter", sessionsFermer: "/auth/sessions/fermer" },

    // Panne de réseau : à ne JAMAIS confondre avec une session expirée (une coupure de quelques secondes déconnectait la personne).
    panneReseau: () => Object.assign(new Error(navigator.onLine === false ? "Vous êtes hors ligne : cette action demande le réseau." : "Serveur injoignable."), { reseau: true }),

    // Lectures courantes : gardées (chiffrées) sur l'appareil par hors-ligne.js et rendues quand le réseau manque.
    call: (action, data = {}) => Hub.hl ? Hub.hl.course(action, data, () => Hub.appel(action, data)) : Hub.appel(action, data),
    async appel(action, data = {}) {
      if (simule()) {
        if (action === "me") return { ok: true, user: (await Hub.call("profil", { comme: simule() })).user };
        if (LECTURES_COMME.has(action) && !data.comme) data = { ...data, comme: simule() };
      }
      let chemin = Hub.IDENTITE[action];
      // Version GitHub (pas de serveur Cloudflare) : l'identité d'origine reste sur Apps Script ; les fonctions propres à
      // l'intranet (outils dynamiques, inscriptions, simulation…) n'existent pas ici et le disent clairement.
      if (chemin && !window.SCOUTHUB_AUTH_API) {
        if (!LEGACY_APPS_SCRIPT.has(action)) throw new Error("Disponible sur l’intranet seulement.");
        chemin = "";
      }
      // ChatGDB sur l'intranet : crédits et paramètres de conversation viennent de Cloudflare, plus d'Apps Script.
      if (!chemin && window.SCOUTHUB_CHAT_API && (action === "credits" || action === "rapide" || action === "outil")) {
        let rep; try { rep = await fetch(window.SCOUTHUB_CHAT_API + "/chatgdb/" + action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: store.get(), ...data }) }); } catch { throw Hub.panneReseau(); }
        let o; try { o = await rep.json(); } catch { throw new Error("Réponse invalide du serveur."); }
        if (!o.ok) { const m = o.error && o.error.message ? o.error.message : o.error; if (/Session expirée/.test(m || "") && Hub.here() !== "index.html") Hub.toLogin(); throw new Error(m || "Erreur."); }
        return o;
      }
      const API = chemin ? window.SCOUTHUB_AUTH_API : window.SCOUTHUB_API;
      if (!API) throw new Error(chemin ? "La nouvelle connexion n’est pas encore configurée." : "Le serveur de l’intranet n’est pas encore configuré.");
      let res;
      try {
        if (chemin && SIGNEES.test(chemin)) res = await envoyerSigne(API, chemin, { action, token: store.get(), ...data }, "text/plain;charset=utf-8");
        else res = await fetch(API + (chemin || ""), { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action, token: store.get(), ...data }) });
      } catch { throw Hub.panneReseau(); }
      let out; try { out = await res.json(); } catch { throw new Error("Réponse invalide du serveur."); }
      if (!out.ok) {
        const message = out.error && out.error.message ? out.error.message : out.error;
        if (/Session expirée/.test(message || "") && Hub.here() !== "index.html") Hub.toLogin();
        throw new Error(message || "Erreur.");
      }
      if (action === "outils" && !data.comme) { try { localStorage.setItem("scouthub.outils", JSON.stringify({ t: Date.now(), outils: out.outils })); } catch {} }   // liste de la feuille, pour les menus et ChatGDB
      return out;
    },

    toLogin() {
      store.set(null); if (Hub.hl) Hub.hl.effacer();
      // Hors du dossier de ScoutHub (ex. /ChatGDB/ publié ailleurs) : adresse absolue du site ; dedans : adresse relative au portail.
      const rel = location.pathname.startsWith(ROOT.pathname) ? location.pathname.slice(ROOT.pathname.length) : location.pathname;
      location.replace(ROOT.href + "index.html?next=" + encodeURIComponent(rel + location.search));
    },

    // choisir = « Changer de compte » : pas de confirmation, et la page de connexion ouvre directement le choix du compte Google.
    async logout(choisir) {
      if (choisir !== true && !confirm("Se déconnecter de l’intranet ?")) return;
      // Intranet : le Worker efface ses cookies (HttpOnly, hors de portée de la page) et révoque la session. À faire AVANT l'appel
      // ci-dessous : une fois la session révoquée, il répondrait « connexion requise » sans rien effacer.
      if (window.SCOUTHUB_INTRANET && location.hostname === window.SCOUTHUB_INTRANET) { try { await fetch("/_deconnexion", { method: "POST", credentials: "same-origin", redirect: "manual", cache: "no-store" }); } catch {} }
      try { if (store.get()) await Hub.call("logout"); } catch {}
      store.set(null); if (Hub.hl) await Hub.hl.effacer();
      location.replace(ROOT.href + "index.html" + (choisir === true ? "?choisir=1" : ""));
    },

    // Pages réservées (documentation/inscriptions/compte/administration/aide) : <main id="main" hidden> dans le
    // HTML, affiché seulement une fois la connexion confirmée — jamais par défaut. Sans ça, taper l'adresse
    // d'une page réservée l'affiche brièvement avant la redirection (contournement repéré le 27/11) : inoffensif
    // tant que ces pages n'ont que des espaces réservés, mais plus du tout une fois de vraies données posées —
    // toute donnée sensible doit être récupérée par un appel serveur authentifié (comme la liste des comptes de
    // l'administration), jamais écrite dans le HTML statique de la page.
    // Contrôle anti-robot (Turnstile), invisible la plupart du temps. Renvoie un jeton à usage unique, ou "" si le contrôle n'est pas en service.
    async jetonHumain() {
      const cle = window.SCOUTHUB_TURNSTILE; if (!cle) return "";
      if (!window.turnstile) await new Promise(ok => { const s = Object.assign(document.createElement("script"), { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true, onload: ok, onerror: ok }); document.head.append(s); });
      if (!window.turnstile) throw new Error("Le contrôle anti-robot n’a pas pu se charger : désactivez votre bloqueur pour ce site et réessayez.");
      const z = Object.assign(document.createElement("div"), { className: "anti-robot" }); document.body.append(z);
      try {
        return await new Promise((ok, ko) => { const t = setTimeout(() => ko(new Error("Le contrôle anti-robot a pris trop de temps : réessayez.")), 60000), fin = f => v => { clearTimeout(t); f(v); };
          turnstile.render(z, { sitekey: cle, language: "fr", appearance: "interaction-only", callback: fin(ok), "error-callback": fin(() => ko(new Error("Le contrôle anti-robot a échoué : rechargez la page et réessayez."))) }); });
      } finally { z.remove(); }
    },

    montrerMain() { const m = $("main"); if (m) m.hidden = false; },

    // Vérifie la session ; renvoie l'utilisateur ou redirige vers la connexion. N'affiche <main> qu'en cas de succès.
    async requireUser({ admin = false } = {}) {
      if (!store.get()) { Hub.toLogin(); return null; }
      try { Hub.user = (await Hub.call("me")).user; cacheUser(Hub.user); }
      catch (e) { Hub.user = e && e.reseau ? cachedUser() : null; if (!Hub.user) { Hub.toLogin(); return null; } }   // réseau coupé : on garde la session
      if (admin && Hub.user.role !== "admin") { location.replace(ROOT.href + "index.html"); return null; }
      Hub.montrerMain();
      return Hub.user;
    },

    // Icônes : bibliothèque Lucide (https://lucide.dev, licence ISC/MIT, libre de réutilisation — tracés
    // officiels repris tels quels, pas de dessin maison), viewBox 24x24, trait 2px.
    ICONS: {
      burger: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/></svg>',
      recherche: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
      actualiser: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>',
      accueil: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg>',
      documentation: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82zM12 3 1 9l11 6 9-4.91V17h2V9L12 3z"/></svg>',
      inscriptions: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M20 0H4v2h16V0zM4 24h16v-2H4v2zM20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 2.75c1.24 0 2.25 1.01 2.25 2.25s-1.01 2.25-2.25 2.25S9.75 10.24 9.75 9 10.76 6.75 12 6.75zM17 17H7v-1.5c0-1.67 3.33-2.5 5-2.5s5 .83 5 2.5V17z"/></svg>',
      outils: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="m22.7 19-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z"/></svg>',
      compte: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
      reglages: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>',
      administration: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-1 15-4-4 1.41-1.41L11 13.17l4.59-4.58L17 10l-6 6z"/></svg>',
      chatgdb: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
      partage: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M12 12.75c1.63 0 3.07.39 4.24.9 1.08.48 1.76 1.56 1.76 2.73V18H6v-1.61c0-1.18.68-2.26 1.76-2.73 1.17-.52 2.61-.91 4.24-.91zM4 13c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm1.13 1.1c-.37-.06-.74-.1-1.13-.1-.99 0-1.93.21-2.78.58A2.01 2.01 0 0 0 0 16.43V18h4.5v-1.61c0-.83.23-1.61.63-2.29zM20 13c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm4 3.43c0-.81-.48-1.53-1.22-1.85A6.95 6.95 0 0 0 20 14c-.39 0-.76.04-1.13.1.4.68.63 1.46.63 2.29V18H24v-1.57zM12 6c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3z"/></svg>',
      crayon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
      gaufre: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">'+[5,12,19].flatMap(y=>[5,12,19].map(x=>'<circle cx="'+x+'" cy="'+y+'" r="1.8"/>')).join('')+'</svg>',
      aide: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 17h-2v-2h2v2zm2.07-7.75l-.9.92A3.5 3.5 0 0 0 13 15h-2v-.5c0-1 .4-1.9 1.17-2.59l1.24-1.26A1.99 1.99 0 0 0 14 9a2 2 0 0 0-4 0H8a4 4 0 0 1 8 0c0 .88-.36 1.68-.93 2.25z"/></svg>',
      horsligne: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg>',
      deconnexion: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/></svg>'
    },

    // Liste unique des entrées de navigation (barre du bas + tiroir + barre latérale ordinateur) : les 4 onglets
    // puis Mon compte/Réglages/Administration/Déconnexion — reprend la structure « ACCES CHEFS » de l'ancien intranet.
    navItems(user) {
      const items = Hub.tabs(user).map(([id, label, href]) => ({ id, label, href, icon: Hub.ICONS[id] }));
      items.push({ id: "aide", label: "Aide", href: "aide.html", icon: Hub.ICONS.aide });
      items.push({ id: "compte", label: "Mon compte", href: "compte.html", icon: Hub.ICONS.compte });
      if (Hub.hl) items.push({ id: "horsligne", label: "Hors ligne", href: "compte.html#horsligne", icon: Hub.ICONS.horsligne });
      if (user.role === "admin") items.push({ id: "administration", label: "Administration", href: "admin.html", icon: Hub.ICONS.administration });
      return items;
    },

    // En-tête façon ancien intranet : menu ☰ (tiroir), logo, titre de page, recherche, actualiser.
    // Encadré « accès partagé » (accueil et Mon compte) : qui partage, jusqu'à quand.
    noticePartage(user) {
      if (!user || !user.partage) return null;
      const d = document.createElement("div"); d.className = "notice-partage"; d.setAttribute("role", "note");
      d.textContent = "Accès partagé : vous utilisez l’accès de « " + user.partage.par + " »" + (user.partage.expire ? ", valable jusqu’au " + user.partage.expire : ", sans date de fin") + ". Vous ne pouvez pas le repartager.";
      return d;
    },
    renderBar(user, titre) {
      const bar = $("bar"); if (!bar) return;
      bar.textContent = "";
      if (!user) {
        bar.append(Object.assign(document.createElement("img"), { className: "tb-logo", src: "assets/fsggb.png", alt: "FSGGB" }),
          Object.assign(document.createElement("div"), { className: "tb-titre", textContent: "Intranet" }), Object.assign(document.createElement("span"), { className: "tb-spacer" }));
        if (!/^(index\.html)?(\?|#|$)/.test(Hub.here())) {   // la page d'accueil sans session EST la page de connexion
          bar.append(Object.assign(document.createElement("a"), { className: "nav-btn", href: "index.html?connexion=1", textContent: "Se connecter" }));
        }
        return;
      }
      const burger = Object.assign(document.createElement("button"), { type: "button", className: "tb-icon", innerHTML: Hub.ICONS.burger, ariaLabel: "Menu" });
      // Ordinateur (rail visible) : ☰ étend/réduit le rail en place (réduit le contenu, ne le recouvre pas).
      // Téléphone (pas de rail) : ☰ ouvre le tiroir par-dessus la page, comme avant.
      burger.onclick = () => { if (window.matchMedia("(min-width:880px)").matches) Hub.toggleRail(); else Hub.ouvrirTiroir(user, Hub._actif); };
      // Recherche : champ toujours visible dans l'en-tête (pas une icône qui l'ouvre), comme « ACCES CHEFS »,
      // avec un intitulé qui reprend le nom de la page (« Rechercher Outils », « Rechercher Inscriptions »…).
      // Hub.onSearch, posé par la page elle-même (ex. outils.js), reçoit chaque frappe pour filtrer sur place ;
      // sans ça (page sans recherche locale), Entrée envoie vers Outils avec la recherche pré-remplie.
      const wrap = document.createElement("span"); wrap.className = "tb-search-wrap"; wrap.innerHTML = Hub.ICONS.recherche;
      const champ = Object.assign(document.createElement("input"), { type: "search", className: "tb-search", placeholder: matchMedia("(max-width: 640px)").matches ? "Rechercher" : "Rechercher " + (titre || "une application"), autocomplete: "off", ariaLabel: "Rechercher " + (titre || "une application") });
      wrap.append(champ);
      champ.addEventListener("input", () => { if (Hub.onSearch) Hub.onSearch(champ.value); });
      champ.addEventListener("change", () => {
        if (Hub.onSearch) return;
        const v = champ.value.trim(); if (!v) return;
        location.href = "outils.html?q=" + encodeURIComponent(v);
      });
      Hub._champRecherche = champ; Hub._wrapRecherche = wrap; Hub.rechercheGlobale(champ, wrap);
      // Photo de profil (cliquable, façon Google) : la vraie photo du compte Google si on l'a (connexion Google,
      // lue dans le jeton), sinon le rond avec l'initiale comme avant. Ouvre « Mon compte ».
      const avatar = Hub.avatar(user, "tb-avatar"); avatar.href = "compte.html"; avatar.setAttribute("aria-label", (avatar.textContent.trim() ? avatar.textContent.trim() + " : " : "") + "mon compte et changement de compte"); avatar.setAttribute("aria-haspopup", "menu");
      avatar.addEventListener("click", ev => { ev.preventDefault(); Hub.menuCompte(user, avatar); });
      const gaufre = Object.assign(document.createElement("button"), { type: "button", className: "tb-icon tb-gaufre", ariaLabel: "Applications", title: "Applications", innerHTML: Hub.ICONS.gaufre });
      gaufre.setAttribute("aria-haspopup", "dialog"); gaufre.onclick = () => Hub.menuApplications(gaufre);
      const edit = Object.assign(document.createElement("button"), { type: "button", className: "tb-icon tb-edition" + (Hub.edition() ? " actif" : ""), title: Hub.edition() ? "Quitter le mode édition" : "Mode édition (modifier textes, outils, ordre)", ariaLabel: "Mode édition", innerHTML: Hub.ICONS.crayon });
      edit.hidden = !(Hub.normRole(user.role) === "admin" && !Hub.simule()); edit.setAttribute("aria-pressed", String(Hub.edition())); edit.onclick = () => Hub.basculerEdition();
      bar.append(burger,
        Object.assign(document.createElement("img"), { className: "tb-logo", src: "assets/fsggb.png", alt: "FSGGB" }),
        Object.assign(document.createElement("div"), { className: "tb-titre", textContent: Hub.ACCES_LABELS[Hub.normRole(user.role)] || "Intranet" }),
        Object.assign(document.createElement("span"), { className: "tb-spacer" }), wrap, edit, gaufre, avatar);
      Hub.bandeauSimulation(user);
      if (Hub._fil) Hub.renderFil(Hub._fil.items, Hub._fil.opts);   // la barre vient d'être reconstruite : on remet le fil
      Hub.placerRecherche();
    },
    // Ordinateur : la recherche se place à droite du fil d'Ariane (comme l'explorateur Windows). Téléphone : centrée dans la barre du haut.

    // Recherche générale (toute l'interface) : la page filtre d'abord sur son propre contenu (Hub.onSearch) ; en plus, une liste de
    // résultats propose les pages, les outils et les documents de la documentation, d'où que l'on parte.
    rechercheGlobale(champ, wrap) {
      const plat = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const liste = document.createElement("div"); liste.className = "rs-liste"; liste.hidden = true; liste.setAttribute("role", "listbox"); wrap.append(liste);
      let docs = null, chargeDocs = false;
      const sources = () => {
        const r = [];
        (Hub.tabs(Hub.user || Hub.cachedUser()) || []).forEach(([id, label, href]) => r.push({ type: "Page", nom: label, desc: "", href }));
        r.push({ type: "Page", nom: "Mon compte", desc: "", href: "compte.html" }, { type: "Page", nom: "Aide", desc: "Écrire au service informatique", href: "aide.html" });
        let apps = []; try { apps = (window.Portail && Portail.model ? Portail.model.apps : (JSON.parse(localStorage.getItem("scouthub.portail.vue") || "null") || {}).m.apps) || []; } catch {}
        apps.filter(a => !a.masque && a.url).forEach(a => r.push({ type: "Outil", nom: a.nom, desc: a.desc || "", href: a.url, externe: !a.local }));
        (docs || []).forEach(d => r.push({ type: "Document", nom: d.nom, desc: d.description || "", href: d.url, externe: true }));
        return r;
      };
      const rendre = () => {
        const q = plat(champ.value.trim()); liste.textContent = "";
        if (q.length < 2) { liste.hidden = true; return; }
        if (!docs && !chargeDocs && Hub.user && window.SCOUTHUB_AUTH_API) { chargeDocs = true; Hub.call("entrees", { section: "documentation" }).then(o => { docs = o.entrees || []; rendre(); }).catch(() => { docs = []; }); }
        const trouves = sources().filter(x => plat(x.nom + " " + x.desc).includes(q)).slice(0, 8);
        if (!trouves.length) { liste.hidden = true; return; }
        trouves.forEach(x => {
          const a = Object.assign(document.createElement("a"), { className: "rs-item", href: x.href }); a.setAttribute("role", "option");
          if (x.externe) { a.target = "_blank"; a.rel = "noopener"; }
          a.append(Object.assign(document.createElement("span"), { className: "rs-type", textContent: x.type }), Object.assign(document.createElement("strong"), { textContent: x.nom }));
          if (x.desc) a.append(Object.assign(document.createElement("small"), { textContent: x.desc }));
          liste.append(a);
        });
        liste.hidden = false;
      };
      champ.addEventListener("input", rendre); champ.addEventListener("focus", rendre);
      champ.addEventListener("keydown", e => { if (e.key === "Escape") liste.hidden = true; else if (e.key === "Enter" && !liste.hidden && !Hub.onSearch) { const p = liste.querySelector("a"); if (p) { e.preventDefault(); p.click(); } } });
      document.addEventListener("click", e => { if (!wrap.contains(e.target)) liste.hidden = true; });
    },
    placerRecherche() {
      const w = Hub._wrapRecherche, bar = $("bar"), fil = document.getElementById("fil"); if (!w || !bar || !w.isConnected && !bar.isConnected) return;
      const bureau = window.matchMedia("(min-width:880px)").matches;
      if (bureau && fil) { if (w.parentNode !== fil) fil.append(w); w.classList.add("dans-fil"); const u = document.getElementById("fil-annuler"), rr = document.getElementById("fil-refaire"); if (u) fil.append(u); if (rr) fil.append(rr); }
      else { w.classList.remove("dans-fil"); const ref = bar.querySelector(".tb-edition") || bar.querySelector(".tb-gaufre") || bar.querySelector(".tb-avatar"); if (w.parentNode !== bar) { if (ref) bar.insertBefore(w, ref); else bar.append(w); } }
    },



    // Mode édition (administrateur) : tant qu'il est désactivé, la page se comporte normalement (un clic ouvre l'outil, rien ne se déplace) ;
    // activé, on peut glisser, double-cliquer pour renommer, faire un clic droit, et un clic sur un outil ne l'ouvre plus.
    edition() { try { return !matchMedia("(max-width: 820px)").matches && localStorage.getItem("scouthub.edition") === "1" && !!Hub.user && Hub.normRole(Hub.user.role) === "admin" && !simule(); } catch { return false; } },
    basculerEdition() { try { localStorage.setItem("scouthub.edition", Hub.edition() ? "0" : "1"); } catch {} location.reload(); },


    // Historique des actions annulables (Ctrl+Z / Ctrl+Y et boutons du fil d'Ariane) : chaque action enregistre comment la défaire et la refaire.
    historique: { fait: [], defait: [] },
    enregistrerAction(a) { Hub.historique.fait.push(a); if (Hub.historique.fait.length > 50) Hub.historique.fait.shift(); Hub.historique.defait = []; Hub.majHistorique(); },
    async annuler() { const h = Hub.historique, a = h.fait.pop(); if (!a) return; try { await a.annuler(); h.defait.push(a); } catch (e) { h.fait.push(a); alert("Impossible d’annuler : " + e.message); } Hub.majHistorique(); },
    async refaire() { const h = Hub.historique, a = h.defait.pop(); if (!a) return; try { await a.refaire(); h.fait.push(a); } catch (e) { h.defait.push(a); alert("Impossible de rétablir : " + e.message); } Hub.majHistorique(); },
    majHistorique() {
      const h = Hub.historique, u = document.getElementById("fil-annuler"), r = document.getElementById("fil-refaire");
      if (u) { u.disabled = !h.fait.length; u.title = h.fait.length ? "Annuler : " + h.fait[h.fait.length - 1].libelle + " (Ctrl+Z)" : "Rien à annuler"; }
      if (r) { r.disabled = !h.defait.length; r.title = h.defait.length ? "Rétablir : " + h.defait[h.defait.length - 1].libelle + " (Ctrl+Y)" : "Rien à rétablir"; }
    },

    // ---- fenêtres flottantes de la barre du haut : menu du compte (façon Google) et grille des applications ----
    _fermerPop() { document.querySelectorAll(".tb-pop").forEach(n => n.remove()); },
    _pop(ancre, classe) {
      const deja = document.querySelector(".tb-pop." + classe); Hub._fermerPop(); if (deja) return null;
      const p = document.createElement("div"); p.className = "tb-pop " + classe; p.setAttribute("role", classe === "pop-compte" ? "menu" : "dialog"); p.setAttribute("aria-label", classe === "pop-compte" ? "Mon compte" : "Applications"); document.body.append(p); ancre.setAttribute("aria-expanded", "true");
      const r = ancre.getBoundingClientRect(); p.style.top = (r.bottom + 8) + "px"; p.style.right = Math.max(8, innerWidth - r.right - 4) + "px";
      const fermer = e => { if (e.type === "keydown" ? e.key === "Escape" : !p.contains(e.target) && !ancre.contains(e.target)) { p.remove(); ancre.setAttribute("aria-expanded", "false"); if (e.type === "keydown") ancre.focus(); removeEventListener("click", fermer, true); removeEventListener("keydown", fermer, true); } };
      // Clavier : le focus entre dans la fenêtre ; flèches, Début et Fin passent d'un élément à l'autre.
      p.addEventListener("keydown", e => { const l = [...p.querySelectorAll("a[href],button")], i = l.indexOf(document.activeElement), n = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: l.length - 1 }[e.key]; if (n === undefined || !l.length) return; e.preventDefault(); l[(n + l.length) % l.length].focus(); });
      setTimeout(() => { addEventListener("click", fermer, true); addEventListener("keydown", fermer, true); const un = p.querySelector("a[href],button"); if (un) un.focus({ preventScroll: true }); }, 0);
      return p;
    },
    menuCompte(user, ancre) {
      const p = Hub._pop(ancre, "pop-compte"); if (!p) return;
      const el = (t, props = {}, ...k) => { const n = Object.assign(document.createElement(t), props); n.append(...k); return n; };
      const grand = Hub.avatar(user, "pop-avatar"); grand.removeAttribute("href"); grand.tabIndex = -1;
      p.append(el("div", { className: "pop-tete" }, grand, el("div", {}, el("strong", { textContent: user.name || user.email.split("@")[0] }), el("small", { textContent: user.email }), el("small", { className: "pop-role", textContent: Hub.ROLE_LABELS[Hub.normRole(user.role)] || "" }))));
      const lien = (txt, href, icone) => { const a = el("a", { className: "pop-item", href }); a.setAttribute("role", "menuitem"); a.innerHTML = icone; a.append(el("span", { textContent: txt })); return a; };
      const bouton = (txt, fn, icone, cls) => { const b = el("button", { type: "button", className: "pop-item " + (cls || "") }); b.setAttribute("role", "menuitem"); b.innerHTML = icone; b.append(el("span", { textContent: txt })); b.onclick = () => { Hub._fermerPop(); fn(); }; return b; };
      p.append(lien("Mon compte et réglages", "compte.html", Hub.ICONS.compte),
        bouton("Changer de compte", () => Hub.logout(true), '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3l4 4-4 4"/><path d="M3 7h18"/><path d="M7 21l-4-4 4-4"/><path d="M21 17H3"/></svg>', ""), bouton("Se déconnecter", () => Hub.logout(), Hub.ICONS.deconnexion, "pop-danger"));
    },
    // Adresse d'un outil selon le site affiché. Intranet : les applications hébergées sur GitHub Pages passent par le même site (même
    // connexion). GitHub : ChatGDB et SoLeadWorks (ancien dossier « CathIA ») sont des sites voisins, pas des dossiers du portail.
    adresseOutil(u) {
      u = String(u || "");
      if (window.SCOUTHUB_INTRANET && location.hostname === window.SCOUTHUB_INTRANET)
        return u.replace(/^https:\/\/fsggb\.github\.io\/(ScoutMap|CathIA|ScoutDraft|ScoutCAD|ChatGDB)\//, "$1/").replace(/^https:\/\/fsggb\.github\.io\/SoLeadWorks(?:\/|$)/, "CathIA/");
      return u.replace(/^ChatGDB\//, "https://fsggb.github.io/ChatGDB/").replace(/^https:\/\/fsggb\.github\.io\/CathIA\//, "https://fsggb.github.io/SoLeadWorks/");
    },
    // Liste des outils pour le menu des 9 points : le modèle du portail s'il est chargé, sinon la copie gardée, sinon le serveur (le menu ne
    // dépend donc plus d'une visite préalable de la page Outils).
    async appsMenu() {
      try { if (window.Portail && Portail.model && Portail.model.apps) return Portail.model.apps; } catch {}
      try { const m = (JSON.parse(localStorage.getItem("scouthub.portail.vue") || "null") || {}).m; if (m && m.apps && m.apps.length) return m.apps; } catch {}
      const intra = !!window.SCOUTHUB_INTRANET && location.hostname === window.SCOUTHUB_INTRANET;
      const o = await Hub.call("outils");
      return (o.outils || []).filter(t => t.lien && !t.masque).map(t => ({
        id: String(t.nom || "").toLowerCase(), nom: String(t.nom).slice(0, 40), fede: !!t.fede, fsspx: !!t.fsspx, vignette: String(t.vignette || ""), masque: false,
        url: Hub.adresseOutil(t.lien),
        icone: /^assets\//.test(t.image || "") ? t.image : (Hub.urlImage(t.image) || (/^https:\/\//.test(t.image || "") ? t.image : "assets/fsggb.png")),
        local: !!t.local || /^(?![a-z]+:)/.test(t.lien) || intra
      }));
    },
    menuApplications(ancre) {
      const p = Hub._pop(ancre, "pop-apps"); if (!p) return;
      const el = (t, props = {}, ...k) => { const n = Object.assign(document.createElement(t), props); n.append(...k); return n; };
      const tuile = (nom, href, img, externe, svg) => { const a = el("a", { className: "pop-tuile", href }); if (externe) { a.target = "_blank"; a.rel = "noopener"; } if (svg) { const c = el("span", { className: "pop-ico" }); c.innerHTML = svg; a.append(c); } else { const i = el("img", { alt: "", loading: "lazy" }); i.decoding = "async"; i.onerror = () => { i.onerror = null; i.src = "assets/fsggb.png"; }; Hub.poserImage(i, img); a.append(i); } a.append(el("span", { textContent: nom })); return a; };
      const rubrique = (titre, liste) => { if (!liste.length) return null; const h = el("h3", { className: "pop-titre", textContent: titre }), g = el("div", { className: "pop-grille" }); liste.forEach(x => g.append(x)); return [h, g]; };
      // « Outils » se présente comme une application de plus (icône de clé), en tête de la rubrique de la fédération.
      const cle = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.1L3.5 17.2a2 2 0 0 0 2.8 2.8l5.8-5.8a4 4 0 0 0 5.1-5.4l-2.5 2.5-2.2-.5-.5-2.2z"/></svg>';
      const ok = a => !a.masque && a.url && !(typeof Hub.masquePerso === "function" && Hub.masquePerso(a.id));
      const dApp = a => tuile(a.nom, a.url, /^(assets|images\/|https:|\/img\/)/.test(a.icone || "") ? a.icone : "assets/fsggb.png", !a.local);
      const fedeBloc = el("div", {}); p.append(fedeBloc);
      const dessinerFede = apps => { fedeBloc.textContent = ""; const r = rubrique("Applications de la fédération", [tuile("Outils", "outils.html", "", false, cle), ...apps.filter(a => ok(a) && a.fede).slice(0, 11).map(dApp)]); if (r) fedeBloc.append(...r); };
      dessinerFede([]);   // « Outils » est là tout de suite ; le reste arrive dès que la liste est lue
      Hub.appsMenu().then(dessinerFede).catch(() => {});
      const G = [["Gmail", "https://mail.google.com/", "https://www.gstatic.com/images/branding/product/2x/gmail_2020q4_48dp.png"], ["Drive", "https://drive.google.com/", "https://www.gstatic.com/images/branding/product/2x/drive_2020q4_48dp.png"], ["Agenda", "https://calendar.google.com/", "https://www.gstatic.com/images/branding/product/2x/calendar_2020q4_48dp.png"]];
      const g = rubrique("Google Workspace", G.map(([n, h, i]) => tuile(n, h, i, true))); if (g) p.append(...g);
    },

    // Bandeau permanent pendant une simulation : on sait toujours qui on est « censé » être, et on peut en sortir d'un clic.
    bandeauSimulation(user) {
      document.getElementById("sim-bandeau")?.remove();
      const bar = $("bar"); if (!simule() || !bar) return;
      const b = document.createElement("div"); b.id = "sim-bandeau"; b.setAttribute("role", "status");
      const role = Hub.ROLE_LABELS[Hub.normRole(user && user.role)] || "";
      b.title = "Simulation : vous voyez le site comme " + simule() + " (" + role + "). Lecture seule.";
      b.append(Object.assign(document.createElement("span"), { className: "sim-texte", textContent: "Simulation · " }), Object.assign(document.createElement("b"), { textContent: simule() }));
      const q = Object.assign(document.createElement("button"), { type: "button", textContent: "Quitter", title: "Quitter la simulation" }); q.onclick = () => Hub.quitterSimulation(); b.append(q);
      const avatar = bar.querySelector(".tb-avatar"); if (avatar) bar.insertBefore(b, avatar); else bar.append(b);
    },

    // Fil d'Ariane façon explorateur : précédent, suivant, monter d'un niveau, actualiser, chemin cliquable.
    // items : [{ label, href | onClick }] (le dernier est la position courante) ; opts : { rafraichir: fonction, haut: { href | onClick } }.
    renderFil(items, opts = {}) {
      Hub._fil = { items, opts };
      const bar = $("bar"); if (!bar) return;
      document.getElementById("fil")?.remove();
      const svg = d => '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
      const I = { retour: svg('<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>'), avant: svg('<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>'), haut: svg('<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>'), actualiser: svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'), chevron: svg('<path d="m9 18 6-6-6-6"/>') };
      const nav = document.createElement("nav"); nav.id = "fil"; nav.className = "fil"; nav.setAttribute("aria-label", "Où je suis");
      const bouton = (icone, titre, fn, cls) => { const b = Object.assign(document.createElement("button"), { type: "button", className: "fil-btn" + (cls ? " " + cls : ""), innerHTML: icone, title: titre }); b.setAttribute("aria-label", titre); b.onclick = fn; return b; };
      const parent = opts.haut || (items.length > 1 ? items[items.length - 2] : null);
      const haut = bouton(I.haut, "Monter d’un niveau", () => { if (!parent) return; if (parent.onClick) parent.onClick(); else if (parent.href) location.href = parent.href; });
      if (!parent) haut.disabled = true;
      const chemin = document.createElement("ol"); chemin.className = "fil-chemin";
      items.forEach((it, i) => {
        const li = document.createElement("li"), dernier = i === items.length - 1;
        const c = dernier ? Object.assign(document.createElement("span"), { className: "crumb courant", textContent: it.label }) : it.href ? Object.assign(document.createElement("a"), { className: "crumb", href: it.href, textContent: it.label }) : Object.assign(document.createElement("button"), { type: "button", className: "crumb", textContent: it.label, onclick: it.onClick });
        c.title = it.label; if (dernier) c.setAttribute("aria-current", "page"); li.append(c);
        if (!dernier) li.append(Object.assign(document.createElement("span"), { className: "fil-sep-chemin", innerHTML: I.chevron, ariaHidden: "true" }));
        chemin.append(li);
      });
      const defaire = bouton(svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'), "Annuler (Ctrl+Z)", () => Hub.annuler(), "optionnel"), refaire = bouton(svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'), "Rétablir (Ctrl+Y)", () => Hub.refaire(), "optionnel"); defaire.id = "fil-annuler"; refaire.id = "fil-refaire";
      nav.append(bouton(I.retour, "Page précédente", () => history.back()), bouton(I.avant, "Page suivante", () => history.forward(), "optionnel"), haut, bouton(I.actualiser, "Actualiser", opts.rafraichir || (() => location.reload()), "optionnel"), chemin);
      bar.after(nav);   // seconde ligne de l'en-tête (masquée sur téléphone)
      Hub.majHistorique();
      Hub.placerRecherche();
    },
    filParDefaut(actif) {
      const NOMS = { accueil: "Accueil", documentation: "Documentation", inscriptions: "Inscriptions", outils: "Outils", compte: "Mon compte", chatgdb: "ChatGDB", partage: "Partage aux assistants", administration: "Administration", aide: "Aide", guide: "Guide" };
      const nom = NOMS[actif] || document.title.replace(/\s*·.*$/, "") || "Intranet";
      return actif === "accueil" ? [{ label: "Accueil" }] : [{ label: "Accueil", href: ROOT.href + "index.html" }, { label: nom }];
    },

    // Valeur du champ de recherche de l'en-tête (ex. en arrivant sur outils.html?q=...) : Hub.onSearch n'est posé
    // qu'après coup par la page, donc on met à jour le champ sans redéclencher onSearch (déjà fait par la page).
    setSearchValue(v) { if (Hub._champRecherche) Hub._champRecherche.value = v; },

    // Tiroir (menu ☰) : la liste complète (Hub.navItems), avec libellés — reprend le menu « ACCES CHEFS » de
    // l'ancien intranet. Sur téléphone, il s'ouvre par-dessus la page ; sur ordinateur, c'est la seule façon de
    // voir le libellé de chaque icône de la barre latérale (celle-ci reste réduite aux icônes seules).
    ouvrirTiroir(user, actif) {
      document.querySelectorAll(".tiroir,.tiroir-fond").forEach(n => n.remove());
      const fond = Object.assign(document.createElement("div"), { className: "tiroir-fond" });
      const tiroir = document.createElement("nav"); tiroir.className = "tiroir"; tiroir.setAttribute("aria-label", "Menu"); tiroir.tabIndex = -1;
      const avant = document.activeElement, fermer = () => { fond.remove(); tiroir.remove(); document.removeEventListener("keydown", clavier, true); if (avant && avant.isConnected) avant.focus(); };
      // Clavier : Échap ferme et rend le focus au bouton ☰ ; la tabulation reste dans le menu tant qu'il est ouvert.
      const clavier = e => {
        if (e.key === "Escape") { e.preventDefault(); fermer(); return; }
        if (e.key !== "Tab") return;
        const l = [...tiroir.querySelectorAll("a[href],button")], un = l[0], der = l[l.length - 1], ici = document.activeElement;
        if (!tiroir.contains(ici) || (e.shiftKey && (ici === un || ici === tiroir))) { e.preventDefault(); (e.shiftKey ? der : un).focus(); } else if (!e.shiftKey && ici === der) { e.preventDefault(); un.focus(); }
      };
      document.addEventListener("keydown", clavier, true);
      fond.onclick = fermer;
      const entete = document.createElement("div"); entete.className = "tiroir-entete";
      // Même mention que l'en-tête (ACCES CHEFS / MEMBRE / FAMILLE), pas « ScoutHub » : reprend « ACCES CHEFS »
      // en toutes lettres dans le tiroir de l'ancien intranet.
      entete.append(Object.assign(document.createElement("img"), { src: "assets/fsggb.png", alt: "" }), Object.assign(document.createElement("strong"), { textContent: Hub.ACCES_LABELS[Hub.normRole(user.role)] || "Intranet" }));
      const els = Hub.navItems(user).map(it => {
        const el = it.href ? Object.assign(document.createElement("a"), { href: it.href }) : Object.assign(document.createElement("button"), { type: "button" });
        el.className = "tiroir-lien" + (it.id === actif ? " actif" : ""); if (it.id === actif) el.setAttribute("aria-current", "page"); el.innerHTML = it.icon + "<span>" + it.label + "</span>";
        if (it.onClick) el.onclick = it.onClick; else el.addEventListener("click", fermer);
        return el;
      });
      const pied = document.createElement("a"); pied.className = "tiroir-pied"; pied.href = "compte.html";
      const avatar = Hub.avatar(user, "avatar");
      const chevron = document.createElement("span"); chevron.className = "tiroir-pied-chevron"; chevron.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
      pied.append(avatar, Object.assign(document.createElement("span"), { className: "tiroir-pied-mail", textContent: user.email }), chevron);
      tiroir.append(entete, ...els, pied);
      document.body.append(fond, tiroir); tiroir.focus({ preventScroll: true });
    },

    // Barre latérale (ordinateur) : icônes seules par défaut, toute la liste (Hub.navItems). Cliquer sur ☰ l'étend
    // en place (icônes + libellés, cf. toggleRail) : ça réduit le contenu, ça ne l'ouvre pas en tiroir par-dessus
    // — reprend le fonctionnement du vrai « ACCES CHEFS ». Barre du bas (téléphone) : seulement les 4 onglets.
    renderRail(user, actif) {
      document.querySelectorAll(".rail").forEach(n => n.remove());
      if (!user) return;
      const nav = document.createElement("nav");
      nav.className = "rail" + (Hub._railEtendu ? " etendu" : ""); nav.setAttribute("aria-label", "Navigation");
      Hub.navItems(user).forEach(it => {
        const el = it.href ? Object.assign(document.createElement("a"), { href: it.href }) : Object.assign(document.createElement("button"), { type: "button" });
        el.className = "rail-item" + (it.id === actif ? " actif" : ""); if (it.id === actif) el.setAttribute("aria-current", "page"); el.innerHTML = it.icon + "<span>" + it.label + "</span>";
        el.title = it.label; el.setAttribute("aria-label", it.label);
        if (it.onClick) el.onclick = it.onClick;
        nav.append(el);
      });
      document.body.append(nav);
    },

    // État étendu/réduit du rail : conservé d'une page à l'autre (site multi-pages, pas une appli monopage).
    _railEtendu: (() => { try { return sessionStorage.getItem("scouthub.railEtendu") === "1"; } catch { return false; } })(),
    toggleRail() {
      Hub._railEtendu = !Hub._railEtendu;
      try { sessionStorage.setItem("scouthub.railEtendu", Hub._railEtendu ? "1" : "0"); } catch {}
      const rail = document.querySelector(".rail"); if (rail) rail.classList.toggle("etendu", Hub._railEtendu);
    },

    // Barre du bas à 4 onglets (reprend la structure de l'ancien intranet : Accueil, Documentation, Inscriptions, Outils).
    // « actif » est l'un de ces 4 noms, ou un des autres identifiants de Hub.navItems (compte/reglages/administration),
    // ou rien. « user » : nécessaire pour construire la barre latérale ordinateur (absente si personne n'est connecté).
    // Onglets du bas et du panneau latéral. ChatGDB y est pour l'administrateur (au lieu de la rubrique Outils).
    tabs(user) {
      // Chacun ne voit que ce qui le concerne : visiteur = Accueil et Outils ; membre = + Documentation ; chef (unité, groupe), équipe nationale, administrateur = + Inscriptions, Partage, ChatGDB.
      const role = user ? Hub.normRole(user.role) : "", membre = !!user && user.fsggb !== false, chef = ["chef_unite", "chef_groupe", "equipe_nationale", "admin"].includes(role);
      // Et seulement ce que la feuille montre : Documentation, Inscriptions et Partage si l'onglet « Accueil » les cite, ChatGDB si l'onglet « Outils » le donne à la personne.
      const lignes = Hub.feuilleAccueil(), cite = page => !lignes || lignes.some(l => Hub.pageAccueil(l) === page);
      const t = Hub.TABS.filter(([id, , page]) => id === "accueil" || id === "outils" || (cite(page) && ((id === "documentation" && membre) || (id === "inscriptions" && chef && membre))));
      if (chef && cite("partage.html")) t.push(["partage", "Partage", "partage.html"]);
      let outils = null; try { outils = simule() ? null : JSON.parse(localStorage.getItem("scouthub.outils")).outils; } catch {}
      if (chef && (!outils || outils.some(o => /(^|\/)ChatGDB\/?$/.test(String(o.lien || "").split("?")[0])))) t.push(["chatgdb", "ChatGDB", new URL("../ChatGDB/", ROOT).pathname]);   // vraie page du portail (plus d'iframe)
      return t;
    },
    // Onglet « Accueil » de la feuille (nom, lien, image) : dernière lecture gardée, relue en arrière-plan au plus toutes les 5 minutes.
    feuilleAccueil() { try { return simule() ? null : JSON.parse(localStorage.getItem("scouthub.accueil")).lignes || null; } catch { return null; } },
    async lireAccueil(force) {
      let vu = null; try { vu = JSON.parse(localStorage.getItem("scouthub.accueil")); } catch {}
      if (!force && !simule() && vu && Date.now() - vu.t < 300000) return vu.lignes;
      const lignes = (await Hub.call("menu", { menu: "Accueil" })).rubriques;
      if (!simule()) { try { localStorage.setItem("scouthub.accueil", JSON.stringify({ t: Date.now(), lignes })); } catch {} }
      return lignes;
    },
    // Page d'une ligne de « Accueil » : « #view=Nom » (adresse d'une vue AppSheet) → la page du même nom ici ; une adresse https ou une page relative → telle quelle.
    pageAccueil(l) {
      const vues = { documentation: "documentation.html", inscriptions: "inscriptions.html", "partage aux assistants": "partage.html", outils: "outils.html", aide: "aide.html", guide: "guide.html", "mon compte": "compte.html" };
      const lien = String(l.lien || ""), vue = /^#view=(.+)/i.exec(lien), nom = t => String(t || "").trim().toLowerCase();
      if (!lien || vue) return vues[nom(vue ? vue[1] : l.nom)] || "";
      return /^https:\/\/[^\s"'<>\\]+$/.test(lien) || /^[\w-]+\.html(\?[\w=&%.-]*)?$/.test(lien) ? lien : "";
    },
    TABS: [["accueil", "Accueil", "index.html"], ["outils", "Outils", "outils.html"], ["documentation", "Documentation", "documentation.html"], ["inscriptions", "Inscriptions", "inscriptions.html"]],
    // Barre du bas intelligente (toutes les pages) : elle se range en descendant dans la page, revient dès qu'on remonte ou en bas de page.
    masquageBarreBas(nav) {
      if (Hub._scrollBas) removeEventListener("scroll", Hub._scrollBas);
      let y = scrollY, cache = false;
      Hub._scrollBas = () => {
        const n = document.querySelector(".bottom-tabs"); if (!n) return;
        const d = scrollY - y, fin = innerHeight + scrollY >= document.documentElement.scrollHeight - 8;
        if (Math.abs(d) < 6) return;
        const veut = d > 0 && scrollY > 80 && !fin; if (veut !== cache) { cache = veut; n.classList.toggle("rangee", cache); }
        y = scrollY;
      };
      addEventListener("scroll", Hub._scrollBas, { passive: true });
    },
    renderTabs(actif, user) {
      Hub._actif = actif;
      Hub.renderFil(Hub.filParDefaut(actif));   // fil d'Ariane de la page (les pages à niveaux multiples le remplacent ensuite)
      document.querySelectorAll(".bottom-tabs").forEach(n => n.remove());   // plus de barre du bas : les entrées sont dans le panneau latéral (tiroir ☰)
      Hub.renderRail(user, actif);
      // La feuille a changé (rubrique ajoutée ou retirée) : le menu suit, sans recharger la page.
      if (user && window.SCOUTHUB_AUTH_API) { const avant = JSON.stringify(Hub.tabs(user)); Hub.lireAccueil().then(() => { if (Hub._actif === actif && JSON.stringify(Hub.tabs(user)) !== avant) Hub.renderRail(user, actif); }).catch(() => {}); }
    }
  };
  try { window.matchMedia("(min-width:880px)").addEventListener("change", () => Hub.placerRecherche()); } catch {}
  // Liste des outils (feuille) pas encore sur l'appareil : lue une fois, pour que les menus et ChatGDB la connaissent même sans passer par la page Outils.
  document.addEventListener("click", e => { const b = e.target.closest && e.target.closest(".rg-lat-bascule"); if (b) b.setAttribute("aria-expanded", String(b.closest(".rg-lateral").classList.toggle("ouvert"))); });   // filtres repliables sur téléphone
  if (store.get()) setTimeout(lierAppareil, 800);
  try { if (store.get() && window.SCOUTHUB_AUTH_API && !simule() && !localStorage.getItem("scouthub.outils")) setTimeout(() => { if (!localStorage.getItem("scouthub.outils")) Hub.call("outils").catch(() => {}); }, 1500); } catch {}

  // ===== Textes modifiables (administrateur) : double-clic sur n'importe quel texte de l'interface =====
  // Les textes modifiés sont rangés sur le serveur (« texte d'origine » → « texte affiché ») et appliqués à tout le monde.
  (function textesModifiables() {
    if (!window.SCOUTHUB_AUTH_API) return;      // version GitHub seule : pas de serveur pour les ranger
    const CLE = "scouthub.textes", IGNORE = "script,style,input,textarea,select,svg,code,pre,[data-app],[data-titre],.tb-search,.rs-liste,#hello,.ex-item,#bar,.fil,.rail,.bottom-tabs,nav,table,#apps-barre,.ctx-menu,dialog,[data-donnee]";   // seulement les textes du contenu des pages
    let map = {}; try { map = JSON.parse(localStorage.getItem(CLE) || "{}") || {}; } catch {}
    // Seuls les textes qui viennent des feuilles du classeur (boutons de l\u2019accueil, rubriques des menus, contenu de Documentation) se modifient.
    const ZONES = "#cartes,#home,#rb-contenu,#rb-h1";
    const feuille = el => !el.children.length && !!el.closest(ZONES) && !el.closest(IGNORE);
    const clean = t => String(t || "").replace(/\s+/g, " ").trim();
    let occupe = false, minuteur = 0;
    function appliquer(racine) {
      if (occupe || !Object.keys(map).length) return;
      occupe = true;
      try {
        (racine || document.body).querySelectorAll("*").forEach(el => {
          if (!feuille(el)) return;
          const orig = el.dataset.orig || clean(el.textContent);
          if (!orig || orig.length > 400) return;
          const v = map[orig];
          if (v !== undefined && clean(el.textContent) !== v) { el.dataset.orig = orig; el.textContent = v; }
          else if (v === undefined && el.dataset.orig) { el.textContent = el.dataset.orig; delete el.dataset.orig; }
        });
      } finally { occupe = false; }
    }
    const planifier = () => { clearTimeout(minuteur); minuteur = setTimeout(() => appliquer(), 120); };
    function charger() {
      Hub.call("textes").then(o => { const m = {}; (o.textes || []).forEach(t => { m[t.orig] = t.valeur; }); map = m; try { localStorage.setItem(CLE, JSON.stringify(m)); } catch {} appliquer(); }).catch(() => {});
    }
    const estAdmin = () => Hub.edition();
    function editer(el) {
      if (el.isContentEditable) return;
      const orig = el.dataset.orig || clean(el.textContent); if (!orig || orig.length > 400) return;
      el.contentEditable = "plaintext-only"; el.classList.add("texte-edite"); el.focus();
      const sel = getSelection(); sel.selectAllChildren(el);
      let fini = false;
      const fin = async ok => {
        if (fini) return; fini = true; el.contentEditable = "false"; el.removeAttribute("contenteditable"); el.classList.remove("texte-edite");
        const v = clean(el.textContent);
        if (!ok || v === clean(map[orig] !== undefined ? map[orig] : orig)) { el.textContent = map[orig] !== undefined ? map[orig] : orig; return; }
        const avant = map[orig] !== undefined ? map[orig] : ""; try { const rep = await Hub.call("texteEcrire", { orig, valeur: v }); if (rep.avertissement && !window._avertiTextes) { window._avertiTextes = 1; alert(rep.avertissement); }
          const poser = async val => { await Hub.call("texteEcrire", { orig, valeur: val }); if (!val || val === orig) delete map[orig]; else map[orig] = val; try { localStorage.setItem(CLE, JSON.stringify(map)); } catch {} document.querySelectorAll("*").forEach(n => { if (n.dataset && n.dataset.orig === orig) { n.textContent = val || orig; if (!val || val === orig) n.removeAttribute("data-orig"); } }); appliquer(); };
          Hub.enregistrerAction({ libelle: "texte « " + orig.slice(0, 30) + " »", annuler: () => poser(avant), refaire: () => poser(v) }); if (!v || v === orig) { delete map[orig]; el.removeAttribute("data-orig"); el.textContent = orig; } else { map[orig] = v; el.dataset.orig = orig; } try { localStorage.setItem(CLE, JSON.stringify(map)); } catch {} appliquer(); }
        catch (e) { el.textContent = map[orig] !== undefined ? map[orig] : orig; alert("Texte non enregistré : " + e.message); }
      };
      el.addEventListener("blur", () => fin(true), { once: true });
      el.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); el.blur(); } else if (e.key === "Escape") { e.preventDefault(); fini = true; el.contentEditable = "false"; el.removeAttribute("contenteditable"); el.classList.remove("texte-edite"); el.textContent = map[orig] !== undefined ? map[orig] : orig; } });
    }
    let attente = null;
    function activer() {
      if (document.body.classList.contains("edition-textes")) return;
      document.body.classList.add("edition-textes");
      // Mode édition : un simple clic sur un texte de ces zones le modifie (un lien ne s'ouvre pas) ; plus besoin de double-clic.
      document.addEventListener("click", ev => {
        if (!estAdmin() || ev.target.closest(".tb-pop,.ctx-menu,dialog,[contenteditable]")) return;
        const cible = ev.target.closest && ev.target.closest("*"); if (!cible || !cible.closest(ZONES)) return;
        const a = cible.closest("a[href]");
        const leaf = feuille(cible) ? cible : (a ? [...a.querySelectorAll("*")].find(feuille) : null);
        if (leaf) { ev.preventDefault(); ev.stopPropagation(); editer(leaf); }
        else if (a && !a.closest("[data-app]")) { ev.preventDefault(); ev.stopPropagation(); }   // lien sans texte modifiable : on ne le suit pas en mode édition
      }, true);
    }
    const attacher = () => { appliquer(); charger(); new MutationObserver(planifier).observe(document.body, { childList: true, subtree: true, characterData: true }); setInterval(() => { if (estAdmin()) activer(); }, 1500); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", attacher); else attacher();
  })();
  addEventListener("keydown", e => { if (!(e.ctrlKey || e.metaKey) || e.target.closest("input,textarea,select,[contenteditable]")) return; const k = e.key.toLowerCase(); if (k === "z" && !e.shiftKey) { e.preventDefault(); Hub.annuler(); } else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); Hub.refaire(); } });
})();

// Lien d'évitement « Aller au contenu » (clavier, lecteurs d'écran) : visible seulement au focus.
(() => { const poser = () => { const m = document.querySelector("main"); if (!m || document.querySelector(".skip-lien") || !document.querySelector("link[href*=\"hub.css\"]")) return;   // seulement dans les pages du portail (feuille hub.css chargée) : les applications qui réutilisent common.js n'ont pas ce style
  if (!m.id) m.id = "contenu"; m.tabIndex = -1;
  const a = Object.assign(document.createElement("a"), { className: "skip-lien", href: "#" + m.id, textContent: "Aller au contenu" }); document.body.prepend(a); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", poser); else poser(); })();

// Onglets (role="tablist") au clavier : flèches gauche/droite, Début et Fin ; seul l'onglet actif est dans l'ordre de tabulation.
(() => {
  const visibles = l => [...l.querySelectorAll('[role="tab"]')].filter(t => !t.hidden);
  addEventListener("keydown", e => {
    const t = e.target.closest && e.target.closest('[role="tab"]'), l = t && t.closest('[role="tablist"]'); if (!l) return;
    const o = visibles(l), i = o.indexOf(t), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: o.length - 1 }[e.key]; if (n === undefined) return;
    e.preventDefault(); const c = o[(n + o.length) % o.length]; c.focus(); c.click();
  });
  const regler = () => document.querySelectorAll('[role="tablist"]').forEach(l => { const o = visibles(l), a = o.some(t => t.getAttribute("aria-selected") === "true"); o.forEach((t, i) => { t.tabIndex = t.getAttribute("aria-selected") === "true" || (!a && !i) ? 0 : -1; }); });
  const poser = () => { const ls = document.querySelectorAll('[role="tablist"]'); if (!ls.length) return; regler(); ls.forEach(l => new MutationObserver(regler).observe(l, { subtree: true, attributes: true, attributeFilter: ["aria-selected", "hidden"] })); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", poser); else poser();
})();
