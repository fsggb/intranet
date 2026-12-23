/*
 * Connexion unifiée FSGGB — une ligne dans la page, aucune inscription préalable de l'application.
 *
 *   <script src="https://intranet.fsggb.workers.dev/sso.js" data-scopes="profil"></script>
 *   <script>
 *     ScoutHubSSO.ready.then(user => {          // user = { email, name, picture, role, fsggb, groupe_id, unite_id } ou null
 *       if (!user) { /* afficher un bouton « Se connecter » qui appelle ScoutHubSSO.login() *\/ }
 *     });
 *   </script>
 *
 * Marche depuis n'importe quel site (GitHub Pages, Netlify, Apps Script servi en HTML…), depuis http://localhost, et même depuis un
 * fichier HTML ouvert sur un ordinateur ou un téléphone (mode « fenêtre »). C'est la page elle-même qui fournit son adresse de retour
 * et ses droits : rien n'est à déclarer côté fédération.
 *
 * Fonctionnement (OAuth + PKCE) : la page génère une preuve secrète (verifier) et en envoie l'empreinte (challenge) à l'intranet ;
 * la personne, déjà connectée à l'intranet, autorise l'application (une fois par site) ; l'intranet renvoie un code à usage unique ;
 * la page l'échange avec sa preuve contre l'identité et un jeton LIMITÉ à l'identité (jamais une session du portail).
 *
 * Options (attributs de la balise script, tous facultatifs) :
 *   data-scopes="profil drive.file calendar"   droits annoncés à la personne (voir ScoutHubSSO.SCOPES) ; défaut « profil »
 *   data-app="Nom de l'outil"                  nom montré sur l'écran d'autorisation
 *   data-mode="auto|redirect|popup"            auto : redirection sur un site http(s), fenêtre sur un fichier local
 *   data-auto="non"                            ne fait rien tout seul : la page appelle ScoutHubSSO.login() (bouton)
 *                                              (sans cette option : redirection automatique sur un site http(s) ; sur un fichier local, la
 *                                              connexion s'ouvre au premier appui/clic/touche ; l'événement « scouthub-sso » annonce l'identité)
 *   data-persister="oui"                       garde la connexion dans le stockage local du site (par défaut : seulement le temps de l'onglet ;
 *                                              la connexion durable est celle de l'intranet, jamais celle du site)
 *
 * Services Google (Drive, Agenda, Sheets, Gmail…) :
 *   const jeton = await ScoutHubSSO.google(["drive.file"]);          // jeton d'accès Google, 1 heure
 *   await ScoutHubSSO.fetchGoogle("https://www.googleapis.com/drive/v3/files", { scopes: ["drive.readonly"] });
 * Google exige que l'origine de la page soit déclarée dans la console Google (une fois, par l'administrateur) : voir docs/connexion-unifiee.md.
 */
