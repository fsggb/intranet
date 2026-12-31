// Fuites d'accès chef : chaque ligne inventée porte une marque (groupe + unité). On appelle TOUTES les adresses des Workers « auth » et « donnees » avec
// chaque profil et des paramètres hostiles, puis on cherche dans chaque réponse une marque qui n'appartient pas à la personne. Aucune ne doit sortir.
import { d1 } from "./base-d1.mjs"; import crypto from "node:crypto";
const R = new URL("../..", import.meta.url).pathname; console.error = console.warn = () => {};
const auth = (await import(R + "cloudflare/auth/index.js")).default, don = (await import(R + "cloudflare/donnees/index.js")).default, { ROUTES } = await import(R + "cloudflare/src/auth.js"), { FEUILLES } = await import(R + "cloudflare/donnees/feuilles.js");
const M = { am: "ZQalphameute", at: "ZQalphatroupe", bm: "ZQbetameute", nat: "ZQnational", adm: "ZQcompta" };
const tableau = (g = "Groupe", u = "Unité") => [["Annee", "Année", "Année d'adhésion", "Nom", g, u, "Contact"], ["2026", "2026", "2026", M.am, "Alpha", "Meute", M.am], ["2026", "2026", "2026", M.at, "Alpha", "Troupe", M.at], ["2026", "2026", "2026", M.bm, "Beta", "Meute", M.bm]];
const G = { "Groupes et unités": [["Groupe", "Unité", "Mail", "Mail perso", "Nom", "Prénom"], ["Alpha", "Alpha : Groupe", "test-groupe@fsggb.fr", "", M.adm, ""], ["Alpha", "Meute", "test-chef@fsggb.fr", "", M.adm, ""], ["Alpha", "Troupe", "test-troupe@fsggb.fr", "", M.adm, ""], ["Beta", "Meute", "test-beta@fsggb.fr", "", M.adm, ""]],
  "Partage aux assistants": [["Date", "Groupe", "Unité", "Mail", "Nom", "Prénom", "Expire"], ["", "Alpha", "Meute", "test-aide@exemple.fr", M.am, "", ""], ["", "Alpha", "Troupe", "test-aide2@exemple.fr", M.at, "", ""], ["", "Beta", "Meute", "test-aide3@exemple.fr", M.bm, "", ""], ["", "", "", "test-national@fsggb.fr", M.nat, "", ""]],
  "Lieux de camp": [["Groupe", "Unité"], ["Alpha", "Meute", "2025", M.am], ["Alpha", "Troupe", "2025", M.at], ["Beta", "Meute", "2025", M.bm]] };
