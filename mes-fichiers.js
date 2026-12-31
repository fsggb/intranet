// Page « Mes fichiers » : tous les documents de la personne, quelle que soit l'application. Le travail est dans fichiers.js.
(async () => {
  "use strict";
  const { $ } = Hub;
  { const c = Hub.cachedUser(); if (c) { Hub.renderBar(c, "Mes fichiers"); Hub.renderTabs("fichiers", c); Hub.montrerMain(); } }
  const user = await Hub.requireUser(); if (!user) return;
  Hub.renderBar(user, "Mes fichiers"); Hub.renderTabs("fichiers", user); Hub.montrerMain();
  let cherche = "", t = 0; Hub.onSearch = v => { cherche = v; clearTimeout(t); t = setTimeout(voir, 250); };
  const voir = () => Fichiers.afficher($("liste"), { cherche: () => cherche }); voir();
  addEventListener("focus", voir);   // retour d'une application ouverte dans un autre onglet
})();
