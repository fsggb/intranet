// « Mes fichiers » côté navigateur : les documents de la personne connectée, créés par elle ou, en son nom, par ChatGDB.
// Un seul endroit pour parler au serveur (cloudflare/src/fichiers.js) ; utilisé par mes-fichiers.html, application.html et ChatGDB. Mode d'emploi : docs/mes-fichiers.md.
(() => {
  "use strict";
  if (window.Fichiers) return;
  // pont : l'application reçoit et remet ses fichiers par messages (« wordcraft:open », « wordcraft:save »). Les autres : son propre enregistrement est intercepté.
  // ext : formats de travail, gardés dans « Mes fichiers » ; un export (image, vidéo, son…) reste un téléchargement ordinaire.
  const APPS = {
    Word: { nom: "Word", pont: "wordcraft", ext: "docx docm dotx doc odt rtf wordcraft" }, Excel: { nom: "Excel", pont: "gridcraft", ext: "xlsx xlsm xltx xls ods csv gridcraft" },
    PowerPoint: { nom: "PowerPoint", pont: "deckcraft", ext: "deckcraft pptx potx ppsx odp" }, PDF: { nom: "Acrobat", pont: "pdfcraft", ext: "pdf" }, ScoutDraft: { nom: "AutoCAD", pont: "cadcraft", ext: "dwg dxf cadcraft" },
    Photoshop: { nom: "Photoshop", ext: "psd psb photocraft" }, Illustrator: { nom: "Illustrator", ext: "vectorcraft ai svg eps" }, InDesign: { nom: "InDesign", ext: "designcraft idml indd" }, Figma: { nom: "Figma", ext: "figcraft fig" },
    Premiere: { nom: "Premiere", ext: "fcproj filmcraft" }, Lightroom: { nom: "Lightroom", pont: "lightcraft", photos: true, ext: "jpg jpeg png webp tif tiff avif jxl dng" }, AfterEffects: { nom: "After Effects", ext: "effectcraft ecproj aep" }, ProTools: { nom: "Pro Tools", ext: "soundcraft scproj" }, SubstancePainter: { nom: "Substance", ext: "tcraft texturecraft tcproj spp" }
  };
  // Dossier d'une application d'après n'importe lequel de ses noms (« wordcraft », « photoshop », « Word »)
  const plat = t => String(t || "").toLowerCase().replace(/[^a-z]/g, "");
  const dossier = n => Object.keys(APPS).find(k => plat(k) === plat(n) || APPS[k].pont === n || plat(APPS[k].nom) === plat(n)) || "";
  const extension = nom => (/\.([a-z0-9]{1,14})$/i.exec(nom || "") || ["", ""])[1].toLowerCase();
  const deTravail = (app, nom) => !!APPS[app] && (APPS[app].ext.split(" ").includes(extension(nom)) || /craftz?$/.test(extension(nom)));
  // Application qui ouvre un fichier : la sienne si c'est un format de travail, sinon celle du format (un PDF exporté de Word s'ouvre dans Acrobat)
  const pour = (app, nom) => { const a = dossier(app), e = extension(nom); return deTravail(a, nom) ? a : e === "pdf" ? "PDF" : e === "svg" ? "Illustrator" : /^(png|jpe?g|webp)$/.test(e) ? "Photoshop" : a; };
  const adresse = (app, id) => Noyau.RACINE + "application.html?app=" + encodeURIComponent(app) + (id ? "&f=" + encodeURIComponent(id) : "");
  const demander = (quoi, corps) => Noyau.appeler("chat", "/fichiers/" + quoi, corps);
  async function lire(id) {
    const r = await Noyau.envoyer("chat", "/fichiers/lire", { id });
    if (!r.ok) { const o = await r.json().catch(() => null); throw Noyau.erreur(o && o.error && o.error.message || "Fichier illisible.", { statut: r.status }); }
    return { ...JSON.parse(decodeURIComponent(r.headers.get("x-fiche"))), octets: await r.arrayBuffer() };
  }
  // f = { octets, nom, appli, id?, base?, cle?, ia? } → { fichier, copie }
  async function ecrire(f) {
    const d = new FormData(); d.set("token", Noyau.session.jeton() || ""); for (const k of ["nom", "appli", "id", "base", "cle"]) if (f[k]) d.set(k, String(f[k])); if (f.ia) d.set("ia", "1");
    d.set("fichier", new Blob([f.octets]), "fichier");
    let r; try { r = await fetch(window.SCOUTHUB_CHAT_API + "/fichiers/ecrire", { method: "POST", body: d }); } catch { throw Noyau.panne(); }
    const o = await r.json().catch(() => null); if (o && o.ok) return o;
    throw Noyau.erreur(o && o.error && o.error.message || "Le serveur ne répond pas correctement : réessayez dans un instant.", { statut: r.status, reseau: !o || r.status >= 500 });
  }
  function telecharger(nom, octets) { const u = URL.createObjectURL(new Blob([octets])), a = document.createElement("a"); a.href = u; a.download = nom; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); }
  const poids = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace(".", ",") + " Mo" : Math.max(1, Math.round(n / 1000)) + " Ko";
  const quand = t => { const d = new Date(t), j = d.toDateString() === new Date().toDateString(); return (j ? "aujourd’hui à " : "le " + d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" }) + " à ") + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); };

  // Liste affichée (page « Mes fichiers » et volet d'une application). opts : { app, ouvrir(f), vide }
  const el = (t, p, ...k) => { const n = Object.assign(document.createElement(t), p || {}); n.append(...k.filter(Boolean)); return n; };
  async function afficher(boite, opts = {}) {
    if (!boite.childElementCount) boite.append(el("p", { className: "mf-info", textContent: "Chargement…" }));
    let o; try { o = await demander("liste"); } catch (e) {
      boite.textContent = ""; boite.append(el("p", { className: "mf-info", textContent: e.message }), el("button", { type: "button", className: "ghost", textContent: "Réessayer", onclick: () => afficher(boite, opts) })); return null;
    }
    const q = plat(opts.cherche && opts.cherche()), l = o.fichiers.filter(f => (!opts.app || f.appli === opts.app) && (!q || plat(f.nom).includes(q)));
    boite.textContent = "";
    if (!l.length) boite.append(el("p", { className: "mf-info", textContent: q ? "Aucun fichier à ce nom." : opts.vide || "Aucun fichier pour l’instant. Ce que vous enregistrez dans une application, et ce que ChatGDB crée pour vous, arrive ici." }));
    const refaire = () => afficher(boite, opts), ul = el("ul", { className: "mf-liste" });
    for (const f of l) {
      const app = APPS[f.appli] || { nom: f.appli }, li = el("li", {}), note = el("small", { textContent: (opts.app ? "" : app.nom + " · ") + quand(f.maj) + " · " + poids(f.taille) + (f.ia ? " · créé avec ChatGDB" : "") });
      const titre = el("a", { className: "mf-nom", href: adresse(f.appli, f.id) }, el("strong", { textContent: f.nom }), note), actions = el("span", { className: "mf-actions" });
      if (opts.ouvrir) titre.addEventListener("click", e => { if (e.ctrlKey || e.metaKey || e.button) return; e.preventDefault(); opts.ouvrir(f); });
      const dire = e => { note.textContent = e.message; note.className = "mf-erreur"; }, bouton = (texte, fn) => el("button", { type: "button", className: "ghost small", textContent: texte, onclick: async e => { const b = e.currentTarget; b.disabled = true; try { await fn(); } catch (x) { dire(x); } b.disabled = false; } });
      const normal = () => { actions.textContent = ""; actions.append(
        bouton("Télécharger", async () => { const x = await lire(f.id); telecharger(x.nom, x.octets); }),
        bouton("Renommer", () => {
          const ext = extension(f.nom), champ = el("input", { type: "text", value: ext ? f.nom.slice(0, -ext.length - 1) : f.nom, maxLength: 100, ariaLabel: "Nouveau nom" }), form = el("form", { className: "mf-renommer" }, champ, el("button", { className: "ghost small", textContent: "Valider" }), el("button", { type: "button", className: "ghost small", textContent: "Annuler", onclick: refaire }));
          form.onsubmit = async e => { e.preventDefault(); if (!champ.value.trim()) return; try { const r = await demander("renommer", { id: f.id, nom: champ.value.trim() }); if (opts.change) opts.change(r.fichier); refaire(); } catch (x) { dire(x); form.replaceWith(titre); } };
          titre.replaceWith(form); actions.textContent = ""; champ.focus(); champ.select();
        }),
        bouton("Supprimer", () => { actions.textContent = ""; actions.append(el("span", { className: "mf-sur", textContent: "Supprimer définitivement ?" }), bouton("Oui, supprimer", async () => { await demander("supprimer", { id: f.id }); if (opts.change) opts.change({ id: f.id, supprime: true }); refaire(); }), bouton("Annuler", normal)); })); };
      normal(); li.append(titre, actions); ul.append(li);
    }
    if (l.length) boite.append(ul);
    if (o.total.n && !opts.app) boite.append(el("p", { className: "mf-info", textContent: poids(o.total.octets) + " utilisés sur " + poids(o.total.max).replace(",0", "") + "." }));
    return o;
  }
  // Moteur de commandes d'une application ouverte dans un cadre du même site, s'il existe
  const commandes = cadre => { const w = cadre.contentWindow, k = Object.keys(w).find(n => /craft$/.test(n) && w[n] && typeof w[n].request === "function"); return k ? w[k] : null; };
  // Remet un fichier à une application déjà démarrée (cadre du même site)
  async function remettre(cadre, app, nom, contenu) {
    const w = cadre.contentWindow, octets = new w.Uint8Array(contenu.byteLength), c = commandes(cadre); octets.set(new Uint8Array(contenu));
    if (APPS[app].pont) { w.postMessage({ type: APPS[app].pont + ":open", name: nom, bytes: octets }, location.origin); return; }
    if (c && typeof c.addFile === "function") {   // After Effects : remis à l'application, puis ouvert comme projet
      const chemin = await c.addFile(new w.File([octets], nom)); await c.execute("file.open", { path: typeof chemin === "string" ? chemin : chemin && chemin.path || nom }); return;
    }
    const d = new w.DataTransfer(), t = cadre.contentDocument.querySelector("canvas"), b = t.getBoundingClientRect(); d.items.add(new w.File([octets], nom));   // comme un fichier déposé avec la souris
    for (const e of ["dragenter", "dragover", "drop"]) { t.dispatchEvent(new w.DragEvent(e, { dataTransfer: d, bubbles: true, cancelable: true, clientX: b.width / 2, clientY: b.height / 2 })); await new Promise(ok => setTimeout(ok, 60)); }
  }
  // Lien d'un outil de la feuille (« Word/ ») → l'application avec « Mes fichiers ». Sans compte, ou pour un autre outil : le lien ne change pas.
  function lien(url) {
    if (!Noyau.session.jeton()) return url;
    let u; try { u = new URL(url, Noyau.RACINE); } catch { return url; }
    const m = u.origin === location.origin && !u.search && !u.hash && /^\/(?:(?:ScoutHub|intranet)\/)?([A-Za-z]+)\/(?:index\.html)?$/.exec(u.pathname);
    return m && APPS[m[1]] ? adresse(m[1]) : url;
  }
  window.Fichiers = Object.freeze({ APPS, dossier, extension, deTravail, pour, adresse, lien, commandes, remettre, liste: () => demander("liste"), lire, ecrire, telecharger, poids, quand, afficher });
})();
