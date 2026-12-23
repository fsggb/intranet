// Rubriques de Documentation (Bibliographie, Administratif, Revues, Tutos, Agenda Fédé, Lieux de camp) : le serveur n'envoie
// QUE ce qui concerne la personne (rôle, groupe, unité). Ici, mise en forme seulement ; tout est écrit avec textContent ;
// seuls les liens https:// sont ouverts, dans un nouvel onglet, sans transmettre l'origine (noopener).
(async () => {
  "use strict";
  const { $ } = Hub, nom = new URLSearchParams(location.search).get("r") || "";
  const serveur = !!window.SCOUTHUB_INTRANET;   // miniatures et fichiers : servis par l'intranet, y compris à la version GitHub (Hub.poserImage)
  const reponse = nom ? Hub.call("rubrique", { rubrique: nom }).then(o => ({ o }), e => ({ e })) : null;   // part tout de suite, pendant la vérification de session
  $("rb-contenu").append(Hub.chargement("Chargement…"));
  { const c = Hub.cachedUser(); if (c) { Hub.renderBar(c, "Documentation"); Hub.renderTabs("documentation", c); Hub.montrerMain(); } }
  const user = await Hub.requireUser(); if (!user) return;
  Hub.renderBar(user, "Documentation"); Hub.renderTabs("documentation", user);
  Hub.renderFil([{ label: "Accueil", href: "index.html" }, { label: "Documentation", href: "documentation.html" }, { label: nom || "Rubrique" }]);
  $("rb-h1").textContent = nom || "Rubrique"; document.title = (nom || "Documentation") + " · Intranet";
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids); return e; };
  const norm = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const lien = (url, txt, cls) => /^https:\/\//.test(url || "") ? el("a", { className: "rb-btn " + (cls || ""), href: url, target: "_blank", rel: "noopener noreferrer", textContent: txt }) : el("span", { className: "rb-btn sec", textContent: txt, ariaDisabled: "true" });
  const encChemin = p => String(p).split("/").map(encodeURIComponent).join("/");
  const vignette = (r, cls) => {
    if (!serveur || !r.mini) return null;
    const im = el("img", { className: cls || "rb-vignette", alt: "", loading: "lazy", decoding: "async" }); im.onerror = () => im.remove(); Hub.poserImage(im, "/miniature/" + r.mini); return im;
  };
  let lignes = [], f1 = "", f2 = "", colonnesApi = [];
  // Contexte de l'explorateur (un seul objet : le dossier ouvert est conservé d'un affichage à l'autre)
  const ctxObj = { rubrique: nom, chemin: [], sections: nom === "Bibliographie" || nom === "Tutos", accordeon: nom === "Bibliographie", rafraichir: () => afficher(), recherche: () => $("rb-q").value.trim(), recharger: () => location.reload() };
  Object.defineProperty(ctxObj, "colonnes", { get: () => colonnesApi });
  const baseFil = () => [{ label: "Accueil", href: "index.html" }, { label: "Documentation", href: "documentation.html" }];
  const aller = n => { ctxObj.chemin = ctxObj.chemin.slice(0, n); afficher(); ctxObj.fil(); };
  ctxObj.fil = () => { const c = ctxObj.chemin, it = [...baseFil(), { label: nom || "Rubrique", ...(c.length ? { onClick: () => aller(0) } : {}) }]; c.forEach((x, i) => it.push({ label: x, ...(i < c.length - 1 ? { onClick: () => aller(i + 1) } : {}) })); Hub.renderFil(it); };
  ctxObj.filDoc = (titre, retour) => { const c = ctxObj.chemin, it = [...baseFil(), { label: nom || "Rubrique", onClick: () => { retour(); aller(0); } }]; c.forEach((x, i) => it.push({ label: x, onClick: () => { retour(); aller(i + 1); } })); it.push({ label: titre }); Hub.renderFil(it); };
  { const d0 = (new URLSearchParams(location.search).get("d") || "").split("|").filter(Boolean); if (d0.length) ctxObj.chemin = d0; }   // retour depuis un document : on rouvre le bon dossier
  const ctx = () => ctxObj;
  const MOIS = t => { const m = String(t).match(/^\s*(\d+)/); return m ? +m[1] : 99; };
  const ORDRE_MOIS = n => n;   // « 1 - Septembre » … « 10 - Juin » : le numéro donne déjà l'ordre de l'année scoute (tri numérique, pas alphabétique)
  const grouper = (rs, cle) => { const m = new Map(); rs.forEach(r => { const k = cle(r) || "Autres"; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }); return m; };
  const remarques = r => r.remarques ? el("details", { className: "rb-det" }, el("summary", { textContent: "Détails" }), el("p", { textContent: r.remarques })) : document.createTextNode("");

  // ---------- présentations ----------
  const RENDU = {
    "Bibliographie": { filtres: [["branches", "Toutes les branches"], ["categorie", "Toutes les catégories"]], dessiner: rs => Explorateur.rendre(rs.map(r => ({ brut: r, titre: r.titre, chemin: [r.categorie].filter(Boolean), sous: [r.auteur, r.branches && "Branches : " + r.branches].filter(Boolean).join(" · "), desc: r.remarques })), ctx()) },
    "Administratif": { filtres: [["menu", "Tous les thèmes"], ["categorie", "Toutes les catégories"]], dessiner: rs => Explorateur.rendre(rs.map(r => ({ brut: r, titre: r.titre, chemin: [r.menu, r.categorie].filter(Boolean), lien: r.lien, desc: r.remarques, mini: serveur && r.mini ? "/miniature/" + r.mini : "" })), ctx()) },
    "Revues": { filtres: [["nom", "Toutes les revues"]], dessiner: rs => Explorateur.rendre([...rs].sort((a, b) => (parseInt(b.numero, 10) || 0) - (parseInt(a.numero, 10) || 0)).map(r => ({ brut: r, titre: r.nom + (r.numero ? " n° " + r.numero : ""), chemin: [r.nom].filter(Boolean), fichier: r.fichier, mini: serveur && r.mini ? "/miniature/" + r.mini : "" })), ctx()) },
    "Tutos": { filtres: [["type", "Tous les types"]], dessiner: rs => Explorateur.rendre(rs.map(r => ({ brut: r, titre: r.nom, chemin: [r.type].filter(Boolean), video: r.video, lien: r.lien, desc: r.description, miniature: serveur && /^appsheet\//i.test(r.miniature || "") ? "/img/" + encChemin(r.miniature) : "" })), ctx()) },
    "Formulaires": { filtres: [], dessiner: rs => Explorateur.rendre(rs.map(r => ({ brut: r, titre: r.titre, chemin: [], lien: r.lien, desc: r.remarques, mini: r.mini })), ctxObj) },
    "Agenda Fédé": { filtres: [["type", "Tous les types"], ["personne", "Toutes les personnes"]], dessiner: rs => {
      const z = el("div"); const mois = [...grouper(rs, r => r.mois).entries()].sort((a, b) => ORDRE_MOIS(MOIS(a[0])) - ORDRE_MOIS(MOIS(b[0])));
      for (const [m, items] of mois) z.append(el("section", { className: "rb-groupe" }, el("h2", { textContent: m }), el("div", { className: "rb-liste" }, ...items.map(r => el("div", { className: "rb-ligne" }, el("div", { className: "rb-t" }, el("b", { textContent: r.tache }), el("small", { textContent: r.description })), el("span", {}, el("span", { className: "rb-puce", textContent: r.type || "" }), el("span", { className: "rb-puce", textContent: r.personne || "" }), el("span", { textContent: /^(true|vrai|oui|x|1)$/i.test(r.faite) ? "✓ faite" : "○ à faire" })))))));
      return z; } },
    "Lieux de camp": { filtres: [["groupe", "Tous les groupes"], ["annee", "Toutes les années"]], dessiner: rs => {
      if (!rs.length) return el("p", { className: "rb-refus", textContent: "Aucun lieu de camp enregistré pour le moment." });
      const cols = [["groupe", "Groupe"], ["unite", "Unité"], ["annee", "Année"], ["region", "Région"], ["departement", "Département"], ["superficie", "Superficie"], ["feu", "Feu"], ["bois", "Bois"], ["eau", "Eau"], ["frigos", "Frigos"], ["abris", "Abris"], ["commentaire", "Commentaire"]];
      const t = el("table", { className: "rb-table" }, el("thead", {}, el("tr", {}, ...cols.map(c => el("th", { textContent: c[1] })))), el("tbody", {}, ...rs.map(r => el("tr", {}, ...cols.map(c => el("td", { textContent: r[c[0]] || "—" }))))));
      return el("div", { className: "rb-table-wrap", tabIndex: 0, role: "region", ariaLabel: "Tableau des lieux de camp" }, t); } }
  };
  const def = RENDU[nom] || (nom && !/^(Bibliographie|Administratif|Revues|Tutos|Agenda Fédé|Lieux de camp)$/.test(nom) ? RENDU["Formulaires"] : null);
  if (!def) { $("rb-outils").hidden = true; $("rb-refus").hidden = false; $("rb-refus").textContent = "Rubrique inconnue."; return; }

  // ---------- filtres et recherche ----------
  function filtres() {
    def.filtres.forEach(([cle, libelle], i) => {
      const s = $("rb-f" + (i + 1)); s.hidden = false; s.textContent = ""; s.append(el("option", { value: "", textContent: libelle }));
      [...new Set(lignes.map(r => r[cle]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")).forEach(v => s.append(el("option", { value: v, textContent: v })));
      s.onchange = () => { (i ? (f2 = s.value) : (f1 = s.value)); afficher(); };
    });
  }
  function afficher() {
    const q = norm($("rb-q").value.trim());
    const rs = lignes.filter(r => (!f1 || r[def.filtres[0][0]] === f1 || (def.filtres[0][0] === "branches" && r.branches === "Toutes")) && (!f2 || r[def.filtres[1][0]] === f2) && (!q || norm(Object.values(r).join(" ")).includes(q)));
    $("rb-compte").textContent = rs.length.toLocaleString("fr-FR") + " résultat" + (rs.length > 1 ? "s" : "");
    const z = $("rb-contenu"); z.textContent = ""; z.append(rs.length || nom === "Lieux de camp" ? def.dessiner(rs) : el("p", { className: "rb-refus", textContent: "Aucun résultat." }));
  }
  $("rb-q").oninput = afficher;
  { const q0 = new URLSearchParams(location.search).get("q"); if (q0) $("rb-q").value = q0.slice(0, 80); }   // lien direct depuis ChatGDB : recherche pré-remplie
  try {
    const rep = await reponse; if (rep.e) throw rep.e; const o = rep.o;
    lignes = o.lignes; colonnesApi = o.colonnes || []; filtres(); afficher(); if (nom !== "Agenda Fédé" && nom !== "Lieux de camp") { Explorateur.barreMode(afficher, ctxObj); ctxObj.fil(); }
    if (o.portee === "groupe") $("rb-sous").textContent = "Les lieux de votre groupe."; else if (o.portee === "unite") $("rb-sous").textContent = "Les lieux de votre unité.";
  } catch (e) { $("rb-contenu").textContent = ""; $("rb-outils").hidden = true; $("rb-refus").hidden = false; $("rb-refus").textContent = /ne vous est pas destin/.test(e.message) ? "Cette rubrique ne vous est pas destinée." : "Impossible d’afficher cette rubrique : " + e.message; }
})();
