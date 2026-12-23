// Grille des applications : modèle (sections + applications) construit à partir de la feuille « Outils », sécurité des adresses et des logos.
(() => {
  "use strict";
  const slug = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "x";
  const safeUrl = u => typeof u === "string" && (/^https:\/\/[^\s"'<>\\]{3,1500}$/.test(u) || /^[A-Za-z0-9][\w.\-\/]{0,120}(\?[\w=&%.\-]{0,160})?$/.test(u));
  const safeIcon = i => typeof i === "string" && (/^https:\/\/[^\s"'<>\\]{3,300}$/.test(i) || /^(assets\/(icons|images|badges)|images)\/[\w.\-]{1,80}$/.test(i) || /^\/img\/images(\/[\w%.\-!~*'()]{1,200}){1,4}$/i.test(i) || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]{20,200000}$/.test(i));
  // Rôle minimum pour voir l'application (en plus de « protege », qui ne demande qu'un compte @fsggb.fr quelconque) :
  // "" = personne de particulier exigé, sinon un rôle de Hub.ROLE_ORDER (vérifié par Hub.can).
  const safeRole = r => !r || (!!window.Hub && window.Hub.ROLE_ORDER.includes(r));

  // La feuille « Outils » du classeur est la SEULE source de la grille : applications, sections, ordre, rangées, images, visibilité.
  // Aucune liste de secours dans le code : tant que la feuille n'a pas répondu une première fois, il n'y a rien à montrer.
  // Sur l'intranet, les applications hébergées sur GitHub Pages sont servies par le même site (même connexion, même panneau ChatGDB).
  const RELAYEES = /^https:\/\/fsggb\.github\.io\/(ScoutMap|CathIA|SoLeadWorks|ScoutDraft|ScoutCAD|ChatGDB)(\/|$)/;
  const surIntranet = () => !!window.SCOUTHUB_INTRANET && location.hostname === window.SCOUTHUB_INTRANET;
  const reecrire = u => Hub.adresseOutil(u);
  function modelePilote(outils, layout) {
    const secs = (layout.sections || []).slice().sort((a, b) => (a.ordre || 0) - (b.ordre || 0)).map(x => ({ id: x.id, titre: x.titre, haut: false, ligne: x.ligne || "r-" + x.id, ordre: x.ordre }));
    const img = t => t.image && /^assets\//.test(t.image) && safeIcon(t.image) ? t.image : Hub.urlImage(t.image) || ((t.image && /^https:\/\//i.test(t.image) && safeIcon(t.image)) ? t.image : "assets/fsggb.png");
    const rang = id => { const i = secs.findIndex(x => x.id === id); return i < 0 ? 999 : i; };
    const apps = outils.filter(t => safeUrl(t.lien)).map(t => ({ id: slug(t.nom), section: secs.some(x => x.id === t.section) ? t.section : (secs[0] || {}).id, nom: String(t.nom).slice(0, 40), desc: String(t.desc || "").slice(0, 140), url: reecrire(t.lien), icone: img(t), crop: !!t.crop, featured: !!t.featured, fede: !!t.fede, fsspx: !!t.fsspx, vignette: String(t.vignette || ""), visibilite: String(t.visibilite || ""), defaut: !!t.defaut, masque: !!t.masque, protege: false, role: "", local: !!t.local || (surIntranet() && RELAYEES.test(t.lien)), admin: false, sso: "", dyn: true, cle: t.cle, ordre: t.ordre }))
      .sort((a, b) => rang(a.section) - rang(b.section) || (a.ordre || 0) - (b.ordre || 0));
    return { v: 1, sections: secs, apps, pilote: true };
  }
  function valid(m) { return m && Array.isArray(m.sections) && Array.isArray(m.apps) && m.apps.every(a => a && safeUrl(a.url) && safeIcon(a.icone) && typeof a.nom === "string" && safeRole(a.role)); }
  // Dernière vue reçue de la feuille par CETTE personne (ou par un visiteur sans compte) : affichage immédiat, sans attendre le serveur.
  const VUE = "scouthub.portail.vue", moi = () => (Hub.cachedUser() || {}).email || "visiteur";
  const vueCachee = () => { try { if (Hub.simule()) return null; const c = JSON.parse(localStorage.getItem(VUE) || "null"); return c && c.m && c.m.pilote && c.e === moi() && valid(c.m) ? c.m : null; } catch { return null; } };
  const VIDE = { v: 1, sections: [], apps: [] };
  const P = window.Portail = {
    slug, safeUrl, safeIcon, safeRole, valid, isAdmin: false, model: null, erreur: "",
    current() { return P.model || (P.model = vueCachee()) || VIDE; },
    connu: () => P.current() !== VIDE,
    // Relit la feuille ; appelle onChange(modèle) si ce qui est affiché doit changer.
    async refresh(onChange) {
      P.erreur = "";
      try {
        const ro = await Hub.call("outils");
        const admin = !Hub.simule() && !!Hub.token && Hub.normRole((Hub.user || Hub.cachedUser() || {}).role) === "admin";   // en simulation : jamais les droits de l'administrateur
        const m = modelePilote(ro.outils || [], ro.layout || { sections: [] });
        if (admin) {   // anciennes fiches ajoutées à la main, absentes de la feuille : montrées au seul administrateur, signalées, pour qu'il les reporte ou les supprime
          const re = await Hub.call("entrees", { section: "outils" }).catch(() => null);
          (re && re.entrees || []).forEach(e => {
            if (!safeUrl(e.url) || m.apps.some(x => x.url === e.url)) return;
            m.apps.push({ id: "entree-" + e.id, section: (m.sections[0] || {}).id, nom: String(e.nom).slice(0, 40), desc: String(e.description || "").slice(0, 140), url: e.url, icone: Hub.urlImage(e.image) || (safeIcon(e.image) ? e.image : "assets/fsggb.png"), crop: false, featured: false, masque: false, local: false, dyn: true, horsFeuille: true, entree: { id: e.id, audience: e.audience || [] }, ordre: 999 });
          });
        }
        const change = JSON.stringify(m) !== JSON.stringify(P.model) || admin !== P.isAdmin;
        P.model = m; P.isAdmin = admin;
        if (!Hub.simule()) { try { localStorage.setItem(VUE, JSON.stringify({ e: moi(), m })); } catch {} }
        if (change && onChange) onChange(m);
      } catch (e) { P.erreur = (e && e.message) || "Serveur injoignable."; /* hors ligne ou serveur indisponible : on garde la dernière vue connue */ }
    }
  };
})();
