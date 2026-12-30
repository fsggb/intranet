// Documents lus par ChatGDB et ouverts dans la visionneuse : chacun ne trouve, ne lit et n'ouvre que ce que sa rubrique lui montre. Tout est inventé.
import assert from "node:assert"; import crypto from "node:crypto"; import { d1 } from "./base-d1.mjs";
const S = new URL("../src/", import.meta.url).pathname, A = d1(new URL("../schema.sql", import.meta.url).pathname); for (const c of ["source TEXT", "personne TEXT", "expire INTEGER"]) try { A.db.exec("ALTER TABLE habilitations ADD COLUMN " + c); } catch { /* déjà là */ }
const id = n => "document-" + n + "-abcdefghijklmnop", doc = n => "https://docs.google.com/document/d/" + id(n) + "/edit";
const G = { Documentation: [["Camp", "Admin", "Autorisation de camper", doc(1), "", "", "TOUS", ""], ["Camp", "Admin", "Budget national", doc(2), "", "", "LIMITE", ""]], Revues: [["Kraal Info", "43", "Revues_Files_/r43.pdf"]], Bibliographie: [["Jaune", "Jeux", "Livre des jeux", "Auteur", ""]], Tutos: [["Fiche initiale", "Camper", "", "https://youtu.be/abcdefghijk", "", "TAM"]], Menu: [], "Groupes et unités": [] };
let modif = "1", exports = 0;
const claude = [], github = [];
globalThis.fetch = async (a, o) => { const u = decodeURIComponent(String(a)); const j = (o, s) => Response.json(o, { status: s || 200 });
  if (/api\.anthropic\.com\/v1\/models/.test(u)) return j({ data: [] });
  if (/api\.anthropic/.test(u)) { claude.push(JSON.parse(o.body)); return j({ content: [{ type: "text", text: "RESUME: Règles " + claude.length + " de camping.\nMOTS: bivouac, tente\nFICHE:\n## L'essentiel\nPrévenir la mairie deux mois avant, par écrit, avec le plan du camp." }] }); }
  if (/api\.github/.test(u)) { if (o && o.method === "PUT") { github.push(u); return j({}); } return j({}, 404); }
  if (/oauth2/.test(u)) return j({ access_token: "x", expires_in: 3600 });
  if (/sheets\.googleapis/.test(u)) { const n = u.split("/values/")[1].split("!")[0].replace(/'/g, ""); return G[n] ? j({ values: G[n] }) : j({ error: { message: "?" } }, 400); }
  if (/\/export/.test(u)) { exports++; return new Response(u.includes(id(1)) ? "Prévenir la mairie deux mois avant.\n\n[image1]: <data:image/png;base64,AAAA>" : "Chiffre SECRET du budget"); }
  if (/alt=media/.test(u)) return new Response("%PDF");
  if (/folder/.test(u)) return j({ files: [{ id: "dossier" }] }); if (/r43/.test(u)) return j({ files: [{ id: "r43", mimeType: "application/pdf", modifiedTime: modif, size: "4" }] });
  const m = /files\/(document-\d-\w+)/.exec(u); return m ? j({ id: m[1], mimeType: "application/vnd.google-apps.document", modifiedTime: modif }) : j({}, 404); };
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => {} } };
const cle = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } }).privateKey;
const env = { DB: A, GOOGLE_DOMAINE: "fsggb.fr", ADMIN_EMAIL: "test-admin@fsggb.fr", DRIVE_IMAGES_ID: "racine", ANTHROPIC_KEY: "x", GITHUB_KEY: "x", MINIATURE_CLE: "inventée", GMAIL_SA_KEY: JSON.stringify({ client_email: "x", private_key: cle }), AI: { toMarkdown: async () => [{ data: "# document.pdf\n## Metadata\n- Author=CHARLES\n\n## Contents\n### Page 1\nLe raid des Chevaliers en forêt" }] } };
A.db.exec("INSERT INTO groupes VALUES ('g','Alpha'); INSERT INTO unites (id,groupe_id,nom) VALUES ('g-t','g','Troupe')");
for (const [m, r] of [["test-membre@fsggb.fr", ""], ["test-chef@fsggb.fr", "chef_unite"], ["test-groupe@fsggb.fr", "chef_groupe"]]) { A.db.prepare("INSERT INTO users (email,role,fsggb,created) VALUES (?,'adherent',1,0)").run(m); if (r) A.db.prepare("INSERT INTO habilitations (email,role,groupe_id,unite_id,maj,source) VALUES (?,?,'g',?,0,'feuille')").run(m, r, r === "chef_unite" ? "g-t" : null); }
const { indexer, chercherDocuments: chercher, lireDocument: lire } = await import(S + "documents.js"), { signerDocument, verifierDocument } = await import(S + "noyau/documents.js");
let n = 0; const ok = (nom, x) => { assert.ok(x, nom); n++; }; const C = "test-chef@fsggb.fr", GR = "test-groupe@fsggb.fr", M = "test-membre@fsggb.fr";
const i = await indexer(env, 10); ok("tout est lu", i.lus === 3 && i.reste === 0); await indexer(env, 10); ok("rien n'est relu le même jour", exports === 2);
ok("trouve dans le texte, sans accent", /mairie/.test(await chercher(env, C, { requete: "prevenir mairie" }))); ok("revue trouvée par son texte", /Kraal Info n° 43/.test(await chercher(env, C, { requete: "chevaliers" })));
ok("adresse de l'intranet", /intranet\.fsggb\.workers\.dev\/document\.html\?r=Revues/.test(await chercher(env, C, { requete: "chevaliers" })));
ok("document limité : invisible au chef d'unité", !/SECRET|Budget/.test(await chercher(env, C, { requete: "budget secret" }))); ok("document limité : illisible au chef d'unité", /introuvable/.test(await lire(env, C, { ref: "i:" + id(2) })));
ok("document limité : lu par le chef de groupe", /SECRET/.test(await lire(env, GR, { ref: "i:" + id(2) }))); ok("branche jaune cachée à la troupe", !/Livre des jeux/.test(await chercher(env, C, {}))); ok("branche jaune montrée au groupe", /Livre des jeux/.test(await chercher(env, GR, {})));
ok("simple membre : rien", /réservée aux chefs/.test(await chercher(env, M, { requete: "mairie" })) && /introuvable/.test(await lire(env, M, { ref: "i:" + id(1) }))); ok("images et métadonnées retirées", !/data:|CHARLES/.test(await lire(env, C, { ref: "i:" + id(1) }) + await lire(env, C, { ref: "p:Revues_Files_/r43.pdf" })));
ok("recherche hostile sans erreur", typeof await chercher(env, C, { requete: "\" OR * NEAR( ' ; DROP" }) === "string"); ok("vidéo : pas de texte", /pas de texte/.test(await lire(env, C, { ref: JSON.parse(await chercher(env, C, { requete: "initiale" }))[0].ref })));
ok("une fiche par document, écrite une seule fois", claude.length === 3 && claude.every(c => /haiku/.test(c.model))); ok("fiches rangées dans le dépôt privé seulement", github.length === 3 && github.every(x => x.includes("/fsggb/scouthub-data/contents/fiches-documents/")));
ok("document retrouvé par les mots de sa fiche", /"fiche":true/.test(await chercher(env, C, { requete: "bivouac" }))); ok("fiche lue", /deux mois avant, par écrit/.test(await lire(env, C, { ref: "i:" + id(1), fiche: true })));
ok("fiche d'un document limité : cachée au chef d'unité", /introuvable/.test(await lire(env, C, { ref: "i:" + id(2), fiche: true })) && !(await chercher(env, C, { requete: "bivouac" })).includes(id(2)));
modif = "2"; A.db.exec("UPDATE documents_etat SET vu = 0"); await indexer(env, 10); ok("document modifié : fiche refaite", claude.length === 6);
const j = await signerDocument(env, "i:abc"); ok("laissez-passer valable", await verifierDocument(env, j) === "i:abc"); ok("laissez-passer modifié refusé", await verifierDocument(env, j.slice(0, -2) + "AA") === ""); const vrai = Date.now; Date.now = () => vrai() + 3 * 3600e3; ok("laissez-passer périmé refusé", await verifierDocument(env, j) === ""); Date.now = vrai;
G.Documentation.splice(1, 1); (await import(S + "noyau/feuilles.js")).memoFeuilles.clear(); await indexer(env, 0); ok("document retiré : oublié", A.db.prepare("SELECT count(*) n FROM documents_fts").get().n === 2);
// Rubrique Boutique : 3 entrées pour l'administrateur, 2 pour un vendeur, 1 pour les autres membres
G.Vendeurs = [["Boutique", "Test-Membre@fsggb.fr"]]; (await import(S + "noyau/feuilles.js")).memoFeuilles.clear(); const { regleVisible } = await import(S + "noyau/visibilite.js");
const boutique = async (u, invite) => { const v = await regleVisible(env, u, invite); return ["All", "Vendeurs", "Admin"].filter(v).length; };
ok("boutique : administrateur 3, vendeur 2, chef 1, visiteur 0", String(await Promise.all([boutique({ email: "test-admin@fsggb.fr", role: "admin", fsggb: 1 }), boutique({ email: M, role: "adherent", fsggb: 1 }), boutique({ email: C, role: "chef_unite", fsggb: 1 }), boutique({ email: "", role: "adherent", fsggb: 0 }, true)])) === "3,2,1,0");
console.log(n + " contrôles réussis");
