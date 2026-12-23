(async () => {
  "use strict";
  { const connu = Hub.cachedUser(); if (connu) { Hub.renderBar(connu, "Aide"); Hub.renderTabs("", connu); Hub.montrerMain(); } }
  const user = await Hub.requireUser(); if (!user) return;
  Hub.renderBar(user, "Aide"); Hub.renderTabs("aide", user);

  // Messagerie d'aide (présentation inspirée de Google Chat). API : Worker scouthub, jeton de session dans le corps.
  const API = window.SCOUTHUB_CHAT_API, $ = id => document.getElementById(id);
  const fil = $("aide-fil"), texte = $("aide-texte"), form = $("aide-form"), zoneAdmin = $("aide-admin"), zoneEquipe = $("gc-equipe"), pj = $("gc-pj"), fichier = $("gc-fichier");
  if (!API) { $("gc").hidden = true; return; }
  const post = async (chemin, data) => {
    let rep; try { rep = await fetch(API + "/aide/" + chemin, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: Hub.token, ...data }) }); } catch { throw Hub.panneReseau(); }
    const o = await rep.json().catch(() => ({})); if (!o.ok) throw new Error(o.error && o.error.message || "Erreur."); return o;
  };
  const admin = user.role === "admin";
  // Contexte technique joint au dossier si un collègue doit reprendre la demande : navigateur, écran et page d'où vient la personne.
  const contexte = { navigateur: navigator.userAgent.slice(0, 200), ecran: innerWidth + " × " + innerHeight, page: (() => { try { const r = new URL(document.referrer); return r.origin === location.origin ? r.pathname.slice(0, 120) : ""; } catch { return ""; } })() };
  let filAdminInfo = null, id = null, dernier = 0, enCours = false, derniereFrappe = 0, filAdmin = null, interlocuteur = "claude", equipe = [], image = null, dernierJour = "", dernierBulle = null, aFrappe = false;
  const initiale = n => (String(n || "?").trim()[0] || "?").toUpperCase();
  const heure = t => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const jourTxt = t => { const d = new Date(t), a = new Date(), h = new Date(Date.now() - 864e5); return d.toDateString() === a.toDateString() ? "Aujourd’hui" : d.toDateString() === h.toDateString() ? "Hier" : d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }); };
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
  const photoDe = nom => { const m = equipe.find(x => x.nom === nom); return m && m.photo || ""; };
  function photo(a, nom, url) { const u = url || photoDe(nom); a.textContent = initiale(nom); if (!u) return a; const im = el("img"); im.src = u; im.alt = ""; im.referrerPolicy = "no-referrer"; im.onerror = () => { im.remove(); a.textContent = initiale(nom); }; a.textContent = ""; a.append(im); return a; }
  const avatar = (nom, claude, url) => photo(el("span", "gc-av" + (claude ? "" : " or")), nom, url);

  function ligne(m) {
    const moi = m.auteur === "moi", jour = new Date(m.t).toDateString();
    if (jour !== dernierJour) { dernierJour = jour; fil.append(el("div", "gc-jour", jourTxt(m.t))); dernierBulle = null; }
    const suite = dernierBulle && dernierBulle.auteur === m.auteur && dernierBulle.nom === m.nom && m.t - dernierBulle.t < 5 * 60e3;
    dernierBulle = { auteur: m.auteur, nom: m.nom, t: m.t };
    const l = el("div", "gc-ligne" + (moi ? " moi" : "") + (suite ? " suite" : "")); l.dataset.id = m.id;
    if (!moi) l.append(avatar(m.nom, m.auteur === "claude", m.photo));
    const corps = el("div", "gc-corps"); if (!moi && m.auteur !== "claude") corps.append(el("span", "gc-nom", m.nom || "Service informatique"));
    if (m.type === "image" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(m.data || "")) {
      const b = el("div", "gc-bulle imag"); const im = el("img", "gc-img"); im.src = m.data; im.alt = "Image envoyée"; im.onclick = () => window.open(m.data, "_blank", "noopener"); b.append(im); corps.append(b);
      if (m.texte) corps.append(el("div", "gc-bulle", m.texte));
    } else if (m.type === "sondage" && m.data) {
      const c = el("div", "gc-sondage"); c.append(el("strong", "", m.texte));
      m.data.options.forEach((o, i) => { const b = el("button", "gc-option" + (m.data.choix === i ? " choisi" : ""), o); b.type = "button"; b.disabled = m.data.choix !== null || moi; b.onclick = async () => { c.querySelectorAll("button").forEach(x => x.disabled = true); b.classList.add("choisi"); try { await post("voter", { fil: id, msg: m.id, choix: i }); lire(true); } catch (e) { alert(e.message); } }; c.append(b); });
      corps.append(c);
    } else corps.append(el("div", "gc-bulle", m.texte));
    corps.append(el("span", "gc-heure", heure(m.t))); l.append(corps); return l;
  }
  // Accusé de lecture, sous le dernier message envoyé seulement : « Envoyé », puis « Lu » (o.fil.lu = dernier message lu en face).
  function accuse(lu) {
    fil.querySelectorAll(".gc-lu").forEach(x => x.remove());
    const miens = fil.querySelectorAll(".gc-ligne.moi"), der = miens[miens.length - 1]; if (!der || lu === undefined) return;
    const vu = +der.dataset.id <= lu; der.querySelector(".gc-corps").append(el("span", "gc-lu" + (vu ? " vu" : ""), vu ? "✓✓ Lu" : "✓ Envoyé"));
  }
  const bas = () => { fil.scrollTop = fil.scrollHeight; };
  function points(noms) {
    let p = fil.querySelector(".gc-frappe");
    if (!noms || !noms.length) { if (p) p.remove(); return; }
    if (!p) { p = el("div", "gc-ligne gc-frappe"); p.append(avatar(noms[0], noms[0] === "Claude G."), el("div", "gc-points")); p.lastChild.append(el("i"), el("i"), el("i")); p.lastChild.title = noms.join(", ") + " écrit…"; fil.append(p); bas(); }
    else fil.append(p);   // reste en bas du fil
  }
  function vide() { fil.textContent = ""; dernier = 0; dernierJour = ""; dernierBulle = null; }
  // Fiche de contact (membre) : petite fenêtre avec l'adresse mail de la personne ; pour Claude G., l'adresse du service informatique.
  function ficheContact(m) {
    let d = $("gc-contact"); if (!d) { d = el("dialog", "gc-contact"); d.id = "gc-contact"; document.body.append(d); d.addEventListener("click", e => { if (e.target === d) d.close(); }); }
    d.textContent = "";
    const ph = avatar(m.nom, m.id === "claude", m.photo); ph.classList.add("grand");
    const copier = el("button", "gc-c-btn", "Copier l’adresse"); copier.type = "button";
    copier.onclick = async () => { try { await navigator.clipboard.writeText(m.mail); copier.textContent = "Adresse copiée ✓"; } catch { copier.textContent = m.mail; } };
    const ecrire = el("a", "gc-c-btn primaire", "Écrire un mail"); ecrire.href = "mailto:" + m.mail + "?subject=" + encodeURIComponent("Aide intranet");
    const fermer = el("button", "gc-c-x", "×"); fermer.type = "button"; fermer.setAttribute("aria-label", "Fermer"); fermer.onclick = () => d.close();
    d.append(fermer, ph, el("strong", "gc-c-nom", m.nom), el("span", "gc-c-role", m.role), el("a", "gc-c-mail", m.mail), el("div", "gc-c-actions", ecrire, copier));
    d.lastChild.previousSibling.href = "mailto:" + m.mail; d.showModal();
  }
  function afficherEquipe() {
    zoneEquipe.textContent = "";
    if (admin) { zoneEquipe.hidden = true; entete(); return; }   // le service informatique n'a pas besoin de la liste des contacts : il a les conversations
    zoneEquipe.hidden = false;
    zoneEquipe.append(el("div", "gc-titre", "Discussion"));
    const moi = equipe.find(x => x.id === "claude") || { nom: "Claude G.", photo: "assets/claude-g.jpg" };
    const d = el("button", "gc-personne actif"); d.type = "button"; d.title = "Ma discussion avec le service informatique";
    const t0 = el("div"); t0.append(el("strong", "", "Service informatique"), el("small", "", "Votre discussion")); d.append(avatar(moi.nom, true, moi.photo), t0); d.onclick = () => { ouvrir(true); if (!petit()) texte.focus(); }; zoneEquipe.append(d);
    zoneEquipe.append(el("div", "gc-titre", "Équipe du service informatique"));
    equipe.forEach(m => {
      const b = el("button", "gc-personne"); b.type = "button"; b.title = m.nom + " — voir l’adresse mail"; b.append(avatar(m.nom, m.id === "claude", m.photo)); const t = el("div"); t.append(el("strong", "", m.nom), el("small", "", m.role)); b.append(t);
      b.onclick = () => ficheContact(m); zoneEquipe.append(b);
    });
    entete();
  }
  const petit = () => window.matchMedia("(max-width: 760px)").matches;
  const gc = $("gc");
  function ouvrir(oui) { gc.classList.toggle("ouvert", !!oui); }
  $("gc-retour").onclick = () => ouvrir(false);
  function entete() {
    const m = equipe.find(x => x.id === interlocuteur) || { nom: "Claude G.", role: "Service informatique", id: "claude" };
    const nom = filAdmin && filAdminInfo ? filAdminInfo.nom : m.nom;
    $("gc-nom").textContent = nom; $("gc-role").textContent = filAdmin ? "Membre · vue du service informatique" : m.role;
    form.hidden = admin && !filAdmin; const a = $("gc-av"); a.className = "gc-av" + (m.id === "claude" && !filAdmin ? "" : " or"); photo(a, nom, filAdmin && filAdminInfo ? filAdminInfo.photo : "");
  }

  async function lire(forcer) {
    if (enCours) return; enCours = true;
    try {
      const o = await post("lire", { fil: id || undefined, apres: dernier });
      if (o.equipe && !equipe.length) { equipe = o.equipe; afficherEquipe(); }
      if (o.fil) { id = o.fil.id; if (!filAdmin && o.fil.interlocuteur !== interlocuteur) { interlocuteur = o.fil.interlocuteur; afficherEquipe(); } }
      const proche = fil.scrollHeight - fil.scrollTop - fil.clientHeight < 120, p = fil.querySelector(".gc-frappe"); if (p) p.remove();
      o.messages.forEach(m => { if (!fil.querySelector('.gc-ligne[data-id="' + m.id + '"]')) { fil.append(ligne(m)); dernier = Math.max(dernier, m.id); } });
      if (o.fil) accuse(o.fil.lu);
      points(o.ecrit);
      if (o.messages.length && (proche || forcer)) bas();
      const vu = fil.querySelector(".gc-vide");
      if (!dernier && !vu) fil.append(Object.assign(el("div", "gc-vide", (admin && !filAdmin ? "Choisissez une conversation dans la colonne de gauche." : "Bonjour ! Décrivez votre difficulté : quelle application, que s’est-il passé. Vous pouvez joindre une capture d’écran.")), {}));
      else if (dernier && vu) vu.remove();
    } catch { /* hors ligne : nouvel essai au prochain passage */ } finally { enCours = false; }
  }

  // Image jointe : réduite dans le navigateur (JPEG, 1280 px au plus) avant l'envoi.
  fichier.onchange = async () => {
    const f = fichier.files && fichier.files[0]; fichier.value = ""; if (!f || !/^image\//.test(f.type)) return;
    try {
      const bmp = await createImageBitmap(f), k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      let q = .82, d = c.toDataURL("image/jpeg", q); while (d.length > 420000 && q > .3) { q -= .12; d = c.toDataURL("image/jpeg", q); }
      if (d.length > 440000) { alert("Image trop lourde : choisissez une capture plus petite."); return; }
      image = d; pj.hidden = false; pj.textContent = ""; const im = el("img"); im.src = d; im.alt = "Aperçu"; const x = el("button", "", "×"); x.type = "button"; x.title = "Retirer"; x.onclick = () => { image = null; pj.hidden = true; }; pj.append(im, x);
    } catch { alert("Image illisible."); }
  };
  $("gc-joindre").onclick = () => fichier.click();

  form.addEventListener("submit", async ev => {
    ev.preventDefault(); const t = texte.value.trim(); if (!t && !image) return;
    const bouton = $("aide-envoi"); bouton.disabled = true;
    try {
      const o = await post("envoyer", { fil: filAdmin || id || undefined, texte: t, image: image || undefined, interlocuteur, contexte, humain: id ? undefined : await Hub.jetonHumain() }); id = filAdmin || o.fil;
      texte.value = ""; texte.style.height = ""; image = null; pj.hidden = true; aFrappe = false; await lire(true);
    } catch (e) { alert(e.message); } finally { bouton.disabled = false; texte.focus(); }
  });
  texte.addEventListener("keydown", ev => { if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); form.requestSubmit(); } });
  texte.addEventListener("input", () => {
    texte.style.height = "auto"; texte.style.height = Math.min(texte.scrollHeight, 140) + "px";
    if (id && Date.now() - derniereFrappe > 3000) { derniereFrappe = Date.now(); post("frappe", { fil: filAdmin || id }).catch(() => {}); }
  });

  // Vue du service informatique : toutes les conversations dans la colonne de gauche ; réponse directe ; retour à l'assistant.
  async function vueAdmin() {
    if (!admin) return; let o; try { o = await post("admin/fils", {}); } catch { return; }
    zoneAdmin.hidden = false; zoneAdmin.textContent = ""; zoneAdmin.append(el("div", "gc-titre", "Conversations des membres"));
    o.fils.forEach(f => {
      const b = el("button", "gc-personne" + (f.id === filAdmin ? " actif" : "")); b.type = "button"; b.title = f.nom + " (" + f.email + ")"; b.append(avatar(f.nom, false, f.photo));
      const t = el("div"); t.append(el("strong", "", f.nom), el("small", "", String(f.dernier || "").replace(/\s+/g, " ").slice(0, 60))); b.append(t);
      if (f.statut === "escalade") b.append(el("span", "gc-pastille", "à traiter")); else if (f.statut === "humain") b.append(el("span", "gc-pastille", "en cours"));
      b.onclick = () => { filAdmin = id = f.id; filAdminInfo = f; vide(); lire(true); vueAdmin(); afficherEquipe(); entete(); ouvrir(true); }; zoneAdmin.append(b);
    });
    if (filAdmin) { const r = el("button", "gc-personne", "Rendre la main à Claude G."); r.type = "button"; r.onclick = async () => { await post("admin/rendre", { fil: filAdmin }); vueAdmin(); }; zoneAdmin.append(r); }
  }
  if (admin) { vueAdmin(); setInterval(() => { if (!document.hidden) vueAdmin(); }, 20000); }
  await lire(true);
  if (!admin) ouvrir(true);   // un membre arrive directement dans sa discussion (téléphone compris)
  setInterval(() => { if (!document.hidden) lire(false); }, 2500);   // 2,5 s quand la page est visible, arrêt quand elle est cachée
})();