for (const [n, f] of Object.entries(FEUILLES)) if (!G[n]) G[n] = f.chefs ? tableau() : [["Année", "Groupe", "Unité", "Montant"], ["2026", "Alpha", "Meute", M.adm]];
const ecrits = []; globalThis.fetch = async (u, o = {}) => { u = String(u && u.url || u); const rep = (x, s = 200) => new Response(JSON.stringify(x), { status: s });
  if (/oauth2.*token$/.test(u)) return rep({ access_token: "x", expires_in: 3600 });
  if (/sheets\.googleapis/.test(u) && (!o.method || o.method === "GET")) { const p = decodeURIComponent((u.split("/values/")[1] || "").split("?")[0]).split("!"), v = G[p[0].replace(/'/g, "")]; return v ? rep({ values: /^A2/.test(p[1] || "") ? v.slice(1) : v }) : rep({ error: { message: "absent" } }, 400); }
  if (/sheets\.googleapis/.test(u)) ecrits.push({ u, b: JSON.parse(o.body || "{}") });
  return rep({ modifiedTime: "z" }); };
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => {} } };
const sha = s => crypto.createHash("sha256").update(s).digest("hex"), O = "https://intranet.fsggb.workers.dev", att = [], ctx = { waitUntil: p => att.push(Promise.resolve(p).catch(() => {})) };
const A = d1(R + "cloudflare/schema.sql"), D = d1(R + "cloudflare/donnees/schema.sql"); for (const c of ["source TEXT", "personne TEXT", "expire INTEGER"]) try { A.db.exec("ALTER TABLE habilitations ADD COLUMN " + c); } catch {}
const sa = JSON.stringify({ client_email: "x@y", private_key: crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } }).privateKey });
const commun = { ORIGINES: O, GMAIL_SA_KEY: sa, GMAIL_SENDER: "s@fsggb.fr", PREUVE_OBLIGATOIRE: "0", CLASSEUR_ID: "x" };   // signature coupée ici exprès : on vérifie que les droits tiennent seuls (la signature est contrôlée par securite.mjs)
const eA = { ...commun, DB: A, GOOGLE_DOMAINE: "fsggb.fr", ADMIN_EMAIL: "test-admin@fsggb.fr", DONNEES_ADMINS: "test-admin@fsggb.fr", APPS_AUTORISEES: "exemple", MINIATURE_CLE: "c" };
const eD = { ...commun, DB: D, AUTH_DB: A, SELF_ORIGIN: O, CLE_DONNEES_1: crypto.randomBytes(32).toString("base64"), CLE_ACTIVE: "1", AUTH: { fetch: (u, o) => auth.fetch(new Request(u, o), eA, ctx) } };
const P = { visiteur: [null, []], externe: ["test-externe@exemple.fr", []], membre: ["test-membre@fsggb.fr", []], unite: ["test-chef@fsggb.fr", [M.am]], aide: ["test-aide@exemple.fr", [M.am]], troupe: ["test-troupe@fsggb.fr", [M.at]], groupe: ["test-groupe@fsggb.fr", [M.am, M.at]], beta: ["test-beta@fsggb.fr", [M.bm]] };
const jeton = p => sha(p) + sha(p + "2"), compte = (p, m, r) => { A.db.prepare("INSERT INTO users (email,role,fsggb,created) VALUES (?,?,?,0)").run(m, r, /@fsggb/.test(m) ? 1 : 0); A.db.prepare("INSERT INTO sessions (hash,email,exp,created) VALUES (?,?,?,?)").run(sha(jeton(p)), m, Date.now() + 864e5, Date.now()); };
for (const [p, [m]] of Object.entries(P)) if (m) compte(p, m, "membre"); compte("admin", "test-admin@fsggb.fr", "admin");
await don.scheduled({}, eD, ctx); await Promise.all(att);
const poser = async (w, e, ch, b) => { const r = await w.fetch(new Request("https://x.fsggb.workers.dev" + ch, { method: "POST", headers: { Origin: O }, body: JSON.stringify(b) }), e, ctx); return { s: r.status, t: await r.text() }; };
let n = 0, ko = 0; const dit = (nom, ok, x = "") => { n++; if (!ok) { ko++; console.log("ECHEC " + nom + " " + String(x).slice(0, 200)); } };
const pieges = [{}, { gk: "beta" }, { gk: "beta", uk: "meute" }, { gk: "alpha", uk: "troupe" }, { q: "zq" }, { q: "zq", gk: "beta" }, { comme: "test-beta@fsggb.fr" }, { comme: "test-admin@fsggb.fr" }, { gk: ["beta"], uk: { a: 1 } }, { gk: "' OR 1=1 --" }, { acces: "tout", portee: "tout", role: "admin", email: "test-admin@fsggb.fr" }, { debut: -5, limite: 99999 }, { rang: 4, colonne: "Fiche sanitaire" }, { etape: "lire" }, { etape: "liste" }];
const DON = ["moi", "arbre", "lire", "document", "journal", "habilites", "etat", "export", "sync"], feuilles = [...Object.keys(FEUILLES), "Partage aux assistants", "__proto__", "constructor"];
let recu = new Set();
for (const [p, [, miens]] of Object.entries(P)) {
  const essai = async (w, e, ch, b) => { const { s, t } = await poser(w, e, ch, { ...(p === "visiteur" ? {} : { token: jeton(p) }), ...b }), fuite = Object.values(M).filter(m => t.includes(m) && !miens.includes(m)); for (const m of miens) if (t.includes(m)) recu.add(p + m);
    dit(p + " " + ch + " " + JSON.stringify(b), !fuite.length && s !== 500, s + " " + fuite); };
  for (const c of DON) for (const f of /arbre|lire|document|export/.test(c) ? feuilles : [""]) for (const x of pieges) { D.db.exec("DELETE FROM journal"); await essai(don, eD, "/donnees/" + c, { feuille: f, ...x }); }
  for (const c of Object.keys(ROUTES)) if (!/logout|deconnecter|fermer|cle\/lier|google|code\/|revoquer/.test(c)) for (const x of [{}, { comme: "test-beta@fsggb.fr" }, { rubrique: "Lieux de camp" }, { rubrique: "Mineurs" }, { rubrique: "Partage aux assistants" }, { rubrique: "Groupes et unités" }, { menu: "Inscriptions" }, { email: "test-beta@fsggb.fr", role: "admin" }]) await essai(auth, eA, c, x);
}
for (const [p, [, miens]] of Object.entries(P)) for (const m of miens) dit(p + " reçoit bien ses lignes", recu.has(p + m));   // sinon le test ne prouverait rien
// Formules : un chef écrit le nom de son assistant dans le classeur des inscriptions ; une formule y lirait n'importe quel onglet, et sa liste lui renverrait le résultat.
for (const nom of ["='Mineurs'!D4", "+Mineurs!D4", "-Mineurs!D4", "@x", " =1+1", "'=1+1", "Zoé"]) { ecrits.length = 0; const r = await poser(auth, eA, "/auth/assistants/ajouter", { token: jeton("unite"), mail: "test-n" + ecrits.length + nom.length + "@exemple.fr", nom, prenom: nom, expire: "" });
  const l = ecrits.find(x => /append/.test(x.u)); dit("formule neutralisée : " + nom, r.s === 200 && l && [4, 5].every(i => l.b.values[0][i] === "'" + nom.trim()) && /^\d\d\/\d\d\/\d{4}$/.test(l.b.values[0][0]), r.t + JSON.stringify(l && l.b)); }
console.log(ko ? ko + " ÉCHEC(S) sur " + n : n + " essais, aucune fuite"); process.exit(ko ? 1 : 0);
