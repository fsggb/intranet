// Témoin : appelle toutes les adresses du serveur d'identité pour chaque profil, sur une base et une feuille inventées, et écrit les réponses.
// Sert à vérifier qu'un remaniement du code ne change AUCUNE réponse :
//   node cloudflare/tests/temoin.mjs [dossier du dépôt] > avant.json   … remanier …   node cloudflare/tests/temoin.mjs > apres.json   puis comparer.
import { d1 } from "./base-d1.mjs"; import crypto from "node:crypto"; import { resolve } from "node:path";
const R = resolve(process.argv[2] || new URL("../..", import.meta.url).pathname);
const T0 = Date.UTC(2026, 11, 20, 12); let tic = 0; globalThis.Date = class extends Date { constructor(...a) { super(...(a.length ? a : [T0])); } static now() { return T0 + (tic += 1); } };   // « aujourd'hui » est figé aussi : la référence ne vieillit pas
let alea = 0; crypto.webcrypto.randomUUID; Object.defineProperty(globalThis.crypto, "randomUUID", { value: () => "00000000-0000-4000-8000-" + String(++alea).padStart(12, "0"), configurable: true });
console.error = () => {};
const auth = (await import(R + "/cloudflare/auth/index.js")).default;
const paire = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const G = {
  "Outils": [["Carte", "Une carte", "images/c.png", "ScoutMap/", "Public", "Terrain", "2", "", "", "featured"], ["Compta", "", "", "https://exemple.fr/c", "Equipe nationale", "Gestion", "1"], ["Meute", "x", "", "exemple.fr/m", "Meute, Beta", "", ""], ["Tous", "", "", "Word/", "All", "Terrain", "1", "", "o:tous", "crop fede", "v.png"], ["Caché", "", "", "Excel/", "All", "", "", "oui"], ["Chefs", "", "", "javascript:alert(1)", "Chefs"], ["Groupe", "", "", "https://exemple.fr/g", "Chefs de groupe"], ["Vide", "", "", "https://exemple.fr/v", ""]],
  "Sections": [["Terrain", "2", "r1"], ["Gestion", "1", "r1"]], "Textes": [["Bonjour", "Salut"]],
  "Menu": [["Documentation", "Bibliographie", "", "1", "All"], ["Documentation", "Administratif", "", "2", "Chefs"], ["Documentation", "Lieux de camp", "", "3", "Chefs"], ["Documentation", "Agenda Fédé", "", "4", "Equipe nationale"], ["Documentation", "Perso", "", "5", "All"], ["Accueil", "Tuile", "", "1", "All"]],
  "Bibliographie": [["Jaune", "Jeux", "Livre J", "A", ""], ["Verte", "Jeux", "Livre V", "B", ""], ["Toutes", "Jeux", "Livre T", "C", ""], ["", "", "", "", ""]],
  "Documentation": [["m", "Camp", "Doc 1", "https://drive.google.com/file/d/abcdefghijklmnopqrstuvwxyz/view", "", "", "TOUS", ""], ["m", "Camp", "Doc limité", "http://non", "", "", "LIMITE", ""], ["m", "Formulaires d'inscription", "Fiche", "https://exemple.fr/f", "", "", "", ""]],
  "Revues": [["R", "1", "Revues_Files_/r1.pdf"]], "Tutos": [["T", "vidéo", "https://exemple.fr/t", "", "", "d"]], "Agenda Fédé": [["t", "mai", "", "", "", ""]],
  "Lieux de camp": [["Alpha", "Meute", "2025", "R", "D"], ["Alpha", "Troupe", "2025"], ["Beta", "Meute", "2024"]], "Perso": [["Titre", "https://exemple.fr/p", "d", "c"]],
  "Partage aux assistants": [["01/01/2026", "Alpha", "Meute", "test-aide@exemple.fr", "N", "P", "31/12/2027"]], "Groupes et unités": [["Alpha", "Meute", "test-chef@fsggb.fr"]]
};
const ecrits = [];
globalThis.fetch = async (u, o = {}) => {
  u = String(u); const rep = (x, s = 200) => new Response(JSON.stringify(x), { status: s });
  if (/oauth2.*token$/.test(u)) return rep({ access_token: "x", expires_in: 3600 });
  if (/tokeninfo/.test(u)) return rep({ aud: "client", iss: "accounts.google.com", email: "test-google@fsggb.fr", email_verified: "true", hd: "fsggb.fr", name: "Test Google", exp: 9e9, picture: "https://exemple.fr/p.png" });
  if (/sheets\.googleapis/.test(u) && (!o.method || o.method === "GET")) { const n = decodeURIComponent(u.split("/values/")[1] || "").split("!")[0].replace(/'/g, ""); return G[n] ? rep({ values: G[n] }) : rep({ error: { message: "onglet inconnu" } }, 400); }
  ecrits.push([o.method || "GET", u.replace(/\?.*/, ""), /sheets/.test(u) ? JSON.parse(o.body || "null") : ""]); return rep({ id: "1" });
};
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => {} } };
const sha = s => crypto.createHash("sha256").update(s).digest("hex"), O = "https://fsggb.github.io";
const PROFILS = { visiteur: null, externe: "test-externe@exemple.fr", membre: "test-membre@fsggb.fr", unite: "test-chef@fsggb.fr", groupe: "test-groupe@fsggb.fr", national: "test-national@fsggb.fr", aide: "test-aide@exemple.fr", admin: "test-admin@fsggb.fr" };
function monde() {
  const A = d1(R + "/cloudflare/schema.sql"); for (const c of ["source TEXT", "personne TEXT", "expire INTEGER"]) try { A.db.exec("ALTER TABLE habilitations ADD COLUMN " + c); } catch {}
  A.db.exec("CREATE TABLE IF NOT EXISTS sessions_cles (hash TEXT PRIMARY KEY, x TEXT NOT NULL, y TEXT NOT NULL, cree INTEGER NOT NULL)");
  A.db.exec("INSERT INTO groupes VALUES ('alpha','Alpha'),('beta','Beta'); INSERT INTO unites (id,groupe_id,nom) VALUES ('alpha-meute','alpha','Meute'),('alpha-troupe','alpha','Troupe'),('beta-meute','beta','Meute')");
  for (const [p, m] of Object.entries(PROFILS)) if (m) A.db.prepare("INSERT INTO users (email,role,fsggb,created) VALUES (?,?,?,0)").run(m, p === "admin" ? "admin" : "membre", /@fsggb/.test(m) ? 1 : 0);
  const h = A.db.prepare("INSERT INTO habilitations (email,role,groupe_id,unite_id,maj,source,expire) VALUES (?,?,?,?,0,?,?)");
  h.run(PROFILS.unite, "chef_unite", "alpha", "alpha-meute", "feuille", null); h.run(PROFILS.groupe, "chef_groupe", "alpha", null, "feuille", null); h.run(PROFILS.national, "equipe_nationale", null, null, "feuille", null); h.run(PROFILS.aide, "chef_unite", "alpha", "alpha-meute", "partage", Date.UTC(2027, 11, 31));
  try { A.db.exec("INSERT INTO entrees (id,section,nom,description,url,audience,maj) VALUES ('e1','documentation','Pour Alpha','','https://exemple.fr/1','g:alpha',0),('e2','outils','Ancien','','https://exemple.fr/2','all',0),('e3','documentation','Chefs','','https://exemple.fr/3','chef_unite',0)"); } catch {}
  return { DB: A, ORIGINES: O, GOOGLE_DOMAINE: "fsggb.fr", GOOGLE_CLIENT_ID: "client", ADMIN_EMAIL: "test-admin@fsggb.fr", DONNEES_ADMINS: "test-admin@fsggb.fr", APPS_AUTORISEES: "boutique", GMAIL_SENDER: "test-si@fsggb.fr", MINIATURE_CLE: "cle-inventee", CLASSEUR_ID: "x", PREUVE_OBLIGATOIRE: "0", GMAIL_SA_KEY: JSON.stringify({ client_email: "x@y", private_key: paire.privateKey }) };
}
const AUTRE = "test-chef@fsggb.fr", outil = { nom: "Nouvel outil", url: "https://exemple.fr/n", audience: ["all", "g:alpha"], section: "outils", sectionTitre: "Terrain" };
const APPELS = [["me"], ["outils"], ["outils", { comme: AUTRE }], ["portee"], ["portee", { comme: AUTRE }], ["portee", { comme: "personne@exemple.fr" }], ["profil", { comme: AUTRE }], ["profil", { comme: "personne@exemple.fr" }], ["habilites"], ["entrees", { section: "documentation" }], ["entrees", { section: "outils" }], ["entrees", { section: "documentation", comme: AUTRE }], ["entrees", { section: "z" }],
  ...["Bibliographie", "Administratif", "Revues", "Tutos", "Formulaires", "Agenda Fédé", "Lieux de camp", "Perso", "Inconnue", ""].map(x => ["rubrique", { rubrique: x }]), ["rubrique", { rubrique: "Lieux de camp", comme: AUTRE }],
  ["portail/lire"], ["assistants"], ["assistants/ajouter", { mail: "nouveau@exemple.fr", nom: "N", prenom: "P", expire: "2027-06-01" }], ["assistants"], ["assistants/ajouter", { mail: "mauvais" }], ["assistants/retirer", { mail: "test-aide@exemple.fr" }],
  ["admin/droits"], ["admin/arbre"], ["admin/comptes"], ["admin/compte", { email: AUTRE }], ["admin/compte", { email: "test-groupe@fsggb.fr" }], ["admin/compte", { email: "test-membre@fsggb.fr" }], ["prefs"], ["prefs/ecrire", { cle: "charte", valeur: "1" }], ["prefs"], ["journal"], ["textes"], ["textes/ecrire", { orig: "Bonjour", valeur: "Coucou" }], ["textes/ecrire", { orig: "Neuf", valeur: "Nouveau" }], ["menu", { menu: "Documentation" }], ["menu", { menu: "Accueil", comme: AUTRE }],
  ["cellule", { rubrique: "Bibliographie", n: 2, colonne: "titre", valeur: "Livre K" }], ["ligne/ajouter", { rubrique: "Bibliographie", valeurs: { titre: "Z", categorie: "Jeux" }, ligne: { titre: "Z" } }], ["entree/ecrire", outil], ["entree/ecrire", { ...outil, section: "documentation" }], ["entree/ecrire", { ...outil, url: "http://x" }], ["entree/ecrire", { ...outil, audience: ["g:rien"] }],
  ["outil/modifier", { cle: "o:tous", nom: "Tous 2", description: "d", url: "https://exemple.fr/t", audience: ["all"], image: "" }], ["outil/modifier", { cle: "e:e1", nom: "Entrée", url: "https://exemple.fr/e", audience: ["admin"], masque: true }], ["outils/disposer", { items: [{ cle: "s:terrain", nom: "Terrain", section: "r1", ordre: 1 }, { cle: "o:tous", nom: "Tous", section: "terrain", ordre: 3 }] }], ["entree/supprimer", { id: "e1" }],
  ["admin/list"], ["admin/groupes"], ["admin/groupe/creer", { nom: "Gamma" }], ["admin/unite/creer", { groupe_id: "gamma", nom: "Clan" }], ["admin/scope", { email: "test-membre@fsggb.fr", groupe_id: "alpha", unite_id: "alpha-troupe" }], ["admin/role", { email: "test-membre@fsggb.fr", role: "chef_unite" }], ["admin/role", { email: "test-admin@fsggb.fr", role: "adherent" }], ["admin/deconnecter", { email: "test-groupe@fsggb.fr" }], ["admin/delete", { email: "test-externe@exemple.fr" }], ["admin/list"],
  ["google", { credential: "x".repeat(200) }], ["code/demander", { email: "nouveau@exemple.fr" }], ["code/demander", { email: "test-admin@fsggb.fr" }], ["code/verifier", { email: "nouveau@exemple.fr", code: "000000" }], ["code/verifier", { email: "x" }],
  ["app/code", { origine: "https://app.exemple.fr", challenge: "a".repeat(43), scopes: "profil", nom: "App" }], ["app/code", { origine: "https://app.exemple.fr", challenge: crypto.createHash("sha256").update("preuve").digest("base64url"), scopes: "profil", nom: "App", consentir: true }], ["app/code", { origine: "http://loin.fr", challenge: "a".repeat(43) }], ["app/liste"], ["app/moi", { jeton: "z" }], ["app/echanger", { code: "z" }], ["app/revoquer", { origine: "https://app.exemple.fr" }], ["app/deconnecter", { jeton: "z" }],
  ["echange/emettre", { aud: "boutique" }], ["echange/emettre", { aud: "pirate" }], ["echange/valider", { code: "z", aud: "boutique" }], ["session/valider"], ["cle/lier", { cle: { x: "a".repeat(43), y: "b".repeat(43) } }], ["cle/lier", { cle: {} }], ["sessions/fermer"], ["inexistante"], ["logout"], ["me"]];
