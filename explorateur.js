// Explorateur de documents (rubriques de Documentation) : affichage en icônes ou en liste, ouverture dans l'interface (visionneuse),
// vignettes, et — en mode édition — modification de toutes les colonnes de la feuille, avec mise en forme simple (gras, italique, souligné).
(() => {
  "use strict";
  const el = (t, p, ...k) => { const n = Object.assign(document.createElement(t), p || {}); n.append(...k); return n; };
  const intranet = () => !!window.SCOUTHUB_INTRANET;

  // ---------- mise en forme simple : **gras**  *italique*  __souligné__ ----------
  function riche(cible, texte) {
    cible.textContent = "";
    String(texte || "").split(/\n+/).forEach((ligne, i) => {
      const p = el("p", { className: "ex-p" }); let reste = ligne;
      const re = /\*\*(.+?)\*\*|__(.+?)__|\*(.+?)\*/;
      while (reste) { const m = re.exec(reste); if (!m) { p.append(reste); break; } if (m.index) p.append(reste.slice(0, m.index)); p.append(el(m[1] !== undefined ? "b" : m[2] !== undefined ? "u" : "i", { textContent: m[1] || m[2] || m[3] })); reste = reste.slice(m.index + m[0].length); }
      cible.append(p);
    });
    return cible;
  }
  const sansMarques = t => String(t || "").replace(/\*\*|__|\*/g, "");

  // ---------- adresses affichables dans l'interface ----------
  function idYoutube(u) { const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/))([\w-]{11})/.exec(String(u || "")); return m ? m[1] : ""; }
  function urlIntegree(u) {
    u = String(u || ""); const y = idYoutube(u); if (y) return "https://www.youtube-nocookie.com/embed/" + y + "?rel=0";
    let m = /drive\.google\.com\/file\/d\/([\w-]{20,})/.exec(u) || /drive\.google\.com\/open\?id=([\w-]{20,})/.exec(u); if (m) return "https://drive.google.com/file/d/" + m[1] + "/preview";
    m = /docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([\w-]{20,})/.exec(u); if (m) return "https://docs.google.com/" + m[1] + "/d/" + m[2] + "/preview";
    m = /^https:\/\/(?:www\.)?canva\.com\/design\/([\w-]+)\/([\w-]+)\//.exec(u); if (m) return "https://www.canva.com/design/" + m[1] + "/" + m[2] + "/view?embed";
    if (/^\/fichier\//.test(u)) return u;
    return "";
  }
  const vignetteYoutube = u => { const y = idYoutube(u); return y ? "https://img.youtube.com/vi/" + y + "/hqdefault.jpg" : ""; };

  // ---------- visionneuse : le document s'ouvre dans l'interface, en conservant l'en-tête, le fil d'Ariane et les panneaux ----------
  function ouvrir(url, titre, ctx) {
    // Le document s'ouvre dans une vraie page du portail (adresse propre, fil d'Ariane, partageable) : document.html
    if (ctx && ctx.rubrique && urlIntegree(url)) { location.assign("document.html?r=" + encodeURIComponent(ctx.rubrique) + ((ctx.chemin || []).length ? "&d=" + encodeURIComponent(ctx.chemin.join("|")) : "") + "&t=" + encodeURIComponent(titre || "Document") + "&u=" + encodeURIComponent(url)); return; }
    const src = urlIntegree(url);
    if (!src) { window.open(url, "_blank", "noopener"); return; }
    const main = document.getElementById("main"); if (!main) { window.open(url, "_blank", "noopener"); return; }
    document.getElementById("ex-page")?.remove();
    [...main.children].filter(n => !n.hidden).forEach(n => { n.dataset.exCache = "1"; n.hidden = true; });
    // Plein cadre : ni titre ni boutons (le fil d'Ariane et les flèches de retour suffisent) ; une animation tourne pendant le chargement.
    const page = el("section", { id: "ex-page", className: "ex-page" }), charge = el("div", { className: "ex-chargement", role: "status", ariaLabel: "Chargement du document" }, el("div", { className: "ex-spin" }));
    const cadre = el("iframe", { src, title: titre || "Document", allow: "autoplay; fullscreen; encrypted-media", allowFullscreen: true });
    cadre.addEventListener("load", () => { charge.remove(); try { const t = (cadre.contentDocument && cadre.contentDocument.body && cadre.contentDocument.body.innerText) || ""; if (/^\s*\{"type":"error"/.test(t)) page.append(el("div", { className: "ex-erreur" }, el("div", {}, el("h2", { textContent: "Ce document n’est pas disponible" }), el("p", { textContent: "Le fichier n’a pas été trouvé (il a peut-être été déplacé dans le Drive). Signalez-le à l’administrateur." })))); } catch { /* document d'un autre site : rien à vérifier */ } });
    page.append(charge, cadre); main.append(page);
    let ferme = false;
    const retour = () => { if (ferme) return; ferme = true; removeEventListener("popstate", surRetour); removeEventListener("keydown", cle); page.remove(); main.querySelectorAll("[data-ex-cache]").forEach(n => { n.hidden = false; delete n.dataset.exCache; }); if (ctx && ctx.fil) ctx.fil(); };
    const surRetour = () => retour();
    const cle = e => { if (e.key === "Escape" && !e.target.closest("input,textarea,[contenteditable]")) { try { history.back(); } catch { retour(); } } };
    try { history.pushState({ ex: 1 }, ""); } catch {}
    addEventListener("popstate", surRetour); addEventListener("keydown", cle);
    if (ctx && ctx.filDoc) ctx.filDoc(titre || "Document", () => { retour(); });
  }

  // ---------- fiche d'un élément sans document (livre…) ----------
  function fiche(it) {
    const d = el("dialog", { className: "entree-dlg ex-fiche" });
    d.append(el("h2", { textContent: it.titre }), ...(it.sous ? [el("p", { className: "muted", textContent: it.sous })] : []), riche(el("div", { className: "ex-desc" }), it.desc || "Pas de description."), el("div", { className: "dlg-actions" }, el("button", { type: "button", className: "ghost", textContent: "Fermer", onclick: () => { d.close(); d.remove(); } })));
    document.body.append(d); d.showModal(); d.addEventListener("close", () => d.remove());
  }

  // ---------- modification (administrateur, mode édition) ----------
  function dialogueEdition(it, ctx, apres) {
    const d = el("dialog", { className: "entree-dlg ex-edition" }), f = el("form", { method: "dialog" });
    const LIB = { branches: "Branches", categorie: "Catégorie", titre: "Titre", auteur: "Auteur / éditeur", remarques: "Description", menu: "Thème", lien: "Lien", nom: "Nom", numero: "Numéro", fichier: "Fichier", type: "Type", video: "Vidéo (lien)", miniature: "Miniature", description: "Description", tache: "Tâche", mois: "Mois", personne: "Personne en charge", faite: "Faite" };
    const champs = {}; f.append(el("h2", { textContent: "Modifier « " + sansMarques(it.titre) + " »" }));
    ctx.colonnes.forEach(c => {
      const long = /^(remarques|description)$/.test(c), saisie = long ? el("textarea", { rows: 6, value: it.brut[c] || "" }) : el("input", { type: "text", value: it.brut[c] || "", maxLength: 2000 });
      champs[c] = saisie; f.append(el("label", { textContent: LIB[c] || c }));
      if (long) { const b = el("div", { className: "ex-barre" }); [["B", "**", "Gras"], ["I", "*", "Italique"], ["U", "__", "Souligné"]].forEach(([t, m, ti]) => b.append(el("button", { type: "button", textContent: t, title: ti, className: "ghost small", onclick: () => { const a = saisie.selectionStart, z = saisie.selectionEnd; saisie.setRangeText(m + saisie.value.slice(a, z) + m, a, z, "end"); saisie.focus(); } }))); f.append(b); }
      f.append(saisie);
    });
    const statut = el("p", { className: "status", role: "status" }), ok = el("button", { type: "submit", className: "primary", textContent: "Enregistrer" }), non = el("button", { type: "button", className: "ghost", textContent: "Annuler" });
    f.append(statut, el("div", { className: "dlg-actions" }, non, ok)); d.append(f); document.body.append(d); d.showModal();
    non.onclick = () => { d.close(); d.remove(); }; d.addEventListener("close", () => d.remove());
    f.onsubmit = async ev => {
      ev.preventDefault(); ok.disabled = true; statut.textContent = "Enregistrement…";
      const changes = ctx.colonnes.filter(c => champs[c].value.trim() !== String(it.brut[c] || "").trim()).map(c => ({ c, avant: it.brut[c] || "", apres: champs[c].value.trim() }));
      const ecrire = async (liste, sens) => { for (const x of liste) { const cible = sens > 0 ? x.apres : x.avant, ancien = sens > 0 ? x.avant : x.apres; await Hub.call("cellule", { rubrique: ctx.rubrique, n: it.brut._n, colonne: x.c, valeur: cible, ancien }); it.brut[x.c] = cible; } };
      try { await ecrire(changes, 1); if (changes.length) Hub.enregistrerAction({ libelle: "modification de « " + sansMarques(it.titre) + " »", annuler: async () => { await ecrire(changes, -1); ctx.rafraichir(); }, refaire: async () => { await ecrire(changes, 1); ctx.rafraichir(); } }); d.close(); d.remove(); ctx.rafraichir(); }
      catch (e) { statut.textContent = e.message; ok.disabled = false; }
    };
  }

  // ---------- affichage : dossiers, puis icônes ou liste ----------
  function icone(it) { return /youtu/i.test(it.lien || it.video || "") ? "▶" : /\.pdf|fichier|Revues_Files/i.test(it.fichier || it.lien || "") ? "PDF" : it.lien ? "↗" : "📖"; }
  const tailleLisible = o => o < 1024 ? o + " o" : o < 1048576 ? Math.round(o / 1024) + " Ko" : (o / 1048576).toFixed(o < 10485760 ? 1 : 0).replace(".", ",") + " Mo";
  function rendre(items, ctx) {
    const mode = (() => { try { return localStorage.getItem("scouthub.docs.mode2") || "icones"; } catch { return "icones"; } })();
    const recherche = !!(ctx.recherche && ctx.recherche()), edition = Hub.edition();
    // Une carte (document, vidéo, fiche) : ouvre le lecteur, ou la fenêtre de modification en mode édition.
    const carteDe = (it, plat) => {
      const ouvrable = !!(it.lien || it.fichier || it.video);
      const src = it.mini || vignetteYoutube(it.video || it.lien) || it.miniature || "";
      const cadre = el("div", { className: "ex-mini" }); if (src) { const im = el("img", { alt: "", loading: "lazy", decoding: "async" }); im.onerror = () => { im.remove(); cadre.textContent = icone(it); }; Hub.poserImage(im, src); cadre.append(im); } else cadre.textContent = icone(it);
      const sous = (recherche || plat) && it.chemin && it.chemin.length && recherche ? it.chemin.join(" › ") : it.sous;
      const taille = el("span", { className: "ex-taille" });
      if (mode === "liste" && it.mini && /\/miniature\//.test(it.mini)) Hub.fichierIntranet(it.mini.replace("/miniature/", "/taille/")).then(r => r.ok ? r.json() : null).then(o => { if (o && o.size) taille.textContent = tailleLisible(o.size); }).catch(() => {});
      const carte = el("div", { className: "ex-item" + (ouvrable ? " ouvrable" : ""), tabIndex: 0, role: "button" }, cadre,
        el("div", { className: "ex-texte" }, el("strong", { textContent: sansMarques(it.titre) }), ...(sous ? [el("small", { className: "muted", textContent: sous })] : []), ));
      if (mode === "liste") carte.append(taille);
      { const brut = String(it.desc || "").replace(/<[^>]*>|\*\*|__|`/g, "").replace(/\s+/g, " ").trim(); const infobulle = [sansMarques(it.titre), it.sous, brut].filter(Boolean).join("\n").slice(0, 500); if (infobulle) carte.title = infobulle; }
      const agir = () => { if (ctx.verrou && Date.now() < ctx.verrou) return; if (edition) dialogueEdition(it, ctx, ctx.rafraichir); else if (it.fichier && intranet()) ouvrir("/fichier/" + it.fichier.split("/").map(encodeURIComponent).join("/"), it.titre, ctx); else if (it.video || it.lien) ouvrir(it.video || it.lien, it.titre, ctx); else fiche(it); };
      carte.onclick = agir; carte.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); agir(); } };
      if (edition) carte.title = "Cliquer pour modifier"; return carte;
    };
    // Rubriques sur une même page (bibliographie, tutos) : pas de dossiers ; les textes s'affichent quand on ouvre la rubrique.
    if (ctx.sections) {
      const zone = el("div", { className: "ex ex-sections" }), groupes = new Map();
      items.forEach(it => { const k = (it.chemin || []).join(" › ") || "Autres"; if (!groupes.has(k)) groupes.set(k, []); groupes.get(k).push(it); });
      for (const [g, its] of groupes) {
        zone.append(el("h2", { textContent: g }));
        if (ctx.accordeon) its.forEach(it => {
          const d = el("details", { className: "ex-biblio" }), s = el("summary", {}, el("strong", { textContent: sansMarques(it.titre) }), ...(it.sous ? [el("small", { textContent: it.sous })] : []));
          if (edition) s.append(el("button", { type: "button", className: "ghost small", textContent: "✎ Modifier", onclick: ev => { ev.preventDefault(); ev.stopPropagation(); dialogueEdition(it, ctx, ctx.rafraichir); } }));
          d.append(s, riche(el("div", { className: "ex-corps" }), it.desc || "Pas de description.")); zone.append(d);
        }); else zone.append(el("div", { className: mode === "liste" ? "ex-liste" : "ex-grille" }, ...its.map(it => carteDe(it, true))));
      }
      if (!items.length) zone.append(el("p", { className: "rb-refus", textContent: "Aucun élément." })); return zone;
    }
    const chemin = recherche ? [] : (ctx.chemin || []), d = chemin.length;
    const dansLeDossier = recherche ? items : items.filter(it => chemin.every((c, i) => (it.chemin || [])[i] === c));
    const dossiers = new Map(), fichiers = [], contenu = new Map();
    dansLeDossier.forEach(it => { const ch = it.chemin || []; if (!recherche && ch.length > d) { const k = ch[d]; dossiers.set(k, (dossiers.get(k) || 0) + 1); if (!contenu.has(k)) contenu.set(k, []); contenu.get(k).push(it); } else fichiers.push(it); });
    // Comme sur GitHub : un dossier qui ne contient qu'un seul sous-dossier est présenté sous le nom combiné ; un dossier d'un seul élément montre directement l'élément.
    const aplatir = k => { let nom = k, liste = contenu.get(k), prof = d + 1; while (liste.every(it => (it.chemin || []).length > prof) && new Set(liste.map(it => it.chemin[prof])).size === 1) { nom += " › " + liste[0].chemin[prof]; prof++; } return { nom, prof, liste }; };
    for (const [k, liste] of [...contenu]) { if (liste.length === 1) { fichiers.push(liste[0]); dossiers.delete(k); contenu.delete(k); } }
    const zone = el("div", { className: "ex ex-" + mode });
    if (dossiers.size) {
      const g = el("div", { className: mode === "liste" ? "ex-liste ex-dossiers-l" : "ex-grille ex-dossiers" });
      [...dossiers].sort((a, b) => a[0].localeCompare(b[0], "fr")).forEach(([cle0, n]) => {
        const { nom, prof } = aplatir(cle0);
        const c = el("div", { className: "ex-item ex-dossier ouvrable", tabIndex: 0, role: "button" }, el("div", { className: "ex-mini ex-dos" }, "📁"), el("div", { className: "ex-texte" }, el("strong", { textContent: nom }), el("small", { className: "muted", textContent: n + " élément" + (n > 1 ? "s" : "") })));
        const aller = () => { ctx.chemin = [...chemin, ...(contenu.get(cle0)[0].chemin.slice(d, prof))]; ctx.verrou = Date.now() + 450; ctx.rafraichir(); if (ctx.fil) ctx.fil(); };   // verrou : le 2e clic d'un double-clic n'ouvre pas le document placé dessous
        c.onclick = aller; c.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); aller(); } }; g.append(c);
      });
      zone.append(g);
    }
    if (fichiers.length) zone.append(el("div", { className: mode === "liste" ? "ex-liste" : "ex-grille" }, ...fichiers.map(it => carteDe(it))));
    if (!dossiers.size && !fichiers.length) zone.append(el("p", { className: "rb-refus", textContent: "Ce dossier est vide." }));
    return zone;
  }
  // ---------- ajout d'un élément (administrateur, mode édition) ----------
  function dialogueAjout(ctx, valeursInitiales) {
    const d = el("dialog", { className: "entree-dlg ex-edition" }), f = el("form", { method: "dialog" });
    const LIB = { branches: "Branches", categorie: "Catégorie (dossier)", titre: "Titre", auteur: "Auteur / éditeur", remarques: "Description", menu: "Thème (dossier)", lien: "Lien", nom: "Nom", numero: "Numéro", fichier: "Fichier", type: "Type (dossier)", video: "Vidéo (lien)", miniature: "Miniature", description: "Description", etat: "État", camp: "Camp", acces: "Accès" };
    const champs = {}; f.append(el("h2", { textContent: "Ajouter un élément" }));
    ctx.colonnes.forEach(c => { champs[c] = /^(remarques|description)$/.test(c) ? el("textarea", { rows: 4 }) : el("input", { type: "text", maxLength: 2000 }); champs[c].value = (valeursInitiales && valeursInitiales[c]) || ""; f.append(el("label", { textContent: LIB[c] || c }), champs[c]); });
    const statut = el("p", { className: "status", role: "status" }), ok = el("button", { type: "submit", className: "primary", textContent: "Ajouter" }), non = el("button", { type: "button", className: "ghost", textContent: "Annuler" });
    f.append(statut, el("div", { className: "dlg-actions" }, non, ok)); d.append(f); document.body.append(d); d.showModal(); non.onclick = () => { d.close(); d.remove(); }; d.addEventListener("close", () => d.remove());
    f.onsubmit = async ev => { ev.preventDefault(); ok.disabled = true; statut.textContent = "Ajout…";
      try { const v = {}; ctx.colonnes.forEach(c => { v[c] = champs[c].value.trim(); }); await Hub.call("ligneAjouter", { rubrique: ctx.rubrique, valeurs: v }); d.close(); d.remove(); if (ctx.recharger) ctx.recharger(); } catch (e) { statut.textContent = e.message; ok.disabled = false; } };
  }
  function barreMode(rafraichir, ctx) {
    if (document.getElementById("ex-mode")) return;
    const b = el("div", { id: "ex-mode", className: "ex-mode", role: "group", ariaLabel: "Affichage" }), mode = () => { try { return localStorage.getItem("scouthub.docs.mode2") || "icones"; } catch { return "icones"; } };
    [["icones", "▦", "Icônes"], ["liste", "☰", "Liste"]].forEach(([m, sym, lib]) => { const x = el("button", { type: "button", className: "ghost small", textContent: sym + " " + lib, ariaPressed: String(mode() === m) }); x.onclick = () => { try { localStorage.setItem("scouthub.docs.mode2", m); } catch {} b.querySelectorAll("button[aria-pressed]").forEach(y => y.setAttribute("aria-pressed", String(y === x))); rafraichir(); }; b.append(x); });
    if (Hub.edition() && ctx) {   // mode édition : ajouter un élément dans le dossier ouvert
      const INIT = { Administratif: ["menu", "categorie"], Bibliographie: ["categorie"], Revues: ["nom"], Tutos: ["type"] };
      b.append(el("button", { type: "button", className: "barre-btn", textContent: "+ Élément", onclick: () => { const v = {}; (INIT[ctx.rubrique] || []).forEach((c, i) => { if (ctx.chemin[i]) v[c] = ctx.chemin[i]; }); dialogueAjout(ctx, v); } }));
    }
    const o = document.getElementById("rb-outils"); if (o) o.append(b);
  }
  window.Explorateur = { rendre, ouvrir, riche, sansMarques, barreMode, urlIntegree, dialogueAjout };
})();
