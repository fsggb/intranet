// Page Inscriptions : une carte par registre qui concerne la personne (le serveur décide selon son adresse de connexion).
(async () => {
  "use strict";
  const { $ } = Hub;
  // Les cartes (ordre, noms, images, visibilité) sont les lignes « Inscriptions » de l'onglet « Menu » de la feuille ; ici, seulement le registre que chaque nom ouvre.
  const cle = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const REGISTRES = { mineurs: "Mineurs", majeurs: "Majeurs", camp: "Camps", camps: "Camps", "formulaires-d-inscription": "Formulaires", formulaires: "Formulaires", "cotisations-mineurs": "Cotisations", "cotisations-majeurs": "Cotisations_Chefs" };
  const zone0 = $("cartes"); if (zone0) zone0.append(Hub.chargement("Chargement de vos inscriptions…"));
  const user = await Hub.requireUser(); if (!user) return;
  let moi = null, rubriques = null, cause = "";

  try { moi = await Noyau.appeler("donnees", "/donnees/moi", { comme: Hub.simule() || undefined }); }
  catch (e) { cause = e.message; if (e.reseau && Hub.hl) { try { moi = await Hub.hl.registre("/donnees/moi"); } catch (x) { cause = x.message; } } }
  try { rubriques = (await Hub.call("menu", { menu: "Inscriptions" })).rubriques; } catch {}
  const zone = $("cartes"); zone.textContent = "";
  if (!moi || !moi.ok) { $("ins-note").hidden = false; $("ins-note").textContent = "Les inscriptions ne peuvent pas s’afficher : " + (cause || "réponse inattendue du serveur") + (/Session|expir/i.test(cause) ? " Reconnectez-vous." : ""); return; }
  const portee = moi.acces === "tout" ? "Tous les groupes" : moi.acces === "groupe" ? "Votre groupe" : moi.acces === "unite" ? "Votre unité" : "";
  const ok = new Set(moi.feuilles.map(f => f.nom));
  if (!ok.size) { $("ins-note").hidden = false; $("ins-note").textContent = "Aucune inscription ne vous concerne pour l’instant. Les chefs de groupe et d’unité y accèdent avec l’adresse enregistrée pour leur groupe ou leur unité."; }
  $("ins-portee").textContent = moi.acces === "tout" ? "Accès administrateur : tous les groupes et toutes les unités." : moi.acces === "groupe" ? "Chef de groupe : vous voyez les inscriptions de votre groupe (" + moi.groupe + ")." : moi.acces === "unite" ? "Chef d’unité : vous voyez les inscriptions de votre unité (" + moi.unite + ")." : $("ins-portee").textContent;
  if (!rubriques) { $("ins-note").hidden = false; $("ins-note").textContent = "Le menu des inscriptions ne peut pas être lu pour l’instant : réessayez dans un moment."; return; }
  for (const r of rubriques) {
    const nom = REGISTRES[cle(r.nom)] || "", vivante = ok.has(nom), form = nom === "Formulaires";
    if (nom && !vivante && !(form && ok.size)) continue;   // une carte n'existe que si elle concerne la personne
    const lien = form ? "rubrique.html?r=Formulaires" : vivante ? "registre.html?f=" + encodeURIComponent(nom) : r.dyn ? "rubrique.html?r=" + encodeURIComponent(r.nom) : "";
    const carte = document.createElement(lien ? "a" : "div"); carte.className = "dash-card" + (lien ? "" : " a-venir");
    if (lien) carte.href = lien;
    const lib = document.createElement("span"); lib.className = "tile-label";
    lib.append(Object.assign(document.createElement("strong"), { textContent: r.nom }), Object.assign(document.createElement("span"), { className: "desc", textContent: form ? "Liens des formulaires" : vivante ? portee : lien ? "Ouvrir" : "Bientôt disponible" }));
    carte.append(lib); zone.append(carte); Hub.fondCarte(carte, r.image);
  }
})();
