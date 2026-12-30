// Page « Document » : une vraie page du portail (adresse propre, en-tête, menu latéral, fil d'Ariane) qui affiche un document en plein cadre.
// L'adresse est de la forme  document.html?r=<rubrique>&d=<dossier|sous-dossier>&t=<titre>&u=<adresse du document>
// Le fil d'Ariane se reconstruit à partir de ces paramètres (rubrique et dossiers cliquables). Seules les adresses reconnues par
// Explorateur.urlIntegree (Drive, Google Docs, YouTube, fichiers de l'intranet) sont affichées : jamais une adresse libre.
(async () => {
  "use strict";
  const { $ } = Hub, p = new URLSearchParams(location.search);
  const rub = p.get("r") || "", chemin = (p.get("d") || "").split("|").filter(Boolean), titre = p.get("t") || "Document", url = p.get("u") || "";
  const el = (t, props, ...k) => { const n = Object.assign(document.createElement(t), props || {}); n.append(...k); return n; };
  { const c = Hub.cachedUser(); if (c) { Hub.renderBar(c, "Documentation"); Hub.renderTabs("documentation", c); Hub.montrerMain(); } }
  const user = await Hub.requireUser(); if (!user) return;
  Hub.renderBar(user, "Documentation"); Hub.renderTabs("documentation", user);
  document.title = titre + " · Intranet";
  const lienRub = d => "rubrique.html?r=" + encodeURIComponent(rub) + (d && d.length ? "&d=" + encodeURIComponent(d.join("|")) : "");
  const fil = [{ label: "Accueil", href: "index.html" }, { label: "Documentation", href: "documentation.html" }];
  if (rub) fil.push({ label: rub, href: lienRub([]) });
  chemin.forEach((c, i) => fil.push({ label: c, href: lienRub(chemin.slice(0, i + 1)) }));
  fil.push({ label: titre });
  Hub.renderFil(fil, { haut: fil[fil.length - 2] });
  const main = $("main"); main.hidden = false; main.textContent = "";
  const src = window.Explorateur && Explorateur.urlIntegree(url);
  main.append(el("h1", { className: "sr-only", textContent: titre }));
  const page = el("section", { id: "ex-page", className: "ex-page" });
  if (!src) { page.append(el("div", { className: "ex-erreur" }, el("div", {}, el("h2", { textContent: "Ce document ne peut pas s’afficher ici" }), url && /^https:\/\//.test(url) ? el("p", {}, el("a", { href: url, target: "_blank", rel: "noopener noreferrer", textContent: "Ouvrir dans un nouvel onglet" })) : el("p", { textContent: "Adresse du document absente ou non reconnue." })))); main.append(page); return; }
  const charge = el("div", { className: "ex-chargement", role: "status", ariaLabel: "Chargement du document" }, el("div", { className: "ex-spin" }));
  page.append(charge); main.append(page);
  const caler = () => { const b = Math.max(0, ...[...document.querySelectorAll(".topbar, .fil")].filter(n => n.offsetHeight).map(n => n.getBoundingClientRect().bottom)); if (b) page.style.top = b + "px"; const o = document.querySelector(".bottom-tabs"); page.style.bottom = (o && getComputedStyle(o).position === "fixed" ? o.offsetHeight : 0) + "px"; };
  caler(); addEventListener("resize", caler); setTimeout(caler, 600);
  const absent = message => { charge.remove(); page.append(el("div", { className: "ex-erreur" }, el("div", {}, el("h2", { textContent: "Ce document n’est pas disponible" }), el("p", { textContent: message }), ...(/^https:\/\//.test(url) ? [el("p", {}, el("a", { href: url, target: "_blank", rel: "noopener noreferrer", textContent: "Ouvrir dans un nouvel onglet" }))] : [])))); };
  // 1. Fichier de l'intranet, document Google, PDF du Drive : rendu par le serveur, affiché par notre lecteur (aucun compte Google nécessaire, même affichage partout).
  // 2. Le reste (vidéo, tableur, Word, Canva) : la page d'aperçu du site d'origine, dans le cadre.
  const cadre = () => {
    const c = el("iframe", { title: titre, allow: "autoplay; fullscreen; encrypted-media", allowFullscreen: true, src }); c.addEventListener("load", () => charge.remove());
    page.append(el("div", { className: "lec" }, ...(/^https:\/\//.test(url) ? [el("div", { className: "lec-barre" }, el("span", { className: "lec-vide" }), el("a", { href: url, target: "_blank", rel: "noopener noreferrer", textContent: "Ouvrir à part" }))] : []), c));
  };
  const lire = async adresse => {
    const r = await Hub.fichierIntranet(adresse); if (!r.ok) throw Object.assign(new Error("Document " + r.status), { statut: r.status });
    const octets = await r.arrayBuffer(), boite = el("div", { className: "lec" }); page.append(boite);
    try { await Lecteur.ouvrir(boite, octets, { titre }); } catch (e) { boite.remove(); throw e; }
    charge.remove();
  };
  if (/^\/fichier\//.test(src)) lire(src).catch(e => absent(e.statut === 403 ? "Ce document est réservé aux chefs." : e.statut === 404 ? "Le fichier n’a pas été trouvé : il a peut-être été déplacé dans le Drive. Signalez-le dans l’Aide." : "Le document n’a pas pu être ouvert. Vérifiez votre connexion, puis rechargez la page."));
  else if (rub && /^https:\/\/(docs\.google\.com\/(document|presentation)|drive\.google\.com)\//.test(src)) Hub.call("document", { rubrique: rub, adresse: url }).then(o => lire("/document/" + o.jeton)).catch(() => cadre());
  else cadre();
  addEventListener("keydown", e => { if (e.key === "Escape" && !e.target.closest("input,textarea,[contenteditable]")) history.back(); });
})();
