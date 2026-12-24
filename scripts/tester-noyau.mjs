// Vérifie noyau.js sans navigateur : session, panne du serveur, déconnexion, simulation, signature. Aucune vraie donnée, aucun réseau.
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { texteSigne } from "../cloudflare/src/noyau/appareil.js";

const source = readFileSync(new URL("../noyau.js", import.meta.url), "utf8");
let ko = 0;
const verifier = (nom, ok, vu) => { if (!ok) { ko++; console.log("ÉCHEC : " + nom, vu === undefined ? "" : JSON.stringify(vu)); } };
const zone = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } }; };
// Coffre de clés du navigateur, réduit à ce que noyau.js utilise.
function coffre() {
  const cles = new Map(), req = v => { const r = { result: v }; setTimeout(() => r.onsuccess && r.onsuccess()); return r; };
  const base = { createObjectStore() {}, close() {}, transaction: () => ({ objectStore: () => ({ get: k => req(cles.get(k)), add: (v, k) => { cles.set(k, v); return req(k); } }) }) };
  return { cles, open: () => { const r = { result: base }; setTimeout(() => { r.onupgradeneeded && r.onupgradeneeded(); r.onsuccess(); }); return r; } };
}
function page(repondre) {
  const appels = [], indexedDB = coffre();
  const w = {
    SCOUTHUB_AUTH_API: "https://auth.test", SCOUTHUB_DONNEES_API: "https://donnees.test", SCOUTHUB_CHAT_API: "https://chat.test", SCOUTHUB_INTRANET: "intranet.test",
    localStorage: zone(), sessionStorage: zone(), navigator: { onLine: true }, location: { hostname: "site.test" }, document: { currentScript: { src: "https://site.test/intranet/noyau.js?v=1" } },
    indexedDB, crypto: webcrypto, setTimeout, URL, TextEncoder, btoa,
    fetch: async (adresse, o) => { const u = new URL(adresse), corps = JSON.parse(o.body); appels.push({ hote: u.hostname, chemin: u.pathname, corps, brut: o.body }); const [statut, v] = u.pathname === "/auth/cle/lier" ? [200, { ok: true }] : repondre(u.pathname, corps, appels); return new Response(typeof v === "string" ? v : JSON.stringify(v), { status: statut }); }
  };
  w.window = w; vm.runInNewContext(source, w);
  return { N: w.Noyau, w, appels, vus: () => appels.filter(a => a.chemin !== "/auth/cle/lier"), indexedDB };
}
const rate = p => p.then(() => null, e => e);

{ // demande simple, puis panne et session finie
  let r = [200, { ok: true, user: { role: "parent" } }];
  const { N, vus } = page(() => r); N.session.ouvrir("jeton-abcdefghij"); N.garderProfil({ role: "parent" });
  verifier("jeton joint à la demande", (await N.action("me")).user.role === "parent" && vus()[0].corps.token === "jeton-abcdefghij", vus());
  verifier("lecture ordinaire non signée", !vus()[0].corps.preuve);
  for (const [nom, rep] of [["erreur 500", [500, { ok: false, error: { message: "Erreur du serveur" } }]], ["réponse illisible", [200, "<html>"]], ["erreur 502 en page", [502, "Bad gateway"]]]) {
    r = rep; const e = await rate(N.action("me")); verifier(nom + " : traitée comme une panne", e && e.reseau && !e.expiree, e);
  }
  r = [401, { ok: false, error: { message: "Session expirée : reconnectez-vous." } }];
  const e = await rate(N.action("me")); verifier("session finie reconnue", e && e.expiree && !e.reseau && e.statut === 401, e);
  r = [403, { ok: false, error: { message: "Réservé." } }];
  const f = await rate(N.action("me")); verifier("refus : ni panne, ni déconnexion", f && !f.expiree && !f.reseau && f.message === "Réservé.", f);
  verifier("la session n'est jamais fermée toute seule", N.session.jeton() === "jeton-abcdefghij" && N.profil().role === "parent");
  N.session.fermer(); verifier("déconnexion : jeton et profil oubliés", !N.session.jeton() && !N.profil());
}
{ // signature : vérifiable par le serveur, et second essai si l'horloge est fausse
  const juste = Date.now() + 9e6; let n = 0;
  const { N, vus, indexedDB } = page(() => ++n === 1 ? [403, { ok: false, error: { code: "heure", heure: juste, message: "Horloge" } }] : [200, { ok: true }]);
  N.session.ouvrir("jeton-abcdefghij"); await N.appeler("donnees", "/donnees/moi", { a: 1 });
  const [un, deux] = vus(), cle = indexedDB.cles.get("k");
  verifier("second essai avec l'heure du serveur", vus().length === 2 && Math.abs(deux.corps.preuve.t - juste) < 5000, vus().length);
  verifier("clé impossible à copier", cle.privateKey.extractable === false);
  const { preuve, ...reste } = deux.corps, texte = texteSigne(preuve.t, "/donnees/moi", JSON.stringify(reste));
  const octets = typeof texte === "string" ? new TextEncoder().encode(texte) : texte;
  verifier("signature acceptée par le calcul du serveur", await webcrypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, cle.publicKey, Buffer.from(preuve.s, "base64url"), octets));
  verifier("première demande signée aussi", !!un.corps.preuve);
}
{ // simulation : dans l'onglet seulement, lectures seulement
  const { N, w, vus } = page((c, d) => c === "/auth/profil" ? [200, { ok: true, user: { role: "chef_unite" } }] : [200, { ok: true, outils: [] }]);
  N.session.ouvrir("jeton-abcdefghij"); N.garderProfil({ role: "admin" });
  await N.simulation.entrer(" Test@Exemple.fr "); await N.action("outils"); await N.action("prefEcrire", { cle: "x" });
  const [, lecture, ecriture] = vus();
  verifier("simulation : lecture à la place de la personne", lecture.corps.comme === "test@exemple.fr");
  verifier("simulation : jamais sur une écriture", !("comme" in ecriture.corps));
  verifier("simulation : le vrai profil est intact", N.profil().role === "chef_unite" && JSON.parse(w.localStorage.getItem("scouthub.user")).role === "admin");
  N.simulation.quitter(); verifier("simulation quittée", N.profil().role === "admin");
}
console.log(ko ? ko + " échec(s)" : "Noyau du navigateur : tout est conforme");
process.exit(ko ? 1 : 0);
