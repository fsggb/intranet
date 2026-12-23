(() => {
  "use strict";
  { const d = document.getElementById("auth-autre"); if (d && !window.SCOUTHUB_GOOGLE_CLIENT_ID) d.open = true; }
  const { $, say, store } = Hub;
  // ---------- connexion : Google ou code à 6 chiffres reçu par e-mail (aucune inscription, aucun mot de passe) ----------
  let sentTo = "", resendTimer = 0;
  const DOMAINE = /^[^@\s]+@fsggb\.fr$/i;
  function step(n) {
    $("step-mail").hidden = n !== 1; $("step-code").hidden = n !== 2; say($("auth-status"), "");
    document.querySelector(".auth-main").classList.toggle("etape-code", n === 2);
    setTimeout(() => $(n === 1 ? "email" : "code").focus(), 0);
  }
  function cooldown(sec) {
    clearInterval(resendTimer); const b = $("code-resend"); b.disabled = true;
    let left = sec; const tick = () => { b.textContent = left > 0 ? "Renvoyer un code (" + left + " s)" : "Renvoyer un code"; if (left-- <= 0) { clearInterval(resendTimer); b.disabled = false; } };
    tick(); resendTimer = setInterval(tick, 1000);
  }
  async function askCode() {
    const email = $("email").value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return say($("auth-status"), "Saisissez une adresse e-mail valide.", true);
    $("auth-submit").disabled = true; say($("auth-status"), "Envoi du code…");
    try { await Hub.call("codeDemander", { email, humain: await Hub.jetonHumain() }); sentTo = email; $("sent-to").textContent = email; $("code").value = ""; step(2); cooldown(45); }
    catch (e) { say($("auth-status"), e.message, true); }
    finally { $("auth-submit").disabled = false; }
  }
  async function sendCode() {
    const code = $("code").value.replace(/\D/g, "");
    if (code.length !== 6) return say($("auth-status"), "Le code comporte 6 chiffres.", true);
    $("code-submit").disabled = true; say($("auth-status"), "Vérification…");
    try {
      const out = await Hub.call("codeVerifier", { email: sentTo, code });
      store.set(out.token); Hub.user = out.user; Hub.cacheUser(out.user); $("code").value = ""; enter();
    } catch (e) { say($("auth-status"), e.message, true); $("code").select(); }
    finally { $("code-submit").disabled = false; }
  }
  $("auth-form").addEventListener("submit", ev => { ev.preventDefault(); $("step-code").hidden ? askCode() : sendCode(); });
  $("code").addEventListener("input", () => { const d = $("code").value.replace(/\D/g, "").slice(0, 6); $("code").value = d; if (d.length === 6) sendCode(); });
  $("code-resend").onclick = () => askCode();
  $("code-back").onclick = () => { clearInterval(resendTimer); step(1); };

  // Retour vers l'application ou la page qui a demandé la connexion (adresses relatives du site uniquement).
  function goNext() {
    let next = new URLSearchParams(location.search).get("next");
    // Page d'autorisation d'une application (connexion unifiée) : son adresse porte une longue liste de paramètres (adresse de retour, preuve…)
    // qui ne passent pas le filtre ci-dessous ; on accepte la page elle-même (c'est elle qui valide ses paramètres), jamais un autre chemin.
    if (next && /^autoriser\.html(\?.*)?$/.test(next) && next.length < 3000) { location.replace(next); return true; }
    if (next && /^[\w\-\/.?=&%]+$/.test(next) && !next.startsWith("//") && !/^[a-z]+:/i.test(next)) {
      // Sans « / » de tête : relatif au portail (ex. « compte.html », envoyé par Hub.toLogin() pour une page de
      // ScoutHub lui-même). Avec un « / » de tête : adresse absolue réelle d'une autre application de la fédération
      // (ex. « /ScoutMap/index.html », « /ChatGDB/ ») — CathIA, ScoutMap, ChatGDB, ScoutCraft/ScoutCAD/ScoutDraft se
      // publient chacune seules sur leur propre adresse de haut niveau depuis la migration (apps.txt) : ne plus la
      // réécrire comme un sous-dossier du portail, ça n'existe plus (corrige un retour cassé vers ces applications).
      location.replace(next); return true;
    }
    return false;
  }

  // Connexion Google (prioritaire) : active seulement quand config.js contient l'identifiant client.
  let googleReady = false;
  function setupGoogle() {
    const id = window.SCOUTHUB_GOOGLE_CLIENT_ID;
    if (!id || !window.SCOUTHUB_API || googleReady) return;
    googleReady = true;
    const s = Object.assign(document.createElement("script"), { src: "https://accounts.google.com/gsi/client", async: true });
    s.onload = () => {
      if (!window.google || !google.accounts) return;
      google.accounts.id.initialize({
        client_id: id, ux_mode: "popup", auto_select: false,
        callback: async resp => {
          say($("auth-status"), "Un instant…");
          try {
            // Photo de compte Google (out.user.picture) : vérifiée et renvoyée par le serveur (auth.js), qui l'a
            // lue dans le jeton Google et conservée en base — pas besoin de la relire côté client.
            const out = await Hub.call("google", { credential: resp.credential });
            store.set(out.token); Hub.user = out.user; Hub.cacheUser(out.user); enter();
          } catch (e) { say($("auth-status"), e.message, true); }
        }
      });
      if (new URLSearchParams(location.search).has("choisir")) { try { google.accounts.id.disableAutoSelect(); google.accounts.id.prompt(); } catch {} }   // « Changer de compte » : le choix du compte Google s'ouvre tout de suite
      $("g-block").hidden = false;      // affiché d'abord : la largeur disponible devient mesurable (téléphone)
      google.accounts.id.renderButton($("g-btn"), { theme: "outline", size: "large", shape: "pill", text: "continue_with", locale: "fr", width: Math.max(200, Math.min(340, $("auth-form").clientWidth || 340)) });
    };
    s.onerror = () => { $("auth-autre").open = true; say($("auth-status"), "La connexion Google n’a pas pu se charger (réseau ou bloqueur de publicités). Utilisez le code reçu par e-mail."); };
    document.head.append(s);
  }

  function showAuth() {
    setupGoogle();
    if (new URLSearchParams(location.search).has("diag")) {   // ?diag=1 : montre ce que la page envoie à Google
      const id = window.SCOUTHUB_GOOGLE_CLIENT_ID || "(aucun)";
      $("g-diag").hidden = false; $("g-diag").textContent = "Diagnostic Google — identifiant : " + id + " · origine du site : " + location.origin + " (à déclarer dans « Origines JavaScript autorisées »)";
    }
    Hub.renderBar(null, "Connexion");
    $("home").hidden = true; $("auth").hidden = false;
    if (!window.SCOUTHUB_API) say($("auth-status"), "Le serveur de l’intranet n’est pas encore configuré (config.js).", true);
    if ($("auth-autre").open) setTimeout(() => $("email").focus(), 0);   // le champ est dans un volet replié : rien à cibler tant qu'il n'est pas ouvert
  }

  // ---------- accueil : tableau de bord léger (raccourcis). La grille d'applications vit désormais sur outils.html,
  // la structure (Accueil/Documentation/Inscriptions/Outils) reprend l'ancien intranet (Hub.renderTabs, common.js). ----------
  function showHome() {
    $("auth").hidden = true; $("home").hidden = false;
    Hub.renderBar(Hub.user, "Accueil"); Hub.renderTabs("accueil", Hub.user);
    // showHome() n'est appelée qu'une fois connecté (showAuth() sinon) : Hub.user existe toujours ici.
    $("hello").textContent = "Bonjour, " + Hub.prenom(Hub.user);
    { const n = Hub.noticePartage(Hub.user); if (n && !document.querySelector(".notice-partage")) $("hello").after(n); }
    // Les boutons sont les lignes de l'onglet « Accueil » de la feuille (nom, lien, image), dans leur ordre ; seuls ceux qui concernent la personne s'affichent.
    const zone = document.querySelector("#home .dash-cards"); let montre = "";
    const dessiner = lignes => {
      const sig = JSON.stringify(lignes); if (sig === montre) return; montre = sig; zone.textContent = "";
      const permis = new Set(Hub.tabs(Hub.user).map(t => t[2])), reserves = new Set(["documentation.html", "inscriptions.html", "partage.html"]);
      lignes.forEach(l => {
        const page = Hub.pageAccueil(l); if (!page || (reserves.has(page) && !permis.has(page))) return;
        const c = Object.assign(document.createElement("a"), { className: "dash-card", href: page }); if (/^https:/.test(page)) { c.target = "_blank"; c.rel = "noopener noreferrer"; }
        const lib = Object.assign(document.createElement("span"), { className: "tile-label" }); lib.append(Object.assign(document.createElement("strong"), { textContent: l.nom }));
        c.append(lib); zone.append(c); Hub.fondCarte(c, l.image);
      });
    };
    const connues = Hub.feuilleAccueil(); if (connues) dessiner(connues); else if (!zone.children.length) for (let i = 0; i < 3; i++) zone.append(Object.assign(document.createElement("div"), { className: "tuile-attente" }));
    Hub.lireAccueil(true).then(dessiner).catch(e => { if (!Hub.feuilleAccueil()) { zone.textContent = ""; zone.append(Object.assign(document.createElement("p"), { className: "muted", textContent: "L’accueil ne peut pas s’afficher pour l’instant : " + e.message })); } });
  }
  async function enter() { await Hub.sessionIntranet(); if (!goNext()) showHome(); }

  // ---------- démarrage ----------
  // « Avec mon compte Boutique GDB » retiré (26/11) : ne fonctionnait pas, seule la connexion Google ou par
  // e-mail @fsggb.fr reste proposée.
  // Seul l'onglet Outils reste accessible sans compte (outils.html/outils.js, inchangé) : l'accueil (tableau de
  // bord) demande désormais une connexion, comme Documentation et Inscriptions (onglet.js).
  if (store.get() && window.SCOUTHUB_API) {
    // Affichage immédiat avec l'utilisateur mémorisé, vérification de la session en arrière-plan.
    Hub.user = Hub.cachedUser();
    if (Hub.user) showHome(); // sinon : on attend la vérification de la session (showAuth déjà affiché ci-dessous)
    else showAuth();
    Hub.call("me").then(o => { Hub.user = o.user; Hub.cacheUser(o.user); enter(); })
      .catch(e => { if (e && e.reseau && Hub.user) return; if (!(e && e.reseau)) store.set(null); Hub.user = null; showAuth(); });
  } else showAuth();
})();
