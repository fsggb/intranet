// Une application (Word, Photoshop…) avec les fichiers de la personne : application.html?app=Word[&f=<fichier>]
// L'application reste isolée dans son cadre (elle ne joint aucun serveur) ; c'est cette page qui lit et enregistre « Mes fichiers ».
(async () => {
  "use strict";
  const { $ } = Hub, p = new URLSearchParams(location.search), app = Fichiers.dossier(p.get("app")), A = Fichiers.APPS[app];
  if (!A) { location.replace("outils.html"); return; }
  const adresseApp = new URL(Hub.adresseOutil(app === "ScoutDraft" ? "https://fsggb.github.io/ScoutDraft/" : app + "/"), Noyau.RACINE); if (A.pont) adresseApp.searchParams.set("host", "parent");
  if (!Noyau.session.jeton()) { adresseApp.search = ""; location.replace(adresseApp.href); return; }   // visiteur : l'application seule, comme avant
  document.title = A.nom + " · Intranet"; $("ap-nom").textContent = A.nom;
  const cadre = $("ap-cadre"), etat = $("ap-etat"), volet = $("ap-volet"), attendre = ms => new Promise(r => setTimeout(r, ms));
  const ouverts = new Map();   // nom donné par l'application → fichier du serveur
  let pret = false, sale = false, enCours = Promise.resolve(), dernier = null, minuteur = 0;
  const dire = (t, alerte) => { etat.textContent = t; etat.classList.toggle("alerte", !!alerte); };
  const titre = f => { dernier = f || null; $("ap-fichier").textContent = f ? f.nom : ""; $("ap-telecharger").hidden = !f; document.title = (f ? f.nom + " · " : "") + A.nom; try { history.replaceState(null, "", "?app=" + app + (f ? "&f=" + f.id : "")); } catch { /* sans importance */ } };

  // ---------- enregistrer (l'un après l'autre, dans l'ordre) ----------
  const garder = (nom, octets) => enCours = enCours.then(async () => {
    dire("Enregistrement…");
    const f = ouverts.get(nom);
    try {
      const r = await Fichiers.ecrire({ octets, nom: f ? f.nom : nom, appli: app, id: f && f.id, base: f && f.maj });
      ouverts.set(nom, r.fichier); titre(r.fichier); sale = false;
      dire(r.copie ? "Ce fichier a changé ailleurs : votre version est gardée à part." : "Enregistré dans Mes fichiers", r.copie);
    } catch (e) { Fichiers.telecharger(nom, octets); dire(e.message + " Le fichier a été téléchargé sur cet appareil.", true); }
  });
  const copie = b => b instanceof ArrayBuffer ? b.slice(0) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  addEventListener("message", e => {
    if (e.source !== cadre.contentWindow || e.origin !== location.origin || !A.pont || !e.data || typeof e.data.type !== "string") return;
    const quoi = e.data.type.startsWith(A.pont + ":") && e.data.type.slice(A.pont.length + 1);
    if (quoi === "ready") pret = true;
    if (quoi === "save" && e.data.bytes) garder(String(e.data.name || "Document"), copie(e.data.bytes));
    if (quoi === "dirty") {
      sale = !!e.data.dirty; clearTimeout(minuteur);
      if (sale) { if (dernier) dire("Modifié"); minuteur = setTimeout(automatique, 10000); }
    }
  });
  // Un fichier déjà enregistré se remet à jour tout seul, 10 s après une modification.
  const api = () => { try { const x = cadre.contentWindow[A.pont]; return x && typeof x.execute === "function" ? x : null; } catch { return null; } };
  const automatique = () => { const x = api(); if (sale && dernier && x) Promise.resolve(x.execute("file.save", {})).catch(() => {}); };
  addEventListener("beforeunload", e => { if (sale && A.pont) e.preventDefault(); });

  // Dès que la page de l'application existe, avant son démarrage : ses fichiers de travail viennent ici au lieu de partir dans les téléchargements.
  function brancher() {
    const t = setInterval(() => {
      let w; try { w = cadre.contentWindow; if (!w || w.location.href === "about:blank" || w.__fichiers) return; } catch { clearInterval(t); return; }
      w.__fichiers = true; clearInterval(t);
      for (const f of ["showSaveFilePicker"]) { try { delete w[f]; delete w.Window.prototype[f]; if (w[f]) w[f] = undefined; } catch { /* absent */ } }
      const clic = w.HTMLAnchorElement.prototype.click;
      w.HTMLAnchorElement.prototype.click = function () {
        if (this.hasAttribute("download") && /^(blob|data):/.test(this.href) && Fichiers.deTravail(app, this.download)) { const nom = this.download; w.fetch(this.href).then(r => r.arrayBuffer()).then(o => garder(nom, o)).catch(() => clic.call(this)); return; }
        return clic.call(this);
      };
    }, 10);
  }
  // ---------- ouvrir ----------
  async function demarree() {   // application dessinée (WebAssembly) : prête quand son moteur et sa surface de dessin sont là
    for (let i = 0; i < 180; i++) { if (A.pont ? pret : (cadre.contentWindow.wasmBindings || Fichiers.commandes(cadre)) && cadre.contentDocument.querySelector("canvas")) { if (!A.pont) await attendre(2500); return true; } await attendre(250); }
    return false;
  }
  async function ouvrir(f) {
    volet.hidden = true; dire("Ouverture…");
    try {
      const [x, ok] = await Promise.all([Fichiers.lire(f.id), demarree()]); if (!ok) throw new Error("L’application n’a pas démarré : actualisez la page.");
      ouverts.set(x.nom, x); await Fichiers.remettre(cadre, app, x.nom, x.octets);
      await attendre(600); sale = false; titre(x); dire(""); cadre.focus();
    } catch (e) { dire(e.message, true); }
  }
  // ---------- barre ----------
  const lister = () => { const vus = Fichiers.afficher($("ap-liste"), { app, ouvrir, vide: "Aucun fichier " + A.nom + " pour l’instant. Enregistrez (Ctrl+S) : il arrivera ici.", change: f => { for (const [n, o] of ouverts) if (o.id === f.id) { if (f.supprime) ouverts.delete(n); else ouverts.set(n, f); } if (dernier && dernier.id === f.id) titre(f.supprime ? null : f); } }); return vus; };
  $("ap-mes").onclick = () => { volet.hidden = !volet.hidden; $("ap-mes").setAttribute("aria-expanded", String(!volet.hidden)); if (!volet.hidden) lister(); };
  $("ap-fermer").onclick = () => { volet.hidden = true; cadre.focus(); };
  addEventListener("keydown", e => { if (e.key === "Escape" && !volet.hidden) volet.hidden = true; });
  $("ap-telecharger").onclick = async () => { try { const x = await Fichiers.lire(dernier.id); Fichiers.telecharger(x.nom, x.octets); } catch (e) { dire(e.message, true); } };
  // After Effects : son Ctrl+S demande un emplacement sur le disque ; ce bouton enregistre directement ici.
  if (app === "AfterEffects") { $("ap-enregistrer").hidden = false; $("ap-enregistrer").onclick = async () => { try { const x = Fichiers.commandes(cadre); if (!x) throw new Error("L’application démarre encore."); await x.execute("file.saveAs", { path: "/" + (dernier ? dernier.nom : "Projet.ecproj") }); } catch (e) { dire(e.message || String(e), true); } }; }
  brancher(); cadre.src = adresseApp.href;
  if (p.get("f")) ouvrir({ id: p.get("f") });
  else Fichiers.liste().then(o => { if (o.fichiers.some(f => f.appli === app)) { volet.hidden = false; $("ap-mes").setAttribute("aria-expanded", "true"); lister(); } }).catch(() => {});
})();
