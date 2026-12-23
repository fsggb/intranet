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
  const cadre = el("iframe", { title: titre, allow: "autoplay; fullscreen; encrypted-media", allowFullscreen: true });
  cadre.addEventListener("load", () => {
    charge.remove();
    try { const t = (cadre.contentDocument && cadre.contentDocument.body && cadre.contentDocument.body.innerText) || ""; if (/^\s*\{"type":"error"/.test(t)) page.append(el("div", { className: "ex-erreur" }, el("div", {}, el("h2", { textContent: "Ce document n’est pas disponible" }), el("p", { textContent: "Le fichier n’a pas été trouvé (il a peut-être été déplacé dans le Drive). Signalez-le à l’administrateur." })))); } catch { /* document d'un autre site : rien à vérifier */ }
  });
  const absent = () => { charge.remove(); page.append(el("div", { className: "ex-erreur" }, el("div", {}, el("h2", { textContent: "Ce document n’est pas disponible" }), el("p", { textContent: "Le fichier n’a pas été trouvé, ou le réseau est coupé. Réessayez ; si cela continue, signalez-le dans l’Aide." })))); };
  // Fichier du Drive depuis la version GitHub : lu avec la session, puis affiché.
  if (/^\/fichier\//.test(src) && !Hub.surIntranet()) { page.append(charge); main.append(page); try { const r = await Hub.fichierIntranet(src); if (!r.ok) throw 0; cadre.src = URL.createObjectURL(await r.blob()); page.append(cadre); } catch { absent(); } }
  else { cadre.src = src; page.append(charge, cadre); main.append(page); }
  addEventListener("keydown", e => { if (e.key === "Escape" && !e.target.closest("input,textarea,[contenteditable]")) history.back(); });
})();
