(async () => {
  "use strict";
  const { $, say } = Hub;
  { const connu = Hub.cachedUser(); if (connu) { Hub.renderBar(connu, "Mon compte"); Hub.renderTabs("compte", connu); Hub.montrerMain(); } }      // affichage tout de suite, sans attendre le serveur
  const user = await Hub.requireUser(); if (!user) return;
  Hub.renderBar(user, "Mon compte"); Hub.renderTabs("compte", user);
  $("c-email").textContent = user.email;
  $("c-role").textContent = Hub.ROLE_LABELS[Hub.normRole(user.role)] || "Adhérent";
  $("logout").onclick = () => Hub.logout();
  // Onglets de la page : Profil, Mes applications, Session (les anciens liens « Réglages » ouvrent « Mes applications »)
  const panneau = p => { document.querySelectorAll("[data-panneau]").forEach(s => { s.hidden = s.dataset.panneau !== p; }); document.querySelectorAll("#c-tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.p === p))); try { history.replaceState(null, "", p === "profil" ? location.pathname : "#" + p); } catch {} };
  const listerApps = async () => {
    const ul = $("aa-liste"); try {
      const o = await Hub.call("appListe"); ul.textContent = "";
      if (!o.applications.length) { ul.append(Object.assign(document.createElement("li"), { className: "muted", textContent: "Aucun site autorisé pour l’instant." })); return; }
      o.applications.forEach(a => {
        const li = document.createElement("li"), t = document.createElement("div"), b = Object.assign(document.createElement("button"), { type: "button", className: "ghost", textContent: "Retirer l’accès" });
        t.append(Object.assign(document.createElement("strong"), { textContent: a.nom || (a.origine === "null" ? "Page locale" : a.origine) }), Object.assign(document.createElement("small"), { className: "muted", textContent: (a.origine === "null" ? "fichier de votre appareil" : a.origine) + " · droits : " + (a.scopes.join(", ") || "identité") + " · depuis le " + new Date(a.cree).toLocaleDateString("fr-FR") }));
        b.onclick = async () => { if (!confirm("Retirer l’accès de ce site ?")) return; try { await Hub.call("appRevoquer", { origine: a.origine }); listerApps(); } catch (e) { alert(e.message); } };
        li.append(t, b); ul.append(li);
      });
    } catch (e) { ul.textContent = e.message; }
  };
  const ouvrirP = p => { panneau(p); const actif = document.querySelector('#c-tabs [data-p="' + p + '"]'); if (actif) actif.parentNode.scrollLeft = Math.max(0, actif.offsetLeft - 60); if (p === "appsaut") listerApps(); if (p === "horsligne") dispatchEvent(new Event("hl-ouvrir")); if (p === "chatgdb" && !$("c-cg").src) $("c-cg").src = "/ChatGDB/?integre=1&reglages=1"; };
  document.querySelectorAll("#c-tabs button").forEach(b => { b.onclick = () => ouvrirP(b.dataset.p); });
  if (Hub.tabs(user).some(t => /chatgdb/i.test(t[2] || ""))) $("c-tab-chatgdb").hidden = false;
  ouvrirP(location.hash === "#mes-applications" || location.hash === "#applis" ? "applis" : location.hash === "#horsligne" && Hub.hl ? "horsligne" : location.hash === "#session" ? "session" : location.hash === "#chatgdb" && !$("c-tab-chatgdb").hidden ? "chatgdb" : "profil");
  { const n = Hub.noticePartage(Hub.user || Hub.cachedUser()); const m = $("main"); if (n && m) m.prepend(n); }
  $("changer").onclick = () => Hub.logout(true);
  $("ailleurs").onclick = async () => { const b = $("ailleurs"); b.disabled = true; try { const o = await Hub.call("sessionsFermer"); say($("s-etat"), o.n ? "C’est fait : " + o.n + (o.n > 1 ? " autres sessions fermées." : " autre session fermée.") : "Vous n’étiez connecté nulle part ailleurs."); } catch (e) { say($("s-etat"), e.message, true); } b.disabled = false; };
  const DROITS = { adherent: "Consulter les outils ouverts aux membres et la documentation de votre profil.", parent: "Consulter les outils ouverts aux membres et la documentation de votre profil.",
    chef_unite: "Consulter les inscriptions de votre unité, imprimer les fiches, utiliser les outils des chefs et la documentation.", chef_groupe: "Consulter les inscriptions de tout votre groupe et de ses unités, imprimer les fiches, utiliser les outils des chefs.",
    equipe_nationale: "Consulter la documentation et les outils de l’équipe nationale, en plus des droits des chefs.", admin: "Tout : comptes, outils, textes, données, simulation d’un autre profil." };
  $("c-nom").textContent = user.name || user.email.split("@")[0]; $("c-email2").textContent = user.email;
  { const a = Hub.avatar(user, "pop-avatar"); a.removeAttribute("href"); a.tabIndex = -1; $("c-avatar").append(a); }
  $("c-droits").textContent = DROITS[Hub.normRole(user.role)] || DROITS.adherent;
  $("c-mode").textContent = user.google ? "Compte Google (@fsggb.fr)" : "Code envoyé par e-mail";

  function renderMasquees() {
    const ids = Hub.mesMasquees(), box = $("c-masquees"); box.textContent = "";
    const m = Portail.current(), apps = m.apps.filter(a => ids.includes(a.id));
    $("c-aucune").hidden = apps.length > 0;
    apps.forEach(a => {
      const li = document.createElement("li");
      const logo = Object.assign(document.createElement("img"), { alt: "", className: "c-logo", loading: "lazy" }); logo.onerror = () => { logo.onerror = null; logo.src = "assets/fsggb.png"; }; Hub.poserImage(logo, /^(assets|images\/|https:|\/img\/)/.test(a.icone || "") ? a.icone : "assets/fsggb.png");
      li.append(logo, Object.assign(document.createElement("span"), { textContent: a.nom }));
      const btn = Object.assign(document.createElement("button"), { type: "button", className: "ghost small", textContent: "Remettre" });
      btn.onclick = () => { Hub.toggleMasquePerso(a.id); renderMasquees(); };
      li.append(btn); box.append(li);
    });
  }

  await Portail.refresh(() => {}); renderMasquees();
})();
