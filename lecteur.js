// Lecteur de PDF du portail : le même sur ordinateur, tablette et téléphone. Il ne dépend pas du lecteur du navigateur (absent sur Android, limité à la
// première page sur iPhone, parfois bloqué ailleurs). Moteur : PDF.js de Mozilla (assets/pdfjs, licence Apache 2.0), chargé seulement à l'ouverture d'un document.
// Lecteur.ouvrir(cible, octets, { titre }) : cible = élément vide, octets = ArrayBuffer du PDF. Rejette si le fichier n'est pas un PDF lisible.
(() => {
  "use strict";
  const el = (t, p, ...k) => { const n = Object.assign(document.createElement(t), p || {}); n.append(...k); return n; };
  const VERSION = "4.10.38", BASE = new URL("assets/pdfjs/", document.currentScript.src).href;
  let moteur = null;
  const charger = () => moteur || (moteur = import(BASE + "pdf.min.mjs?v=" + VERSION).then(m => { m.GlobalWorkerOptions.workerSrc = BASE + "pdf.worker.min.mjs?v=" + VERSION; return m; }).catch(e => { moteur = null; throw e; }));

  async function ouvrir(cible, octets, { titre = "Document" } = {}) {
    const pdfjs = await charger(), copie = new Blob([octets], { type: "application/pdf" });
    const pdf = await pdfjs.getDocument({ data: octets, isEvalSupported: false, useSystemFonts: true }).promise;
    const numero = el("input", { type: "text", inputMode: "numeric", value: "1", ariaLabel: "Page affichée" }), total = el("span", { textContent: "/ " + pdf.numPages });
    const bouton = (t, nom, agir) => el("button", { type: "button", textContent: t, title: nom, ariaLabel: nom, onclick: agir });
    const barre = el("div", { className: "lec-barre", role: "toolbar", ariaLabel: "Lecture du document" }), zone = el("div", { className: "lec-zone", tabIndex: 0 });
    cible.append(barre, zone);

    const premiere = (await pdf.getPage(1)).getViewport({ scale: 1 });
    const pages = Array.from({ length: pdf.numPages }, (_, i) => ({ n: i + 1, boite: el("div", { className: "lec-page", role: "img", ariaLabel: "Page " + (i + 1) }), l: premiere.width, h: premiere.height, rendu: 0, tache: null }));
    pages.forEach(p => zone.append(p.boite));
    let zoom = 1, courante = 1, fini = false;
    const largeur = () => Math.max(200, Math.min(zone.clientWidth - (zone.clientWidth > 700 ? 48 : 12), 960)) * zoom;
    const dimensionner = p => { const l = largeur(); p.boite.style.width = l + "px"; p.boite.style.height = l * p.h / p.l + "px"; };
    const vider = p => { if (p.tache) { p.tache.cancel(); p.tache = null; } p.rendu = 0; p.boite.textContent = ""; };
    async function dessiner(p) {
      const l = Math.round(largeur()); if (p.rendu === l || fini) return; p.rendu = l;
      const page = await pdf.getPage(p.n), u = page.getViewport({ scale: 1 }); if (p.rendu !== l) return;
      if (p.l !== u.width || p.h !== u.height) { p.l = u.width; p.h = u.height; dimensionner(p); }
      const vue = page.getViewport({ scale: l / u.width });
      // Netteté de l'écran, sans dépasser ce qu'un téléphone modeste accepte (12 millions de points par page).
      const net = Math.min(devicePixelRatio || 1, 2.5, Math.sqrt(12e6 / (vue.width * vue.height)));
      const toile = el("canvas", { width: Math.floor(vue.width * net), height: Math.floor(vue.height * net) }), texte = el("div", { className: "lec-texte" });
      texte.style.setProperty("--scale-factor", vue.scale);
      const tache = p.tache = page.render({ canvasContext: toile.getContext("2d"), viewport: vue, transform: [net, 0, 0, net, 0, 0] });
      try { await tache.promise; } catch { if (p.tache === tache) p.rendu = 0; return; }
      if (p.tache !== tache) return; p.tache = null; p.boite.replaceChildren(toile, texte);
      new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: texte, viewport: vue }).render().catch(() => {});   // texte sélectionnable
      for (const a of await page.getAnnotations().catch(() => [])) if (a.subtype === "Link" && /^https?:/.test(a.url || "")) {
        const [x1, y1, x2, y2] = vue.convertToViewportRectangle(a.rect), lien = el("a", { href: a.url, target: "_blank", rel: "noopener noreferrer", title: a.url, className: "lec-lien" });
        Object.assign(lien.style, { left: Math.min(x1, x2) + "px", top: Math.min(y1, y2) + "px", width: Math.abs(x2 - x1) + "px", height: Math.abs(y2 - y1) + "px" }); texte.after(lien);
      }
    }
    // Seules les pages proches de l'écran sont dessinées ; les autres sont vidées (mémoire).
    const visibles = new Set();
    const guet = new IntersectionObserver(l => { for (const e of l) { const p = pages[+e.target.dataset.i]; if (e.isIntersecting) { visibles.add(p); dessiner(p).catch(() => {}); } else { visibles.delete(p); vider(p); } } }, { root: zone, rootMargin: "120% 0px" });
    pages.forEach((p, i) => { p.boite.dataset.i = i; dimensionner(p); guet.observe(p.boite); });
    const repere = () => { const milieu = zone.scrollTop + zone.clientHeight / 3; let n = 1; for (const p of pages) { if (p.boite.offsetTop <= milieu) n = p.n; else break; } courante = n; if (document.activeElement !== numero) numero.value = n; };
    zone.addEventListener("scroll", repere, { passive: true });
    const aller = n => { const p = pages[Math.max(1, Math.min(pages.length, n)) - 1]; zone.scrollTop = p.boite.offsetTop - 8; };
    const redessiner = () => { const p = pages[courante - 1], part = (zone.scrollTop - p.boite.offsetTop) / (p.boite.offsetHeight || 1); pages.forEach(dimensionner); zone.scrollTop = p.boite.offsetTop + part * p.boite.offsetHeight; visibles.forEach(x => { if (x.tache) { x.tache.cancel(); x.tache = null; } dessiner(x).catch(() => {}); }); };
    const zoomer = f => { zoom = Math.max(0.5, Math.min(4, zoom * f)); redessiner(); };
    numero.onchange = () => { const n = parseInt(numero.value, 10); if (n) aller(n); numero.blur(); repere(); }; numero.onfocus = () => numero.select();
    let minuterie = 0, derniere = zone.clientWidth;
    new ResizeObserver(() => { if (Math.abs(zone.clientWidth - derniere) < 2) return; derniere = zone.clientWidth; clearTimeout(minuterie); minuterie = setTimeout(redessiner, 150); }).observe(zone);
    zone.addEventListener("wheel", e => { if (e.ctrlKey) { e.preventDefault(); zoomer(e.deltaY < 0 ? 1.1 : 1 / 1.1); } }, { passive: false });
    const enregistrer = () => { const a = el("a", { href: URL.createObjectURL(copie), download: titre.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 120) + ".pdf" }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
    barre.append(el("label", { className: "lec-num" }, numero, total), bouton("−", "Réduire", () => zoomer(1 / 1.25)), bouton("+", "Agrandir", () => zoomer(1.25)), el("span", { className: "lec-vide" }), bouton("Télécharger", "Télécharger le document", enregistrer));
    addEventListener("pagehide", e => { if (!e.persisted) { fini = true; pdf.destroy(); } });
    zone.focus({ preventScroll: true });
    return { pages: pdf.numPages, aller };
  }
  window.Lecteur = { ouvrir };
})();
