// Guide et questions fréquentes : lisible avec ou sans connexion (utile à qui n'arrive pas à se connecter).
(async () => {
  "use strict";
  const { $ } = Hub, afficher = u => { Hub.renderBar(u, "Guide"); if (u) Hub.renderTabs("guide", u); };
  $("main").hidden = false;
  afficher(Hub.cachedUser() || null);
  // Lien direct vers une question (guide.html#code-non-recu) : on l'ouvre, puis on y va (la page était masquée au chargement).
  const ouvrir = () => { let d = null; try { d = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch {} if (!d) return; if (d.tagName === "DETAILS") d.open = true; d.scrollIntoView(); };
  addEventListener("hashchange", ouvrir); ouvrir();
  // Recherche de l'en-tête : ne garde que les questions qui contiennent le texte tapé.
  const cle = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  Hub.onSearch = v => {
    const q = cle(v.trim()); let n = 0;
    document.querySelectorAll(".guide details").forEach(d => { const ok = !q || cle(d.textContent).includes(q); d.hidden = !ok; if (ok) n++; if (q.length > 2 && ok) d.open = true; });
    $("guide-vide").hidden = n > 0;
  };
  if (Hub.store.get()) { try { { const o = await Hub.call("me"); Hub.cacheUser(o.user); afficher(o.user); } } catch { /* serveur injoignable : le guide reste lisible */ } }
})();
