// Onglet « Données » de l'administration : état de la synchronisation du miroir (aucune donnée de personne ici).
// La consultation des inscriptions se fait dans l'onglet Inscriptions (registre.html), avec les droits de chacun.
(() => {
  "use strict";
  if (!window.Hub || !document.getElementById("tab-donnees")) return;
  const { $, say } = Hub, API = window.SCOUTHUB_DONNEES_API;
  if (!API) { for (const id of ["tb-donnees", "tb-simulation"]) { const b = document.getElementById(id); if (b) b.remove(); } return; }   // version GitHub : pas de données sensibles ni de simulation
  const date = t => t ? new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "jamais";
  async function api(chemin, corps) {
    let r; try { r = await Hub.demanderDonnees(chemin, corps); } catch { throw new Error("Serveur injoignable."); }
    const o = await r.json().catch(() => ({})); if (!o.ok) throw new Error(o.error && o.error.message || "Erreur."); return o;
  }
  function onglet(actif) {
    for (const n of ["comptes", "acces", "droits", "donnees", "simulation", "textes"]) { const sel = n === actif; $("tb-" + n).setAttribute("aria-selected", String(sel)); $("tab-" + n).hidden = !sel; }
    if (actif === "donnees") { etat(); chargerGsi(); consultations(); }
    if (actif === "simulation") adressesSimulables();
    if (actif === "textes") textes();
    if (actif === "acces") acces();
    if (actif === "droits") droits();
  }
  async function consultations() {
    const z = $("dj-corps"), LIB = { lire: "Lecture", simule: "Lecture en simulation", document: "Document ouvert", export: "Copie complète", sync: "Synchronisation", refus: "Refusé", alerte: "Alerte envoyée" };
    try {
      const { journal } = await api("/donnees/journal"); z.textContent = "";
      if (!journal.length) z.append(el("tr", {}, el("td", { colSpan: 5, className: "muted", textContent: "Aucune consultation." })));
      journal.forEach(x => z.append(el("tr", {}, el("td", { textContent: date(x.ts) }), el("td", { textContent: x.email + (x.comme ? " (comme " + x.comme + ")" : "") }), el("td", { textContent: (LIB[x.action] || x.action) + (x.fois > 1 ? " × " + x.fois : "") }), el("td", { textContent: x.feuille }), el("td", { className: "right", textContent: x.n || "" }))));
    } catch (e) { z.textContent = ""; z.append(el("tr", {}, el("td", { colSpan: 5, className: "muted", textContent: e.message }))); }
  }
  $("tb-donnees").onclick = () => onglet("donnees");
  $("tb-simulation").onclick = () => onglet("simulation");
  $("tb-textes").onclick = () => onglet("textes");
  $("tb-acces").onclick = () => onglet("acces");
  $("tb-droits").onclick = () => onglet("droits");
  // Accès de la fédération : même présentation que les inscriptions (filtres repliables à gauche, liste, fiche qui remplace la liste).
  let arbre = null, personnesFede = [], filtres = { role: "", groupe: "" }, repliees = new Set();
  const el = (t, p, ...k) => { const n = Object.assign(document.createElement(t), p || {}); n.append(...k); return n; };
  function facette(titre, cle, items) {
    const sec = el("section", { className: "rg-fx" }), cleR = "scouthub.ac.replie." + cle;
    const t = el("button", { type: "button", className: "rg-fx-titre" }), maj = () => { t.textContent = (sec.classList.contains("replie") ? "▸ " : "▾ ") + titre; t.setAttribute("aria-expanded", String(!sec.classList.contains("replie"))); };
    try { if (sessionStorage.getItem(cleR) === "1") sec.classList.add("replie"); } catch {} maj();
    t.onclick = () => { sec.classList.toggle("replie"); try { sessionStorage.setItem(cleR, sec.classList.contains("replie") ? "1" : "0"); } catch {} maj(); };
    sec.append(el("div", { className: "rg-fx-tete" }, el("h2", {}, t)));
    const boite = el("div", { className: "rg-fx-liste", role: "group", ariaLabel: titre });
    const ligne = (v, lib, n) => { const choisi = filtres[cle] === v; const b = el("button", { type: "button", className: "rg-fx-ligne" + (choisi ? " choisi" : ""), onclick: () => { filtres[cle] = choisi ? "" : v; acces(); } }); b.setAttribute("aria-pressed", String(choisi)); b.append(el("span", { className: "rg-fx-coche", textContent: choisi ? "✓" : "" }), el("span", { className: "rg-fx-lib", textContent: lib }), el("span", { className: "rg-cnt", textContent: n })); return b; };
    boite.append(ligne("", "Tous", items.reduce((s2, x) => s2 + x.n, 0))); items.forEach(x => boite.append(ligne(x.v, x.lib, x.n))); sec.append(boite); return sec;
  }
  // Accès de la fédération : la feuille « Groupes et unités » telle quelle (groupe › unité › personne, avec ses adresses pro et perso) ; les accès partagés sous la personne.
  async function acces() {
    const corps = $("ac-body");
    if (!arbre) {
      say($("ac-etat"), "Chargement…");
      try { arbre = await Hub.call("adminArbre"); } catch (e) { say($("ac-etat"), e.message, true); return; }
      personnesFede = []; arbre.groupes.forEach(g => g.unites.forEach(u => u.personnes.forEach(p => personnesFede.push({ ...p, groupe: g.nom, unite: u.nom })))); arbre.hors.forEach(p => personnesFede.push({ ...p, groupe: "Hors feuille", unite: "" }));
      initStats(); say($("ac-etat"), "");
    }
    const q = $("ac-filtre").value.trim().toLowerCase();
    const ok = (p, sans) => (!q || [p.nom, p.groupe, p.unite, ...p.mails.map(m => m.a), ...p.partages.flatMap(x => [x.a, x.nom])].join(" ").toLowerCase().includes(q)) && (sans === "role" || !filtres.role || p.role === filtres.role) && (sans === "groupe" || !filtres.groupe || p.groupe === filtres.groupe);
    const compter = (cle, sans) => { const m = new Map(); personnesFede.filter(p => ok(p, sans)).forEach(p => { const v = p[cle] || ""; if (v) m.set(v, (m.get(v) || 0) + 1); }); return m; };
    const fac = $("ac-facettes"); fac.textContent = "";
    fac.append(facette("Profil", "role", Hub.ROLE_ORDER.slice().reverse().map(r => ({ v: r, lib: Hub.ROLE_LABELS[r], n: compter("role", "role").get(r) || 0 })).filter(x => x.n)));
    fac.append(facette("Groupe", "groupe", [...compter("groupe", "groupe")].sort((a, b) => a[0].localeCompare(b[0], "fr")).map(([v, n]) => ({ v, lib: v, n }))));
    $("ac-effacer").hidden = !filtres.role && !filtres.groupe; $("ac-effacer").onclick = () => { filtres = { role: "", groupe: "" }; acces(); };
    corps.textContent = "";
    const initiales = p => (p.nom || p.mails[0].a).split(/[\s.@-]+/).filter(Boolean).slice(0, 2).map(x => x[0]).join("").toUpperCase();
    // Dossier repliable (groupe ou unité) : un vrai arbre, avec traits de liaison, qui se plie au clic.
    const dossier = (niveau, cle, icone, texte, n, ...enfants) => {
      const d = el("details", { className: "ac-d ac-d" + niveau, open: !repliees.has(cle) });
      d.addEventListener("toggle", () => { if (d.open) repliees.delete(cle); else repliees.add(cle); });
      d.append(el("summary", {}, el("span", { className: "ac-ico", textContent: icone }), el("span", { className: "ac-tit", textContent: texte }), el("span", { className: "rg-cnt", textContent: n })), el("div", { className: "ac-enf" }, ...enfants)); return d;
    };
    const personne = p => {
      const connu = p.mails.some(m => m.connu);
      const li = el("div", { className: "ac-p", tabIndex: 0, role: "button", title: "Ouvrir la fiche" },
        el("span", { className: "ac-av ac-av-" + p.role, textContent: initiales(p) }),
        el("div", { className: "ac-pc" }, el("div", { className: "ac-pl" }, el("strong", { textContent: p.nom || p.mails[0].a }), el("span", { className: "ac-role", textContent: Hub.ROLE_LABELS[p.role] || p.role })),
          el("div", { className: "ac-mails" }, ...p.mails.map(m => el("span", { className: "ac-mail ac-" + (m.t === "officielle" ? "pro" : m.t === "personnelle" ? "perso" : "autre"), title: m.t, textContent: m.a })))),
        el("span", { className: connu ? "ac-ok" : "rg-vide", textContent: connu ? "● connecté" : "jamais" }), el("span", { className: "ac-fl", textContent: "›", "aria-hidden": "true" }));
      const ouvrirFiche = () => fiche((p.mails.find(m => m.connu) || p.mails[0]).a); li.onclick = ouvrirFiche; li.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ouvrirFiche(); } }; li.oncontextmenu = ev => { ev.preventDefault(); menuCompte(ev, { email: p.mails[0].a }); };
      const bloc = el("div", { className: "ac-pb" }, li);
      p.partages.forEach(x => bloc.append(el("div", { className: "ac-part" }, el("span", { textContent: "↳ accès partagé : " }), el("span", { className: "ac-mail ac-autre", textContent: x.a }), el("span", { className: "muted", textContent: " " + (x.nom || "") + (x.expire ? " · jusqu’au " + new Date(x.expire).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : "") }))));
      return bloc;
    };
    const parGroupe = new Map(); personnesFede.filter(p => ok(p)).forEach(p => { if (!parGroupe.has(p.groupe)) parGroupe.set(p.groupe, new Map()); const g = parGroupe.get(p.groupe); if (!g.has(p.unite)) g.set(p.unite, []); g.get(p.unite).push(p); });
    const racine = el("div", { className: "ac-arbre" });
    for (const [gNom, unites] of [...parGroupe].sort((a, b) => (a[0] === "Hors feuille") - (b[0] === "Hors feuille") || a[0].localeCompare(b[0], "fr"))) {
      const total = [...unites.values()].reduce((t, l) => t + l.length, 0);
      const enfants = [...unites].map(([uNom, ps]) => uNom ? dossier(2, "u:" + gNom + "|" + uNom, "👥", uNom.replace(gNom.split(" : ")[0] + " : ", ""), ps.length, ...ps.map(personne)) : el("div", {}, ...ps.map(personne)));
      racine.append(dossier(1, "g:" + gNom, "📁", gNom, total, ...enfants));
    }
    if (!parGroupe.size) racine.append(el("p", { className: "muted", textContent: "Aucune personne ne correspond." }));
    corps.append(racine);
    $("ac-compte").textContent = personnesFede.filter(p => ok(p)).length + " personne" + (personnesFede.filter(p => ok(p)).length > 1 ? "s" : "");
  }
  // « Qui voit quoi » : tableau profils × ressources, calculé par le serveur à partir des feuilles du classeur.
  let matrice = null;
  async function droits() {
    const t = $("dr-table"), F = $("dr-filtre");
    if (!matrice) { say($("dr-etat"), "Chargement…"); try { matrice = await Hub.call("adminDroits"); } catch (e) { say($("dr-etat"), e.message, true); return; } say($("dr-etat"), ""); F.oninput = droits; }
    const q = F.value.trim().toLowerCase(), SYM = { oui: ["✓", "accès"], selon: ["≈", "selon le groupe ou l’unité"], non: ["–", "pas d’accès"] };
    t.textContent = "";
    const tete = el("tr", {}, el("th", { className: "dr-nom", textContent: "" }));
    matrice.profils.forEach(p => tete.append(el("th", { className: "dr-p" }, el("b", { textContent: p.nom }), el("small", { textContent: (p.comptes ? p.comptes + " compte" + (p.comptes > 1 ? "s" : "") : p.note || "") }))));
    t.append(el("thead", {}, tete));
    const corps = el("tbody"); let groupe = "";
    matrice.lignes.filter(l => !q || (l.nom + " " + l.groupe + " " + l.detail).toLowerCase().includes(q)).forEach(l => {
      if (l.groupe !== groupe) { groupe = l.groupe; corps.append(el("tr", { className: "dr-g" }, el("th", { colSpan: matrice.profils.length + 1, textContent: groupe }))); }
      const tr = el("tr", {}, el("th", { className: "dr-nom", scope: "row" }, el("span", { textContent: l.nom }), ...(l.detail ? [el("small", { textContent: l.detail })] : [])));
      l.acces.forEach((a, i) => tr.append(el("td", { className: "dr-" + a, title: matrice.profils[i].nom + " : " + SYM[a][1] }, el("span", { className: "dr-c dr-" + a, textContent: SYM[a][0] }))));
      corps.append(tr);
    });
    if (!corps.children.length) corps.append(el("tr", {}, el("td", { colSpan: matrice.profils.length + 1, className: "muted", textContent: "Aucun résultat." })));
    t.append(corps);
  }
  function initStats() {
    const bar = $("ac-stats"); bar.textContent = ""; const par = {}; personnesFede.forEach(p => { par[p.role] = (par[p.role] || 0) + 1; });
    const partages = personnesFede.reduce((t, p) => t + p.partages.length + (p.mails.some(m => /^partagée par/.test(m.t || "")) ? 1 : 0), 0), ouverts = personnesFede.filter(p => p.mails.some(m => m.connu)).length;
    [["Personnes", personnesFede.length], ["Connectées", ouverts], ["Accès partagés", partages], ...Hub.ROLE_ORDER.slice().reverse().filter(r => par[r]).map(r => [Hub.ROLE_LABELS[r], par[r]])].forEach(([k, v]) => bar.append(el("div", { className: "stat" }, el("b", { textContent: v }), el("span", { textContent: k }))));
    $("ac-filtre").oninput = acces;
  }
  function menuCompte(ev, c) {
    document.querySelectorAll(".ctx-menu").forEach(n => n.remove());
    const m = el("div", { className: "ctx-menu", role: "menu" });
    const action = (txt, fn) => { const b = el("button", { type: "button", textContent: txt }); b.setAttribute("role", "menuitem"); b.onclick = () => { m.remove(); fn(); }; m.append(b); };
    action("Ouvrir la fiche", () => fiche(c.email)); action("Voir le site comme cette personne", async () => { await Hub.simulerComme(c.email); location.href = "index.html"; }); action("Copier l’adresse", () => { try { navigator.clipboard.writeText(c.email); } catch {} });
    document.body.append(m); m.style.left = Math.min(ev.clientX, innerWidth - m.offsetWidth - 8) + "px"; m.style.top = Math.min(ev.clientY, innerHeight - m.offsetHeight - 8) + "px";
    const fermer = e => { if (!m.contains(e.target) || e.type === "keydown") { m.remove(); removeEventListener("click", fermer, true); removeEventListener("keydown", fermer, true); } };
    setTimeout(() => { addEventListener("click", fermer, true); addEventListener("keydown", fermer, true); }, 0);
  }
  const fermerFiche = () => { $("ac-detail").hidden = true; $("ac-detail").textContent = ""; $("ac-corps").classList.remove("avec-detail"); };
  async function fiche(email) {
    const z = $("ac-detail"); z.textContent = "Chargement…"; z.hidden = false; $("ac-corps").classList.add("avec-detail");
    try {
      const o = await Hub.call("adminCompte", { email }), c = o.compte, a = o.acces;
      const liste = items => items.length ? el("ul", { className: "ac-liste" }, ...items.map(x => el("li", { textContent: x }))) : el("p", { className: "muted", textContent: "Aucun." });
      z.textContent = "";
      const voir = el("button", { type: "button", className: "rg-d-btn texte", textContent: "Voir le site comme cette personne", onclick: async () => { await Hub.simulerComme(c.email); location.href = "index.html"; } });
      z.append(el("div", { className: "rg-detail-tete" }, el("button", { type: "button", className: "rg-d-btn texte", textContent: "← Liste", onclick: fermerFiche }), el("span", { className: "rg-d-espace" }), voir, ...(c.connu ? [el("button", { type: "button", className: "rg-d-btn texte", textContent: "Fermer ses sessions", title: "Déconnecte cette personne de tous ses appareils", onclick: async () => { if (!confirm("Déconnecter " + c.email + " de tous ses appareils ?")) return; try { const x = await Hub.call("adminDeconnecter", { email: c.email }); say($("ac-etat"), x.n ? "Sessions fermées : " + x.n + "." : "Aucune session ouverte."); } catch (e) { say($("ac-etat"), e.message, true); } } })] : []), el("button", { type: "button", className: "rg-d-btn", textContent: "✕", title: "Fermer", onclick: fermerFiche })));
      const carte = el("div", { className: "rg-carte" });
      carte.append(el("div", { className: "rg-id" }, el("span", { className: "rg-rond", textContent: (c.nom || c.email).slice(0, 2).toUpperCase() }), el("div", {}, el("h2", { textContent: c.nom || c.email }), el("p", { textContent: [Hub.ROLE_LABELS[c.role] || c.role, c.unite, c.groupe].filter(Boolean).join(" · ") }))));
      const bloc = (titre, ...contenu) => carte.append(el("section", { className: "rg-bloc" }, el("h3", { textContent: titre }), ...contenu));
      bloc("Identité", el("dl", { className: "rg-champs" }, ...[["Adresse", c.email], ["Rôle", Hub.ROLE_LABELS[c.role] || c.role], ["Groupe", c.groupe || "—"], ["Unité", c.unite || "—"], ["Origine de l’accès", c.origine || "—"], ["Compte", c.connu ? (c.google ? "Ouvert (Google)" : "Ouvert (code par e-mail)") + (c.cree ? ", le " + new Date(c.cree).toLocaleDateString("fr-FR") : "") : "Jamais connecté"]].flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", { textContent: v })])));
      if (c.adresses && c.adresses.length > 1) bloc("Adresses de cette personne", liste(c.adresses));
      bloc("Données d’inscription", el("p", { textContent: a.donnees }));
      bloc("Documentation", liste(a.documentation)); bloc("Outils visibles (" + a.outils.length + ")", liste(a.outils));
      if (a.assistants.length) bloc("Accès partagés", liste(a.assistants.map(x => x.nom ? x.nom + " — " + x.mail : x.mail)));
      if (c.connu && !(c.role === "admin" && ["jb.combet@fsggb.fr", "president@fsggb.fr", "service-informatique@fsggb.fr"].includes(c.email))) {
        const sel = el("select", { className: "role-select", ariaLabel: "Profil" }); Hub.ROLE_ORDER.forEach(r => sel.append(el("option", { value: r, textContent: Hub.ROLE_LABELS[r], selected: r === c.role })));
        sel.onchange = async () => { try { await Hub.call("adminSetRole", { email: c.email, role: sel.value }); arbre = null; say($("ac-etat"), "Profil mis à jour."); } catch (e) { alert(e.message); sel.value = c.role; } };
        const sup = el("button", { type: "button", className: "text-danger", textContent: "Supprimer ce compte" }); sup.onclick = async () => { if (!confirm("Supprimer le compte " + c.email + " ?")) return; try { await Hub.call("adminDelete", { email: c.email }); fermerFiche(); arbre = null; acces(); } catch (e) { alert(e.message); } };
        bloc("Profil du compte", sel, el("p", {}, sup));
      }
      z.append(carte);
    } catch (e) { z.textContent = e.message; }
  }
  // Registre des textes modifiés : lecture, et « Rétablir » pour revenir au texte d'origine.
  async function textes() {
    try {
      const j = await Hub.call("journal"), LIB = { texte: "Texte modifié", outil: "Outil modifié", disposition: "Réorganisation", "partage+": "Accès partagé", "partage-": "Accès retiré", cellule: "Cellule modifiée", "ligne+": "Élément ajouté", role: "Profil changé", deconnexion: "Sessions fermées" };
      const jb = $("jr-body"); jb.textContent = "";
      j.actions.forEach(x => { let d = {}; try { d = JSON.parse(x.detail); } catch {} const tr = document.createElement("tr"); [new Date(x.ts).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }), x.email, LIB[x.type] || x.type, Object.entries(d).filter(([, v]) => v !== "" && v !== undefined).map(([k, v]) => k + " : " + v).join(" · ").slice(0, 160)].forEach(t => tr.append(Object.assign(document.createElement("td"), { textContent: t }))); jb.append(tr); });
    } catch { /* journal indisponible */ }
    const corps = $("tx-body"); say($("tx-etat"), "Chargement…");
    try {
      const o = await Hub.call("textes"); corps.textContent = "";
      (o.textes || []).sort((a, b) => a.orig.localeCompare(b.orig, "fr")).forEach(t => {
        const tr = document.createElement("tr"), td = (txt, cls) => { const c = document.createElement("td"); if (cls) c.className = cls; if (txt != null) c.textContent = txt; tr.append(c); return c; };
        td(t.orig); td(t.valeur);
        const b = Object.assign(document.createElement("button"), { type: "button", className: "text-danger", textContent: "Rétablir" });
        b.onclick = async () => { try { await Hub.call("texteEcrire", { orig: t.orig, valeur: "" }); try { localStorage.removeItem("scouthub.textes"); } catch {} textes(); } catch (e) { say($("tx-etat"), e.message, true); } };
        td(null, "right").append(b); corps.append(tr);
      });
      say($("tx-etat"), (o.textes || []).length ? "" : "Aucun texte modifié pour le moment : double-cliquez sur un texte du site pour le changer.");
    } catch (e) { say($("tx-etat"), e.message, true); }
  }
  $("tb-comptes").addEventListener("click", () => onglet("comptes"));
  async function etat() {
    say($("dn-etat"), "Chargement…");
    try {
      const o = await api("/donnees/etat"), corps = $("dn-corps"); corps.textContent = "";
      for (const f of o.feuilles) {
        const tr = document.createElement("tr"), td = (t, c) => { const x = document.createElement("td"); if (c) x.className = c; x.textContent = t; tr.append(x); return x; };
        td(f.nom); td(f.lignes.toLocaleString("fr-FR")); td(date(f.maj));
        td(f.statut === "erreur" ? "Erreur : " + f.erreur : f.statut === "jamais" ? "Jamais synchronisée" : "À jour");
        td(f.orphelines === undefined ? "—" : f.orphelines ? f.orphelines + " (" + f.groupes_inconnus.join(", ") + ")" : "0");
        const a = td("", "right"), b = Object.assign(document.createElement("button"), { type: "button", className: "ghost", textContent: "Synchroniser" });
        b.onclick = () => synchroniser(f.nom); a.append(b); corps.append(tr);
      }
      say($("dn-etat"), o.feuilles.some(f => f.orphelines) ? "Des lignes portent un groupe absent de la feuille « Groupes et unités » : aucun chef ne les voit. À corriger dans la feuille." : "");
    } catch (e) { say($("dn-etat"), e.message, true); }
  }
  async function synchroniser(nom) {
    say($("dn-etat"), "Synchronisation…");
    try { const o = await api("/donnees/sync", nom ? { feuille: nom } : {}); const err = Object.entries(o.resultat).filter(([, r]) => r.statut === "erreur"); await etat(); if (err.length) say($("dn-etat"), "Échec : " + err.map(([n, r]) => n + " (" + r.erreur + ")").join(" ; "), true); else say($("dn-etat"), "Synchronisation terminée."); }
    catch (e) { say($("dn-etat"), e.message, true); }
  }
  $("dn-tout").onclick = () => synchroniser();
  // Export exact du classeur : l'administrateur autorise Google (accès Drive) au moment du clic, et le navigateur copie ou exporte le vrai classeur
  // (tous les onglets, mêmes mises en forme). Le droit n'est demandé qu'à l'administrateur, pour cette action, et n'est pas conservé.
  const gsiPret = () => !!(window.google && google.accounts && google.accounts.oauth2);
  const chargerGsi = () => { if (gsiPret() || document.getElementById("gsi-client")) return; document.head.append(Object.assign(document.createElement("script"), { id: "gsi-client", src: "https://accounts.google.com/gsi/client", async: true })); };
  // Doit être appelée directement par le clic (sinon le navigateur bloque la fenêtre d'autorisation). « consent » : on redemande toujours, même si la personne était déjà connectée.
  const jetonDrive = () => new Promise((ok, ko) => {
    google.accounts.oauth2.initTokenClient({ client_id: window.SCOUTHUB_GOOGLE_CLIENT_ID, scope: "https://www.googleapis.com/auth/drive", hint: (Hub.user && Hub.user.email) || (Hub.cachedUser() || {}).email || undefined,
      callback: r => r.access_token ? ok(r.access_token) : ko(new Error(r.error_description || r.error || "Autorisation refusée.")),
      error_callback: e => ko(new Error(e && e.type === "popup_closed" ? "Fenêtre d’autorisation fermée avant la fin." : e && e.type === "popup_failed_to_open" ? "Le navigateur a bloqué la fenêtre Google : autorisez les fenêtres surgissantes pour ce site, puis recommencez." : "Autorisation Google impossible (" + ((e && (e.message || e.type)) || "inconnu") + ")."))
    }).requestAccessToken({ prompt: "consent" });
  });
  async function classeurExact(action) {
    const b = $(action === "xlsx" ? "dn-xlsx" : "dn-export"), etat = $("dn-export-etat");
    if (!gsiPret()) { chargerGsi(); say(etat, "Connexion Google en cours de chargement : cliquez de nouveau dans un instant.", true); return; }
    b.disabled = true;
    try {
      say(etat, "Une fenêtre Google s’ouvre : choisissez votre compte et acceptez l’accès à votre Drive (demandé uniquement pour cet export).");
      const demande = jetonDrive(), infos = api("/donnees/export", { etape: "classeur" }); const jeton = await demande, { id } = await infos;
      const h = { authorization: "Bearer " + jeton }, date = new Date().toISOString().slice(0, 10);
      if (action === "xlsx") {
        say(etat, "Export Excel en cours…");
        const r = await fetch("https://www.googleapis.com/drive/v3/files/" + id + "/export?mimeType=" + encodeURIComponent("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), { headers: h });
        if (!r.ok) throw new Error(r.status === 403 ? "Google refuse l’export (classeur trop gros pour l’export direct, ou accès manquant) : utilisez « Exporter vers mon Drive »." : "Google a répondu " + r.status + ".");
        const url = URL.createObjectURL(await r.blob()), a = Object.assign(document.createElement("a"), { href: url, download: "intranet-fsggb-" + date + ".xlsx" }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
        say(etat, "Fichier Excel téléchargé : c’est le classeur complet, avec tous ses onglets.");
      } else {
        say(etat, "Copie du classeur dans votre Drive…");
        const r = await fetch("https://www.googleapis.com/drive/v3/files/" + id + "/copy?fields=id,webViewLink&supportsAllDrives=true", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ name: "Export intranet FSGGB " + date }) });
        const o = await r.json().catch(() => ({})); if (!r.ok) throw new Error((o.error && o.error.message) || "Google a répondu " + r.status + ".");
        etat.textContent = ""; etat.append("Copie créée dans votre Drive : ", Object.assign(document.createElement("a"), { href: o.webViewLink, target: "_blank", rel: "noopener", textContent: "ouvrir le classeur" }));
      }
    } catch (e) { say(etat, "Export impossible : " + e.message, true); } finally { b.disabled = false; }
  }
  $("dn-xlsx").onclick = () => classeurExact("xlsx");
  $("dn-export").onclick = () => classeurExact("drive");

  // ---------- simulation : voir TOUT le site comme une adresse (saisie libre, reconnaissance automatique) ----------
  const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
  let minuteur = null, verif = 0, pret = false;
  const carte = (classe, ...kids) => { const c = $("sim-resultat"); c.hidden = false; c.className = "sim-carte " + classe; c.textContent = ""; c.append(...kids); };
  async function reconnaitre() {
    const adresse = $("sim-adresse").value.trim().toLowerCase(), mon = ++verif; pret = false; $("sim-go").disabled = true; say($("sim-etat"), "");
    if (!adresse) { $("sim-resultat").hidden = true; return; }
    if (!EMAIL.test(adresse)) { carte("neutre", "Saisissez une adresse e-mail complète."); return; }
    carte("neutre", Object.assign(document.createElement("span"), { className: "chargement" }), " Recherche…");
    try {
      const o = await Hub.call("profil", { comme: adresse }); if (mon !== verif) return;
      const role = Hub.ROLE_LABELS[Hub.normRole(o.user.role)] || o.user.role;
      const gras = t => Object.assign(document.createElement("b"), { textContent: t });
      if (!o.user.fsggb) carte("alerte", gras("Adresse hors fédération"), " : elle ne verrait que l’accès membre, sans les outils réservés.");
      else if (o.chef) carte("ok", gras(role), o.groupe_nom ? " · " + o.groupe_nom : "", o.unite_nom && o.user.role === "chef_unite" ? " · " + o.unite_nom : "", Object.assign(document.createElement("small"), { textContent: "Accès déduit de la feuille « Groupes et unités »." }));
      else carte("ok", gras(role), o.connu ? " : compte existant, sans rôle particulier." : " : adresse jamais connectée, vue comme simple membre.");
      pret = true; $("sim-go").disabled = false;
    } catch (e) { if (mon === verif) carte("alerte", e.message === "Simulation réservée à l'administrateur." ? "Seuls les administrateurs désignés peuvent simuler une adresse." : e.message); }
  }
  function adressesSimulables() { $("sim-adresse").focus(); }
  $("sim-adresse").oninput = () => { clearTimeout(minuteur); minuteur = setTimeout(reconnaitre, 450); };
  $("sim-adresse").onkeydown = e => { if (e.key === "Enter" && pret) $("sim-go").click(); };
  $("sim-go").onclick = async () => {
    say($("sim-etat"), "Ouverture de la simulation…");
    try { await Hub.simulerComme($("sim-adresse").value); location.href = "index.html"; }
    catch (e) { say($("sim-etat"), e.message, true); }
  };
  onglet("acces");
})();