const sortie = {};
for (const [profil, mail] of Object.entries(PROFILS)) {
  const env = monde(), jeton = mail ? sha(profil) + sha(profil + "2") : ""; if (mail) env.DB.db.prepare("INSERT INTO sessions (hash,email,exp,created) VALUES (?,?,?,?)").run(sha(jeton), mail, T0 + 864e5, T0 - 1000);
  for (const [i, [chemin, corps = {}]] of APPELS.entries()) {
    ecrits.length = 0;
    const r = await auth.fetch(new Request("https://auth.fsggb.workers.dev/auth/" + chemin, { method: "POST", headers: { Origin: O, "content-type": "text/plain" }, body: JSON.stringify({ ...corps, ...(jeton ? { token: jeton } : {}) }) }), env, {});
    const t = (await r.text()).replace(/\b[0-9a-f]{64,128}\b/g, "<jeton>").replace(/\b17\d{11}\b/g, "0").replace(/-[0-9a-f]{6}"/g, '-<id>"');
    sortie[profil + " " + String(i).padStart(2, "0") + " " + chemin + " " + JSON.stringify(corps).slice(0, 80)] = [r.status, r.headers.get("access-control-allow-origin"), JSON.parse(t), JSON.parse(JSON.stringify(ecrits).replace(/\b[0-9a-f]{64,128}\b/g, "<jeton>"))];
  }
}
console.log(JSON.stringify(sortie, null, 1));
