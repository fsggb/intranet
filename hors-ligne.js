// Mode hors ligne : copie chiffrée des données lues, téléchargement du portail, des applications et (sur demande) des inscriptions.
// Mise à jour toute seule dès qu'il y a du réseau. Tout est effacé à la déconnexion, et au bout de 14 jours sans mise à jour.
// Chiffrement AES-GCM ; la clé reste dans le navigateur et n'est pas exportable. Jamais copiés : les documents scannés (fiches sanitaires…).
(() => {
  "use strict";
  if (!window.Hub || !window.indexedDB || !window.crypto || !crypto.subtle) return;
  const BASE = "scouthub-hors-ligne", DUREE = 14 * 864e5, MAJ = 6 * 36e5, REGLAGES = "scouthub.horsligne", MAX_LIGNES = 3000;
  const RACINE = new URL(".", document.currentScript.src), PORTAIL = "scouthub-portail-v1", APP = "scouthub-app-";
  const PAGES = ["index", "outils", "documentation", "inscriptions", "registre", "rubrique", "document", "aide", "guide", "compte", "partage"].map(p => p + ".html");
  const APPS = ["Word", "Excel", "PowerPoint", "PDF", "Photoshop", "Premiere", "Illustrator", "InDesign", "Lightroom", "Figma", "SubstancePainter", "AfterEffects", "ProTools"];
  const LISIBLES = new Set(["outils", "entrees", "menu", "rubrique", "textes", "assistants"]);
  const moi = () => (Hub.cachedUser() || {}).email || "", simule = () => !!Hub.simule();
  const reglages = () => { try { return JSON.parse(localStorage.getItem(REGLAGES) || "{}"); } catch { return {}; } };
  const regler = o => { try { localStorage.setItem(REGLAGES, JSON.stringify({ ...reglages(), ...o })); } catch {} };

  // Lecture qui contourne toujours le service worker et ses copies (voir sw.js).
  const direct = u => { const x = new URL(u, RACINE); x.searchParams.set("_direct", "1"); return fetch(x.href, { credentials: "same-origin", cache: "no-store" }); };

  // ---------- coffre chiffré ----------
  let ouverture = null;
  const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const base = () => ouverture || (ouverture = new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("cles"); r.result.createObjectStore("donnees"); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); ouverture = null; }; ok(r.result); }; r.onerror = () => { ouverture = null; ko(r.error); };
  }));
  const magasin = async (nom, mode) => (await base()).transaction(nom, mode || "readonly").objectStore(nom);
  let cleEnCours = null;
  const cle = () => cleEnCours || (cleEnCours = (async () => {
    const k = await req((await magasin("cles")).get("k")); if (k) return k;
    const n = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    try { await req((await magasin("cles", "readwrite")).add(n, "k")); return n; } catch { return req((await magasin("cles")).get("k")); }   // un autre onglet l'a créée entre-temps
  })().catch(e => { cleEnCours = null; throw e; }));
  async function ecrire(id, valeur) {
    const m = moi(); if (!m || simule()) return;
    const iv = crypto.getRandomValues(new Uint8Array(12)), ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cle(), new TextEncoder().encode(JSON.stringify(valeur)));
    if (moi() !== m) return;   // déconnexion pendant le chiffrement
    await req((await magasin("donnees", "readwrite")).put({ t: Date.now(), iv, ct }, m + "|" + id));
  }
  async function lire(id) {
    const m = moi(); if (!m || simule()) return null;
    try {
      const l = await req((await magasin("donnees")).get(m + "|" + id)); if (!l) return null;
      if (Date.now() - l.t > DUREE) { await req((await magasin("donnees", "readwrite")).delete(m + "|" + id)); return null; }
      return { t: l.t, v: JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: l.iv }, await cle(), l.ct))) };
    } catch { return null; }
  }
  async function supprimer(prefixe) {
    const m = moi() + "|" + prefixe, s = await magasin("donnees", "readwrite");
    for (const k of await req(s.getAllKeys())) if (String(k).startsWith(m)) s.delete(k);
  }
  // Déconnexion : données, clé et images. Les applications téléchargées (aucune donnée personnelle) restent.
  async function effacer() {
    cleEnCours = null; try { localStorage.removeItem(REGLAGES); } catch {}
    const b = ouverture; ouverture = null; if (b) { try { (await b).close(); } catch {} }
    await Promise.all([new Promise(ok => { const r = indexedDB.deleteDatabase(BASE); r.onsuccess = r.onerror = r.onblocked = ok; }), window.caches ? caches.delete("scouthub-images-v1") : 0]).catch(() => {});
  }

  // À chaque ouverture : ce qui a plus de 14 jours est effacé, même si personne ne le relit. (« l » : { t, iv, ct })
  async function perimes() {
    if (!(await indexedDB.databases?.().catch(() => []) || []).some(b => b.name === BASE)) return;
    const s = await magasin("donnees", "readwrite");
    s.openCursor().onsuccess = e => { const c = e.target.result; if (!c) return; if (Date.now() - (c.value && c.value.t || 0) > DUREE) c.delete(); c.continue(); };
  }
  setTimeout(() => perimes().catch(() => {}), 3000);

  // ---------- bandeau ----------
  let bandeau = null, plusVieille = 0;
  const quand = t => new Date(t).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  function montrer(texte, bouton) {
    if (!document.body) return addEventListener("DOMContentLoaded", () => montrer(texte, bouton), { once: true });
    if (window.top !== window.self) return;
    if (!bandeau) { bandeau = document.createElement("div"); bandeau.className = "hl-bandeau"; bandeau.setAttribute("role", "status"); document.body.append(bandeau); }
    bandeau.textContent = ""; bandeau.append(Object.assign(document.createElement("span"), { textContent: texte }));
    if (bouton) bandeau.append(Object.assign(document.createElement("button"), { type: "button", textContent: "Actualiser", onclick: () => location.reload() }));
  }
  function signaler(t) { plusVieille = plusVieille ? Math.min(plusVieille, t) : t; montrer("Hors ligne : informations du " + quand(plusVieille)); }

  // ---------- lectures du portail ----------
  const idLecture = (action, data) => { const { token, humain, ...d } = data || {}; return "lecture|" + action + "|" + JSON.stringify(d); };
  // Attend le réseau ; s'il échoue ou traîne plus de 6 s et qu'une copie existe, rend la copie. « appel » lève une erreur { reseau: true } en cas de panne.
  async function course(action, data, appel) {
    if (!LISIBLES.has(action) || simule() || !moi()) return appel();
    const id = idLecture(action, data);
    const copie = async () => { const c = await lire(id); if (c) signaler(c.t); return c && c.v; };
    const reseau = appel().then(o => { ecrire(id, o).catch(() => {}); return o; });
    let minuteur; const lent = new Promise(ok => { minuteur = setTimeout(async () => { const c = await lire(id); if (c) ok(c); }, 6000); });
    try { const r = await Promise.race([reseau, lent.then(c => ({ lente: c }))]); if (r && r.lente) { signaler(r.lente.t); reseau.catch(() => {}); return r.lente.v; } return r; }
    catch (e) { if (e && e.reseau) { const v = await copie(); if (v) return v; } throw e; }
    finally { clearTimeout(minuteur); }
  }

  // ---------- inscriptions (seulement si la personne l'a demandé) ----------
  async function donnees(chemin, corps) {
    const r = await Hub.demanderDonnees(chemin, corps);
    const o = await r.json(); if (!o.ok) throw Object.assign(new Error(o.error && o.error.message || "Erreur."), { statut: r.status }); return o;
  }
  async function telechargerInscriptions(avance) {
    if (!window.SCOUTHUB_DONNEES_API || simule()) throw new Error("Indisponible pendant une simulation.");
    const m = await donnees("/donnees/moi", {}), prises = []; let total = 0;
    for (const f of m.feuilles) {
      const a = await donnees("/donnees/arbre", { feuille: f.nom }), ans = [...new Set(a.arbre.map(x => x.an))].sort().reverse(), lignes = [], gardees = [];
      const code = new Map(a.arbre.map(x => [(x.g || "") + "\n" + (x.u || ""), x]));
      if (ans.length > 1 && ans.includes("")) ans.splice(ans.indexOf(""), 1);   // lignes sans année mêlées à d'autres : le serveur ne sait pas les isoler, elles restent en ligne
      const annees = ans.length; for (const an of ans) {   // de l'année la plus récente à la plus ancienne ; la première est toujours prise en entier
        const n = a.arbre.filter(x => x.an === an).reduce((t, x) => t + x.n, 0);
        if (gardees.length && lignes.length + n > MAX_LIGNES) break;
        for (let debut = 0, max = 1; debut < max; debut += 100) {
          const o = await donnees("/donnees/lire", { feuille: f.nom, an, debut, limite: 100 }); max = o.total;
          for (const l of o.lignes) { const x = code.get((l["Groupe"] || "") + "\n" + (l["Unité"] || "")) || {}; lignes.push({ an, gk: x.gk || "", uk: x.uk || "", l }); }
          total += o.lignes.length; if (avance) avance(f.titre + " : " + lignes.length + " fiches");
          if (!o.lignes.length) break;
        }
        gardees.push(an);
      }
      await ecrire("registre|" + f.nom, { arbre: { ...a, arbre: a.arbre.filter(x => gardees.includes(x.an)) }, lignes, partiel: gardees.length < annees || a.arbre.some(x => !gardees.includes(x.an)) }); prises.push(f.nom);
    }
    await ecrire("registre-moi", m);   // en dernier : sa présence veut dire « copie complète »
    regler({ inscriptions: true, tInscriptions: Date.now(), nInscriptions: total });
    return total;
  }
  const PAS_LA = () => Object.assign(new Error("Hors ligne : ces fiches ne sont pas sur cet appareil. Avec du réseau, téléchargez-les dans Mon compte, onglet Hors ligne."), { reseau: true });
  // Mêmes réponses que le serveur (cloudflare/donnees/index.js), calculées sur la copie de l'appareil.
  async function registre(chemin, corps = {}) {
    if (simule()) throw Hub.panneReseau();
    const m = await lire("registre-moi"); if (!m) throw PAS_LA();
    if (chemin === "/donnees/moi") { signaler(m.t); return m.v; }
    const c = await lire("registre|" + corps.feuille); if (!c) throw PAS_LA();
    signaler(c.t); if (chemin === "/donnees/arbre") return c.v.arbre;
    if (chemin !== "/donnees/lire") throw Hub.panneReseau();
    const q = String(corps.q || "").trim().toLowerCase(), debut = +corps.debut || 0;
    const l = c.v.lignes.filter(x => (!corps.an || x.an === corps.an) && (!corps.gk || x.gk === corps.gk) && (!corps.uk || x.uk === corps.uk) && (!q || Object.values(x.l).some(v => String(v).toLowerCase().includes(q))));
    return { ok: true, feuille: corps.feuille, debut, total: l.length, tronque: false, lignes: l.slice(debut, debut + (+corps.limite || 100)).map(x => x.l) };
  }
  async function oublierInscriptions() { await supprimer("registre"); regler({ inscriptions: false, tInscriptions: 0, nInscriptions: 0 }); }

  // ---------- portail (pages, scripts, lectures courantes) ----------
  async function telechargerPortail() {
    const c = await caches.open(PORTAIL), vus = new Set(), images = new Set();
    const prendre = async rel => {
      const u = new URL(rel, RACINE), cleU = u.origin + u.pathname; if (vus.has(cleU) || u.origin !== location.origin) return ""; vus.add(cleU);
      const r = await direct(u.href); if (!r.ok || r.redirected) throw new Error("Session expirée : reconnectez-vous.");
      const t = r.clone(); await c.put(cleU, r); return /\.html$/.test(u.pathname) ? t.text() : "";
    };
    const pages = await Promise.all(PAGES.map(prendre)), refs = new Set(["manifest.webmanifest"]);
    pages.forEach(h => { for (const m of h.matchAll(/(?:src|href)="([\w-]+\.(?:js|css)(?:\?[^"]*)?)"/g)) refs.add(m[1]); for (const m of h.matchAll(/(?:src|href)="(assets\/[\w\/.-]+)"/g)) images.add(m[1]); });
    await Promise.all([...refs].map(prendre));
    // Lectures : Hub.call les range lui-même dans le coffre
    const essai = (a, d) => Hub.call(a, d).catch(() => null);
    const [outils, , , ...menus] = await Promise.all([essai("outils"), essai("textes"), essai("entrees", { section: "outils" }), ...["Accueil", "Documentation", "Inscriptions"].map(menu => essai("menu", { menu }))]);
    await essai("entrees", { section: "documentation" });
    const doc = menus[1];
    for (const r of (doc && doc.rubriques || [])) if (r.dyn) await essai("rubrique", { rubrique: r.nom });
    (outils && outils.outils || []).forEach(o => images.add(/^assets\//.test(o.image) ? o.image : Hub.urlImage(o.image)));
    menus.forEach(m => (m && m.rubriques || []).forEach(r => images.add(Hub.urlImage(r.image))));
    const ci = await caches.open("scouthub-images-v1");
    await Promise.all([...images].filter(Boolean).map(async i => { try { if (/^\/img\//.test(i) && !Hub.surIntranet()) { await Hub.imageDistante(i); return; } const u = new URL(i, RACINE); if (u.origin !== location.origin || await ci.match(u.origin + u.pathname)) return; const r = await fetch(new URL(Hub.tailleImage(i), RACINE).href); if (r.ok && !r.redirected) await ci.put(u.origin + u.pathname, r); } catch {} }));
    regler({ tPortail: Date.now() });
  }

  // ---------- applications (Word, Excel…) ----------
  const listeApp = async nom => { const r = await direct(nom + "/_fichiers.json"); if (!r.ok || r.redirected) throw new Error("Téléchargement indisponible pour le moment."); return r.json(); };
  const cachesApp = async nom => (await caches.keys()).filter(k => k.startsWith(APP + nom + "@"));
  async function appPresente(nom) { for (const k of await cachesApp(nom)) { const m = await (await caches.open(k)).match(RACINE.href + nom + "/_complet"); if (m) return { ...(await m.json()), cache: k }; } return null; }
  async function telechargerApp(nom, avance) {
    if (!APPS.includes(nom)) throw new Error("Application inconnue.");
    const l = await listeApp(nom), k = APP + nom + "@" + l.version, deja = await appPresente(nom);
    if (deja && deja.cache === k) return deja;
    const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    if (est && est.quota && est.quota - est.usage < l.taille * 1.1) throw new Error("Pas assez de place sur cet appareil.");
    const c = await caches.open(k); let recu = 0;
    for (const [f, taille] of l.fichiers) {
      const u = new URL(nom + "/" + f.split("/").map(encodeURIComponent).join("/"), RACINE);
      if (await c.match(u.href)) { recu += taille; continue; }   // reprise d'un téléchargement interrompu
      const r = await direct(u.href); if (!r.ok || r.redirected || !r.body) throw new Error("Téléchargement interrompu : réessayez.");
      const avant = recu; let n = 0;
      const suivi = new TransformStream({ transform(m, s) { n += m.byteLength; recu = avant + Math.min(n, taille); if (avance) avance(recu / l.taille); s.enqueue(m); } });
      const h = new Headers(r.headers); h.delete("content-encoding"); h.delete("content-length");
      try { await c.put(u.href, new Response(r.body.pipeThrough(suivi), { status: 200, headers: h })); } catch { throw new Error("Téléchargement interrompu : réessayez."); }
      if (n !== taille) { await c.delete(u.href); throw new Error("Téléchargement incomplet : réessayez."); }
      recu = avant + taille;
    }
    const info = { version: l.version, taille: l.taille, t: Date.now() };
    await c.put(RACINE.href + nom + "/_complet", new Response(JSON.stringify(info), { headers: { "content-type": "application/json" } }));
    for (const v of await cachesApp(nom)) if (v !== k) await caches.delete(v);
    return info;
  }
  const retirerApp = async nom => { for (const k of await cachesApp(nom)) await caches.delete(k); };

  // ---------- mise à jour automatique ----------
  let enCours = null;
  const economie = () => { const c = navigator.connection; return !!(c && (c.saveData || c.type === "cellular")); };   // gros fichiers : jamais sur le forfait mobile
  function actualiser(force) {
    if (enCours) return enCours;
    if (!Hub.token || !moi() || simule() || navigator.onLine === false || !window.caches || window.top !== window.self) return Promise.resolve();
    return enCours = (async () => {
      const r = reglages(), vieux = t => force || Date.now() - (t || 0) > MAJ;
      if (vieux(r.tPortail)) await telechargerPortail();
      if (r.inscriptions && vieux(r.tInscriptions)) try { await telechargerInscriptions(); } catch (e) { if (e.statut === 403) await oublierInscriptions(); }   // droits retirés : la copie part aussi
      if ((force || !economie()) && vieux(r.tApps)) { for (const a of APPS) if (await appPresente(a)) await telechargerApp(a).catch(() => {}); regler({ tApps: Date.now() }); }
    })().finally(() => { enCours = null; });
  }

  let invite = null;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); invite = e; dispatchEvent(new Event("hl-invite")); });
  addEventListener("appinstalled", () => { invite = null; dispatchEvent(new Event("hl-invite")); });
  addEventListener("offline", () => montrer("Vous êtes hors ligne."));
  addEventListener("online", () => { if (bandeau) montrer("Le réseau est revenu.", true); actualiser(true).catch(() => {}); });
  if (navigator.onLine === false) montrer("Vous êtes hors ligne.");
  if (!Hub.token) effacer();
  else addEventListener("load", () => setTimeout(() => actualiser().catch(() => {}), 4000));
  if ("serviceWorker" in navigator && window.top === window.self) addEventListener("load", () => navigator.serviceWorker.register(new URL("sw.js", RACINE)).catch(() => {}));

  Hub.hl = { APPS, course, registre, effacer, actualiser, telechargerPortail, telechargerInscriptions, oublierInscriptions, telechargerApp, retirerApp, appPresente, listeApp, reglages, quand,
    get invite() { return invite; }, installee: () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true };
})();