(() => {
  "use strict";
  if (window.ScoutHubSSO) return;
  const script = document.currentScript, ds = (script && script.dataset) || {};
  const HUB = script && script.src ? new URL(script.src).origin : "https://intranet.fsggb.workers.dev", AUTH = "https://auth.fsggb.workers.dev";
  const NOM = ds.app || "", MODE = ds.mode || "auto", DROITS = (ds.scopes || "profil").split(/[\s,]+/).filter(Boolean);
  const CLIENT_GOOGLE = "746804418411-qp582kgsv182ljo33vs0hh3dbcu75kie.apps.googleusercontent.com";
  const K = { jeton: "scouthub.sso.jeton", user: "scouthub.sso.user", scopes: "scouthub.sso.scopes", pkce: "scouthub.sso.pkce", essai: "scouthub.sso.essai" };
  const ls = { lire: k => { try { return localStorage.getItem(k); } catch { return null; } }, ecrire: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* stockage bloqué */ } } };
  const ss = { lire: k => { try { return sessionStorage.getItem(k); } catch { return null; } }, ecrire: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* ignoré */ } } };
  // Par défaut la page ne garde RIEN : à chaque ouverture elle demande au gestionnaire de connexion (l'intranet) qui est connecté maintenant, de sorte qu'un changement de compte
  // (ou une déconnexion) y est répercuté dès l'actualisation. data-cache="onglet" garde l'identité le temps de l'onglet ; data-persister="oui" dans le stockage local du site.
  const mem = ds.persister === "oui" ? ls : ds.cache === "onglet" ? ss : { lire: () => null, ecrire: () => {} };
  const etat = { user: null, jeton: null, scopes: [] };
  // La référence durable de la connexion est celle de l'intranet (le « gestionnaire de connexion »), pas ce site : par défaut, la page ne garde l'identité que le temps de l'onglet (sessionStorage, effacé à sa fermeture) pour ne pas refaire l'aller-retour à chaque page ; data-persister="oui" la garde dans le stockage local du site.

  // ---------- outils ----------
  const b64url = octets => { let b = ""; new Uint8Array(octets).forEach(c => { b += String.fromCharCode(c); }); return btoa(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const aleatoire = () => b64url(crypto.getRandomValues(new Uint8Array(32)));   // 43 caractères
  const empreinte = async t => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
  async function api(chemin, corps) {
    let r; try { r = await fetch(AUTH + chemin, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }); } catch { const e = new Error("Serveur injoignable."); e.reseau = true; throw e; }
    const o = await r.json().catch(() => ({})); if (!o.ok) { const e = new Error((o.error && o.error.message) || "Erreur."); e.statut = r.status; throw e; } return o;
  }
  const effectif = () => MODE === "popup" ? "popup" : MODE === "redirect" ? "redirect" : (/^https?:$/.test(location.protocol) ? "redirect" : "popup");
  const retourPropre = () => { const u = new URL(location.href); ["scouthub_code", "scouthub_state", "scouthub_erreur"].forEach(k => u.searchParams.delete(k)); u.hash = ""; return u.href; };
  const adresseAutorisation = (mode, challenge, state) => HUB + "/autoriser.html?" + new URLSearchParams({ mode, challenge, state, scopes: DROITS.join(" "), nom: NOM || document.title.slice(0, 60), ...(mode === "popup" ? { origine: /^https?:/.test(location.origin) ? location.origin : "null" } : { retour: retourPropre() }) });
  function garder(o) { etat.user = o.user; etat.jeton = o.jeton; etat.scopes = o.scopes || []; mem.ecrire(K.jeton, o.jeton); mem.ecrire(K.user, JSON.stringify(o.user)); mem.ecrire(K.scopes, (o.scopes || []).join(" ")); ss.ecrire(K.essai, null); try { window.dispatchEvent(new CustomEvent("scouthub-sso", { detail: o.user })); } catch { /* ignoré */ } return o.user; }
  const echanger = (code, verifier) => api("/auth/app/echanger", { code, verifier }).then(garder);

  // ---------- connexion ----------
  async function login(options) {
    const mode = options && options.mode || effectif(), verifier = aleatoire(), challenge = await empreinte(verifier), state = aleatoire();
    if (mode === "redirect") { ss.ecrire(K.pkce, JSON.stringify({ verifier, state })); location.assign(adresseAutorisation("redirect", challenge, state)); return new Promise(() => {}); }
    // mode fenêtre : fonctionne depuis un fichier local ; à appeler depuis un clic (sinon le navigateur bloque la fenêtre)
    const w = window.open(adresseAutorisation("popup", challenge, state), "scouthub-sso", "width=480,height=680");
    if (!w) throw new Error("Le navigateur a bloqué la fenêtre de connexion : autorisez-la puis recommencez.");
    return new Promise((ok, ko) => {
      const fin = () => { removeEventListener("message", sur); clearInterval(veille); };
      const sur = ev => {
        if (ev.source !== w || ev.origin !== HUB || !ev.data || ev.data.type !== "scouthub-sso" || ev.data.state !== state) return;
        fin(); if (ev.data.erreur) return ko(new Error("Connexion refusée."));
        echanger(ev.data.code, verifier).then(ok, ko);
      };
      const veille = setInterval(() => { if (w.closed) { fin(); ko(new Error("Fenêtre de connexion fermée.")); } }, 500);
      addEventListener("message", sur);
    });
  }
  async function demarrer() {
    const q = new URLSearchParams(location.search), code = q.get("scouthub_code");
    // 1. retour de la redirection : échange du code avec la preuve gardée dans l'onglet
    if (code || q.get("scouthub_erreur")) {
      let p = null; try { p = JSON.parse(ss.lire(K.pkce) || "null"); } catch { /* ignoré */ }
      ss.ecrire(K.pkce, null); const erreur = q.get("scouthub_erreur"), bonEtat = p && q.get("scouthub_state") === p.state;
      history.replaceState(null, "", retourPropre());
      if (code && bonEtat) { try { return await echanger(code, p.verifier); } catch { /* retombe sur la suite */ } }
      if (erreur) return null;
    }
    // 2. jeton déjà gardé par cette page : vérifié auprès du serveur
    const jeton = mem.lire(K.jeton);
    if (jeton) {
      try { const o = await api("/auth/app/moi", { jeton }); return garder({ ...o, jeton }); }
      catch (e) {
        if (e.reseau) { try { const u = JSON.parse(mem.lire(K.user) || "null"); if (u) { etat.user = u; etat.jeton = jeton; etat.scopes = (mem.lire(K.scopes) || "").split(" ").filter(Boolean); return u; } } catch { /* ignoré */ } return null; }   // hors connexion : dernière identité connue
        mem.ecrire(K.jeton, null); mem.ecrire(K.user, null); mem.ecrire(K.scopes, null);   // expiré, fermé ou retiré dans Mon compte
      }
    }
    // 2 bis. reconnaissance silencieuse, SANS clic ni redirection : la page interroge l'intranet avec le cookie de ce gestionnaire de connexion.
    // Marche dans les navigateurs qui laissent les cookies de tiers (Chrome, Edge) ; Brave, Safari et Firefox les bloquent : on passe alors à l'étape suivante.
    try {
      const verifier = aleatoire(), challenge = await empreinte(verifier);
      const r = await fetch(HUB + "/_app/silencieux", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ challenge, scopes: DROITS.join(" ") }) });
      const o = await r.json(); if (o.ok && o.code) return await echanger(o.code, verifier);
    } catch { /* bloqué ou hors connexion : étape suivante */ }
    // 3. personne : sur un site http(s), la page va demander à l'intranet (silencieux si déjà autorisée) ; une seule tentative toutes les 30 s
    if (ds.auto !== "non" && effectif() === "redirect") {
      if (Date.now() - (+ss.lire(K.essai) || 0) > 30000) { ss.ecrire(K.essai, String(Date.now())); login({ mode: "redirect" }); return new Promise(() => {}); }
    }
    // 4. page ouverte depuis un fichier (pas de redirection possible) : la connexion s'ouvre dès le PREMIER geste de la personne n'importe où dans la page
    // (appui, clic, touche) : pas de bouton à viser, et le navigateur accepte la fenêtre puisqu'elle suit un geste.
    if (ds.auto !== "non" && effectif() === "popup") {
      const lancer = () => { ["pointerdown", "keydown"].forEach(e => removeEventListener(e, lancer, true)); login().catch(() => { /* fenêtre fermée ou bloquée : la page peut proposer un bouton */ }); };
      ["pointerdown", "keydown"].forEach(e => addEventListener(e, lancer, { capture: true }));
    }
    return null;
  }

  // ---------- services Google (jeton d'accès demandé à Google, au moment de l'appel) ----------
  const G = "https://www.googleapis.com/auth/";
  const SCOPES = {
    profil: "openid email profile",
    drive: G + "drive", "drive.file": G + "drive.file", "drive.readonly": G + "drive.readonly", "drive.appdata": G + "drive.appdata",
    sheets: G + "spreadsheets", "sheets.readonly": G + "spreadsheets.readonly", docs: G + "documents", "docs.readonly": G + "documents.readonly", slides: G + "presentations",
    calendar: G + "calendar", "calendar.readonly": G + "calendar.readonly", "calendar.events": G + "calendar.events",
    "gmail.readonly": G + "gmail.readonly", "gmail.send": G + "gmail.send", "gmail.compose": G + "gmail.compose", gmail: G + "gmail.modify",
    contacts: G + "contacts", "contacts.readonly": G + "contacts.readonly", tasks: G + "tasks", forms: G + "forms.body", "forms.reponses": G + "forms.responses.readonly",
    youtube: G + "youtube.readonly", photos: G + "photoslibrary.readonly", meet: G + "meetings.space.created", chat: G + "chat.messages"
  };
  const jetonsG = new Map(); let gis = null;
  const chargerGis = () => gis || (gis = new Promise((ok, ko) => {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return ok();
    const t = document.createElement("script"); t.src = "https://accounts.google.com/gsi/client"; t.async = true; t.onload = () => ok(); t.onerror = () => ko(new Error("Google indisponible (réseau).")); document.head.append(t);
  }));
  // À appeler depuis un clic de la personne (sinon la fenêtre d'autorisation de Google peut être bloquée).
  async function google(demande, options) {
    const liste = [].concat(demande || "profil").map(x => SCOPES[x] || x), cle = [...new Set(liste)].sort().join(" ");
    const connu = jetonsG.get(cle); if (connu && connu.expire > Date.now() + 60000) return connu.jeton;
    await chargerGis();
    return new Promise((ok, ko) => {
      window.google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_GOOGLE, scope: cle, hint: etat.user && etat.user.email || undefined, include_granted_scopes: true,
        callback: r => { if (!r.access_token) return ko(new Error(r.error_description || r.error || "Autorisation refusée.")); jetonsG.set(cle, { jeton: r.access_token, expire: Date.now() + (+r.expires_in || 3600) * 1000 }); ok(r.access_token); },
        error_callback: e => ko(new Error(e && e.type === "popup_failed_to_open" ? "Le navigateur a bloqué la fenêtre Google : autorisez-la puis recommencez." : "Autorisation Google impossible (" + ((e && (e.message || e.type)) || "inconnu") + ")."))
      }).requestAccessToken({ prompt: options && options.prompt || "" });
    });
  }
  async function fetchGoogle(url, o) { o = o || {}; const jeton = await google(o.scopes || ["profil"]); return fetch(url, { ...o, headers: { ...(o.headers || {}), Authorization: "Bearer " + jeton } }); }

  const roles = ["adherent", "parent", "chef_unite", "chef_groupe", "equipe_nationale", "admin"];
  window.ScoutHubSSO = {
    ready: demarrer(),
    get user() { return etat.user; }, get jeton() { return etat.jeton; }, get scopes() { return etat.scopes; },
    login, google, fetchGoogle, SCOPES,
    aRole: minimum => !!etat.user && etat.user.fsggb !== false && roles.indexOf(etat.user.role) >= roles.indexOf(minimum),   // ex. ScoutHubSSO.aRole("chef_unite")
    async logout() { const j = etat.jeton || mem.lire(K.jeton); mem.ecrire(K.jeton, null); mem.ecrire(K.user, null); mem.ecrire(K.scopes, null); etat.user = etat.jeton = null; etat.scopes = []; try { if (j) await api("/auth/app/deconnecter", { jeton: j }); } catch { /* déjà fermé */ } },
    // Pour un serveur (Apps Script, Node…) : POST https://auth.fsggb.workers.dev/auth/app/moi  { "jeton": "<jeton reçu de la page>" }  →  { ok, user, scopes, origine }
    verifierCoteServeur: jeton => api("/auth/app/moi", { jeton })
  };
})();
