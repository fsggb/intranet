// Page d'autorisation de la connexion unifiée : une application (de n'importe quel site, ou une page locale) demande à identifier la
// personne. Paramètres (fournis par l'application, jamais enregistrés à l'avance) :
//   retour    adresse où renvoyer la personne (mode redirection) ; absent en mode fenêtre
//   origine   mode fenêtre : origine déclarée par l'application (non vérifiée : l'écran le dit)
//   mode      "popup" | "redirect"
//   challenge preuve PKCE (SHA-256 en base64url du verifier gardé par l'application)
//   state     valeur renvoyée telle quelle à l'application
//   scopes    droits demandés (noms séparés par des espaces) ; nom : nom affiché de l'application
(async () => {
  "use strict";
  const { $ } = Hub, p = new URLSearchParams(location.search), zone = $("aut");
  const el = (t, props, ...k) => { const n = Object.assign(document.createElement(t), props || {}); n.append(...k); return n; };
  const mode = p.get("mode") === "popup" ? "popup" : "redirect", state = (p.get("state") || "").slice(0, 200), challenge = p.get("challenge") || "", nom = (p.get("nom") || "").slice(0, 60);
  const scopes = (p.get("scopes") || "profil").split(/[\s,]+/).filter(x => /^[a-z0-9._:\/-]{1,80}$/i.test(x)).slice(0, 20);
  let retour = "", origine = "";
  if (mode === "redirect") { try { const u = new URL(p.get("retour") || ""); if (/^https?:$/.test(u.protocol)) { retour = u.href; origine = u.origin; } } catch { origine = ""; } }   // jamais « javascript: », « data: »… : seulement une vraie adresse de site
  else { origine = p.get("origine") || "null"; if (!/^https?:\/\//.test(origine)) origine = "null"; }   // page ouverte depuis un fichier : origine « null »
  const erreur = m => { zone.textContent = ""; zone.append(el("div", { className: "aut-carte" }, el("h1", { textContent: "Connexion impossible" }), el("p", { textContent: m }))); };
  if (!origine || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return erreur("La demande est incomplète : l'application doit fournir son adresse de retour et sa preuve de connexion.");
  // Pas connecté : l'intranet a déjà renvoyé vers la connexion (puis revient ici). La personne est reconnue par le cookie de session de l'intranet, pas par le stockage local.
  let user = { email: "" };
  const LIB = { profil: "Vous identifier : nom, adresse e-mail, photo, profil dans la fédération (adhérent, chef d'unité…), groupe et unité", drive: "Google Drive : tous vos fichiers", "drive.file": "Google Drive : les fichiers créés ou ouverts avec cette application", "drive.readonly": "Google Drive : lecture de tous vos fichiers", sheets: "Google Sheets : lire et modifier vos feuilles", docs: "Google Docs : lire et modifier vos documents", calendar: "Google Agenda : lire et modifier vos agendas", "calendar.readonly": "Google Agenda : lecture", "gmail.send": "Gmail : envoyer des messages", "gmail.readonly": "Gmail : lire vos messages", gmail: "Gmail : lire et gérer vos messages", contacts: "Google Contacts" };
  const terminer = code => {
    if (mode === "popup") {
      const cible = origine === "null" ? "*" : origine;
      try { window.opener.postMessage({ type: "scouthub-sso", code, state }, cible); } catch { return erreur("La fenêtre de l'application n'est plus ouverte : fermez cette fenêtre et recommencez."); }
      zone.textContent = ""; zone.append(el("div", { className: "aut-carte" }, el("h1", { textContent: "Connexion réussie" }), el("p", { textContent: "Vous pouvez fermer cette fenêtre." }))); setTimeout(() => window.close(), 400); return;
    }
    const u = new URL(retour); u.searchParams.set("scouthub_code", code); if (state) u.searchParams.set("scouthub_state", state); location.replace(u.href);
  };
  const demander = async consentir => {
    const r = await fetch("/_app/code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ origine, challenge, scopes: scopes.join(" "), nom, consentir }), credentials: "same-origin", cache: "no-store" });
    const o = await r.json().catch(() => ({})); if (!o.ok) throw new Error(o.error && o.error.message || "Erreur."); if (o.email) user = { email: o.email }; return o;
  };
  try {
    const o = await demander(false);
    if (o.code && origine !== "null") return terminer(o.code);   // déjà autorisée : retour immédiat. Jamais pour une page locale : n'importe quel site peut se dire « local »
    const local = origine === "null" || /^http:/.test(origine), fede = /^https:\/\/(fsggb\.github\.io|intranet\.fsggb\.workers\.dev|([\w-]+\.)?fsggb\.fr)$/.test(origine);
    // Sites de la fédération qui ne demandent que l'identité : autorisés d'office (pas d'écran à montrer à chaque outil de la maison)
    if (fede && scopes.every(s => s === "profil")) return terminer((await demander(true)).code);
    zone.textContent = "";
    const carte = el("div", { className: "aut-carte" });
    carte.append(el("img", { src: "assets/fsggb.png", alt: "", width: 56, height: 56 }), el("h1", { textContent: (nom ? "« " + nom + " »" : "Une application") + " demande à vous connecter" }),
      el("p", { className: "aut-orig" }, el("b", { textContent: origine === "null" ? "Page ouverte depuis un fichier de votre appareil" : origine }), el("span", { textContent: local ? " — site de test ou local, non vérifié" : fede ? " — site de la fédération" : " — site extérieur à la fédération" })),
      el("p", { textContent: "Connecté en tant que " + user.email + ". L'application pourra :" }),
      el("ul", {}, ...scopes.map(s => el("li", { textContent: LIB[s] || ("Droit « " + s + " »") }))));
    if (scopes.some(s => s !== "profil")) carte.append(el("p", { className: "muted", textContent: "Les droits Google sont demandés séparément par Google, au moment où l'application s'en sert." }));
    if (!fede) carte.append(el("p", { className: "aut-alerte", textContent: "N'autorisez que les sites que vous connaissez. Vous pourrez retirer cet accès à tout moment dans Mon compte." }));
    const oui = el("button", { type: "button", className: "primary", textContent: "Autoriser" }), non = el("button", { type: "button", className: "ghost", textContent: "Refuser" });
    oui.onclick = async () => { oui.disabled = true; try { const r = await demander(true); terminer(r.code); } catch (e) { erreur(e.message); } };
    non.onclick = () => { if (mode === "popup") { try { window.opener.postMessage({ type: "scouthub-sso", erreur: "refuse", state }, origine === "null" ? "*" : origine); } catch {} window.close(); } else { try { const u = new URL(retour); u.searchParams.set("scouthub_erreur", "refuse"); if (state) u.searchParams.set("scouthub_state", state); location.replace(u.href); } catch { erreur("Refusé."); } } };
    carte.append(el("div", { className: "aut-actions" }, non, oui)); zone.append(carte);
  } catch (e) { erreur(e.message); }
})();
