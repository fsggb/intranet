import { verifierHumain, MSG_ROBOT } from "./robots.js";
// ===== Identité et sessions : remplace les actions google / codeDemander / codeVerifier / session / me / logout /
//       adminList / adminSetRole / adminDelete de l'ancien backend/Code.gs (Apps Script + PropertiesService).
// Toutes les routes sont sous /auth/* et NE PASSENT PAS par le jeton signé par Apps Script (verifierJeton) : elles
// délivrent et vérifient leur propre jeton de session (D1, table « sessions »), indépendant d'Apps Script.
// Secrets attendus : GMAIL_SA_KEY (clé JSON du compte de service Google, délégation à l'échelle du domaine, droit
// gmail.send) ; vars attendues : GOOGLE_CLIENT_ID, GOOGLE_DOMAINE (fsggb.fr), GMAIL_SENDER (boîte d'expédition,
// ex. no-reply@fsggb.fr), ADMIN_EMAIL, ADMIN_GOOGLE (liste séparée par des virgules), SESSION_JOURS (défaut 14).

const ROLES = ["adherent", "parent", "chef_unite", "chef_groupe", "equipe_nationale", "admin"];
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
async function sha256(s) { return hex(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
function egal(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
function normRole(r) { return !r || r === "user" || r === "membre" ? "adherent" : (ROLES.includes(r) ? r : "adherent"); }
function slug(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60); }
function cleanEmail(v) {
  const e = String(v || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 120) throw new Erreur("Adresse e-mail invalide.");
  return e;
}
function estFsggb(env, email) { return new RegExp("^[^@\\s+]+@" + (env.GOOGLE_DOMAINE || "fsggb.fr").replace(/\./g, "\\.") + "$").test(String(email || "")); }
function adminProtege(env, email) { return email === env.ADMIN_EMAIL || String(env.ADMIN_GOOGLE || "").split(",").map(s => s.trim()).includes(email); }
class Erreur extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }

// ---------- utilisateurs (D1 remplace PropertiesService « u: ») ----------
async function getUser(env, email) {
  const u = await env.DB.prepare("SELECT * FROM users WHERE email = ?1").bind(email).first();
  if (u) { const p = await portee(env, email); return { ...u, groupe_id: p.groupe_id, unite_id: p.unite_id }; }
  if (email === env.ADMIN_EMAIL) {
    await env.DB.prepare("INSERT OR IGNORE INTO users (email, role, name, google, fsggb, created) VALUES (?1, 'admin', '', 0, 1, ?2)").bind(email, Date.now()).run();
    return { email, role: "admin", name: "", google: 0, fsggb: 1, created: Date.now(), groupe_id: null, unite_id: null };
  }
  return null;
}
async function saveUser(env, email, base) {
  const role = adminProtege(env, email) ? "admin" : normRole(base.role);
  await env.DB.prepare(
    "INSERT INTO users (email, role, name, google, picture, fsggb, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) " +
    "ON CONFLICT(email) DO UPDATE SET role = excluded.role, name = excluded.name, google = excluded.google, picture = excluded.picture, fsggb = excluded.fsggb"
  ).bind(email, role, base.name || "", base.google ? 1 : 0, base.picture || "", base.fsggb ? 1 : 0, base.created || Date.now()).run();
}
// Accès chef fondé sur l'adresse de connexion : la table « habilitations » (remplie à chaque synchronisation de la feuille
// « Groupes et unités » par le Worker donnees) donne le rôle et la portée d'une adresse. Valeur CALCULÉE à la volée, jamais
// recopiée dans « users » : retirer l'adresse de la feuille retire l'accès. Ne diminue jamais un rôle plus élevé.
async function effectif(env, email) {
  const u = await getUser(env, email);
  if (!u || adminProtege(env, email)) return u;
  // Une adresse listée dans la feuille (chef, adresse personnelle d'un chef, assistant) a l'accès prévu, même si ce n'est pas une adresse @fsggb.fr :
  // la connexion (Google ou code reçu par e-mail) prouve qu'elle appartient bien à la personne.
  const h = await env.DB.prepare("SELECT role, groupe_id, unite_id FROM habilitations WHERE email = ?1 AND (expire IS NULL OR expire > " + Date.now() + ")").bind(email).first();
  if (!h || ROLES.indexOf(h.role) <= ROLES.indexOf(normRole(u.role))) return u;
  return { ...u, role: h.role, groupe_id: u.groupe_id || h.groupe_id, unite_id: u.unite_id || h.unite_id, fsggb: 1 };
}
// fsggb : compte @fsggb.fr (Google Workspace de la fédération, ou code e-mail) ; false pour un compte Google
// personnel externe (ACCÈS MEMBRE ouvert à tous, voir /auth/google) — réserve les applications « protege » aux
// membres réels de la fédération, pas à quiconque possède un compte Google.
// Nom à afficher : celui du compte (Google, feuille), sinon déduit de l'adresse « prenom.nom@ » (Jean Dupont).
export function nomAffichable(u) {
  if (u && u.name) return String(u.name);
  const loc = String((u && u.email) || "").split("@")[0].replace(/\+.*/, "");
  if (!/^[a-zà-ÿ]+([._-][a-zà-ÿ]+)+$/i.test(loc)) return "";
  return loc.split(/[._-]+/).map(x => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()).join(" ");
}
function publicUser(u) { return { email: u.email, role: normRole(u.role), name: nomAffichable(u), google: !!u.google, picture: u.picture || "", fsggb: u.fsggb === undefined ? true : !!u.fsggb, groupe_id: u.groupe_id || null, unite_id: u.unite_id || null }; }
async function portee(env, email) { return (await env.DB.prepare("SELECT groupe_id, unite_id FROM portees WHERE email = ?1").bind(email).first()) || { groupe_id: null, unite_id: null }; }

// ---------- portée d'un compte : quel groupe/quelle unité voit-il (préparation des futures données sensibles) ----------
// équipe nationale et admin voient tout ; chef_groupe voit tout son groupe (toutes ses unités) ; chef_unite ne voit
// que la sienne ; adhérent/parent ne voient que leur propre groupe/unité (jamais ceux des autres).
const VOIT_TOUT = new Set(["equipe_nationale", "admin"]);
// « Voir le groupe » = voir l'ensemble du groupe (toutes ses unités) : seuls le chef de groupe (sur le sien) et
// l'équipe nationale/admin (sur tous) ont cette vue d'ensemble. Un chef d'unité, un parent ou un adhérent ne
// voient JAMAIS le groupe en général, seulement leur propre unité (peutVoirUnite ci-dessous).
function peutVoirGroupe(user, groupeId) {
  if (!groupeId) return false;
  const r = normRole(user.role);
  if (VOIT_TOUT.has(r)) return true;
  return r === "chef_groupe" && user.groupe_id === groupeId;
}
function peutVoirUnite(user, groupeId, uniteId) {
  if (!groupeId || !uniteId) return false;
  const r = normRole(user.role);
  if (VOIT_TOUT.has(r)) return true;
  if (r === "chef_groupe") return user.groupe_id === groupeId;   // voit toutes les unités de son groupe
  if (r === "chef_unite" || r === "parent" || r === "adherent") return user.groupe_id === groupeId && user.unite_id === uniteId;
  return false;
}
async function adminGoogleSeul(env, email) { const u = await getUser(env, email); return adminProtege(env, email) || (!!u && u.role === "admin"); }

// ---------- sessions (D1 remplace PropertiesService « s: » + CacheService) ----------
async function nouvelleSession(env, email) {
  const token = (await sha256(crypto.randomUUID() + crypto.randomUUID() + Date.now())) + (await sha256(crypto.randomUUID()));
  const h = await sha256(token), u = await getUser(env, email);
  // Un administrateur reste connecté 12 h seulement : un jeton volé ne sert pas longtemps (les autres : SESSION_JOURS, 14 par défaut).
  const duree = (u && normRole(u.role) === "admin") || adminProtege(env, email) ? 12 * 36e5 : (+env.SESSION_JOURS || 14) * 864e5;
  await env.DB.prepare("INSERT INTO sessions (hash, email, exp, created) VALUES (?1, ?2, ?3, ?4)").bind(h, email, Date.now() + duree, Date.now()).run();
  return token;
}
async function sessionEmail(env, token) {
  if (!token) throw new Erreur("Session expirée : reconnectez-vous.", 401);
  const h = await sha256(String(token));
  const s = await env.DB.prepare("SELECT * FROM sessions WHERE hash = ?1").bind(h).first();
  if (!s || s.exp < Date.now()) { if (s) await env.DB.prepare("DELETE FROM sessions WHERE hash = ?1").bind(h).run(); throw new Erreur("Session expirée : reconnectez-vous.", 401); }
  // Compte existant = session valide, qu'il soit @fsggb.fr ou un compte Google externe (ACCÈS MEMBRE) : le
  // domaine ne conditionne plus la validité de la session, seulement l'accès aux applications « protege »
  // (filtré côté client avec Hub.estFederation, à partir de user.fsggb renvoyé par publicUser).
  if (!(await getUser(env, s.email))) throw new Erreur("Session expirée : reconnectez-vous.", 401);
  return s.email;
}
// Adresses autorisées à ouvrir les données sensibles (var DONNEES_ADMINS, séparées par des virgules ; par défaut ADMIN_EMAIL seul).
const adminDonnees = (env, email) => String(env.DONNEES_ADMINS || env.ADMIN_EMAIL || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean).includes(String(email || "").toLowerCase());
// Applications autorisées à recevoir un code d'échange (var APPS_AUTORISEES, identifiants séparés par des virgules).
const appAutorisee = (env, aud) => !!aud && String(env.APPS_AUTORISEES || "").split(",").map(s => s.trim()).filter(Boolean).includes(aud);
// Portée de lecture des données : { acces: "tout" | "groupe" | "unite" | "aucun", email, role, gk, uk, groupe, unite }.
// gk / uk = identifiants (slug) du groupe et de l'unité, comparés aux colonnes gk / uk du miroir (jamais aux noms bruts).
async function porteeDonnees(env, email) {
  const base = { email, acces: "aucun", role: "adherent", gk: null, uk: null, groupe: "", unite: "" };
  if (adminDonnees(env, email)) return { ...base, acces: "tout", role: "admin" };
  let u = await effectif(env, email);
  if (!u) {   // adresse jamais connectée (simulation) : l'habilitation seule définit la portée
    const h = await env.DB.prepare("SELECT role, groupe_id, unite_id FROM habilitations WHERE email = ?1 AND (expire IS NULL OR expire > " + Date.now() + ")").bind(email).first();
    if (!h) return base;
    u = { email, role: h.role, groupe_id: h.groupe_id, unite_id: h.unite_id };
  }
  const role = normRole(u.role);
  const g = u.groupe_id ? await env.DB.prepare("SELECT nom FROM groupes WHERE id = ?1").bind(u.groupe_id).first() : null;
  const un = u.unite_id ? await env.DB.prepare("SELECT nom FROM unites WHERE id = ?1").bind(u.unite_id).first() : null;
  const r = { ...base, role, gk: u.groupe_id || null, uk: u.unite_id && u.groupe_id ? u.unite_id.slice(u.groupe_id.length + 1) : null, groupe: g ? g.nom : "", unite: un ? un.nom : "" };
  if (role === "chef_groupe" && r.gk) return { ...r, acces: "groupe" };
  if (role === "chef_unite" && r.gk && r.uk) return { ...r, acces: "unite" };
  return r;   // adhérent, parent, équipe nationale… : aucune donnée de personnes
}
const SECTIONS = ["outils", "documentation"];
// Profil d'une adresse pour décider de ce qu'elle voit (administrateur qui simule : adresse jamais connectée acceptée si habilitée).
async function profilVue(env, email) {
  let u = await effectif(env, email);
  if (!u) { const h = await env.DB.prepare("SELECT role, groupe_id, unite_id FROM habilitations WHERE email = ?1 AND (expire IS NULL OR expire > " + Date.now() + ")").bind(email).first(); u = h ? { email, role: h.role, groupe_id: h.groupe_id, unite_id: h.unite_id, fsggb: 1 } : { email, role: "adherent", fsggb: estFsggb(env, email) ? 1 : 0 }; }
  return { role: normRole(u.role), membre: u.fsggb === undefined ? true : !!u.fsggb, groupe_id: u.groupe_id || null, unite_id: u.unite_id || null };
}
// Public d'une entrée : liste de jetons « all », « chef_unite » (ce rôle ET au-dessus), « chef_groupe », « equipe_nationale »,
// « admin », « g:<groupe> », « u:<unité> ». Toujours réservé aux membres de la fédération (@fsggb.fr).
function audienceVisible(p, audience) {
  if (!p.membre) return false;
  const rang = ROLES.indexOf(p.role), national = rang >= ROLES.indexOf("equipe_nationale");
  return String(audience || "").split(",").some(a => {
    if (a === "all") return true;
    if (a === "admin") return p.role === "admin";
    if (ROLES.includes(a)) return rang >= ROLES.indexOf(a);
    if (a.startsWith("g:")) return national || p.groupe_id === a.slice(2);
    if (a.startsWith("u:")) return national || p.unite_id === a.slice(2) || (p.role === "chef_groupe" && !!p.groupe_id && a.slice(2).startsWith(p.groupe_id + "-"));
    return false;
  });
}
// Rubriques de Documentation lues dans le classeur (feuille, colonnes, qui peut les lire). Le filtrage se fait ICI, côté serveur.
//  min : rôle minimum (tout membre @fsggb.fr au-dessus de cette marche) ; portee : lignes limitées au groupe / à l'unité de la personne ;
//  filtre : règle par ligne (colonne « Accès » : TOUS = chefs d'unité et plus, LIMITE = chefs de groupe et plus).
// Rubrique pilotée uniquement par la feuille : toute rubrique du menu « Documentation » dont l'onglet existe dans le classeur
// (colonnes : Titre, Lien, Description, Catégorie) s'affiche sans code supplémentaire ; l'audience est celle du menu.
const COLS_GENERIQUES = ["titre", "lien", "description", "categorie"];
async function defDe(env, nom) {
  if (RUBRIQUES[nom]) return RUBRIQUES[nom];
  if (!nom || nom.length > 60 || /[!':]/.test(nom)) return null;
  const menu = await lireFeuille(env, "", "Menu!A2:E100").catch(() => []);
  if (!menu.some(l => l[0] === "Documentation" && String(l[1] || "").trim() === nom)) return null;
  return { feuille: nom, plage: "A2:D500", min: "chef_unite", cols: COLS_GENERIQUES };
}
const RUBRIQUES = {
  "Bibliographie": { feuille: "Bibliographie", plage: "A2:E500", min: "chef_unite", cols: ["branches", "categorie", "titre", "auteur", "remarques"] },
  "Administratif": { feuille: "Documentation", plage: "A2:H500", min: "chef_unite", cols: ["menu", "categorie", "titre", "lien", "etat", "camp", "acces", "remarques"],
    filtre: (l, rang) => !!l[2] && (String(l[6] || "").toUpperCase() !== "LIMITE" || rang >= ROLES.indexOf("chef_groupe")), sortie: ["menu", "categorie", "titre", "lien", "remarques"] },
  "Revues": { feuille: "Revues", plage: "A2:C1000", min: "chef_unite", cols: ["nom", "numero", "fichier"] },
  "Tutos": { feuille: "Tutos", plage: "A2:F300", min: "chef_unite", cols: ["nom", "type", "lien", "video", "miniature", "description"] },
  // Formulaires d'inscription : les liens sont dans la feuille « Documentation » (catégorie « Formulaires d'inscription »), pas dans un onglet à part.
  "Formulaires": { feuille: "Documentation", plage: "A2:H500", min: "chef_unite", cols: ["menu", "categorie", "titre", "lien", "etat", "camp", "acces", "remarques"],
    filtre: (l, rang) => !!l[2] && slug(l[1]) === "formulaires-d-inscription" && (String(l[6] || "").toUpperCase() !== "LIMITE" || rang >= ROLES.indexOf("chef_groupe")), sortie: ["menu", "categorie", "titre", "lien", "remarques"] },
  "Agenda Fédé": { feuille: "Agenda Fédé", plage: "A2:F500", min: "equipe_nationale", cols: ["tache", "mois", "type", "description", "personne", "faite"] },
  "Lieux de camp": { feuille: "Lieux de camp", plage: "A2:L3000", min: "chef_unite", portee: true, cols: ["groupe", "unite", "annee", "region", "departement", "superficie", "feu", "bois", "eau", "frigos", "abris", "commentaire"] }
};
// Miniature d'un document : jeton signé (HMAC) délivré SEULEMENT avec les lignes que la personne a le droit de voir ; l'intranet ne
// sert la miniature que si la signature est valide : aucun identifiant de fichier Drive n'est accepté sans cela.
const b64u = u8 => btoa(String.fromCharCode(...new Uint8Array(u8))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function signerMini(env, payload) {
  if (!env.MINIATURE_CLE) return "";
  const k = await crypto.subtle.importKey("raw", enc.encode(env.MINIATURE_CLE), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(enc.encode(payload)) + "." + b64u(await crypto.subtle.sign("HMAC", k, enc.encode(payload))).slice(0, 27);
}
const idDrive = u => { const m = String(u || "").match(/^https:\/\/(?:drive|docs)\.google\.com\/(?:file|document|presentation|spreadsheets)\/d\/([\w-]{20,60})/); return m ? m[1] : ""; };
const lienHttps = v => /^https:\/\/[^\s"'<>\\]{4,1500}$/.test(String(v || "").trim()) ? String(v).trim() : "";

// ---------- assistants (accès chef partagé) et vue d'ensemble des comptes ----------
// Feuille « Partage aux assistants » : A date, B groupe, C unité, D mail, E nom, F prénom, G expire. Le groupe et l'unité (B, C) disent QUI partage et avec QUEL rôle :
// B et C vides = équipe nationale ; B seul (ou unité « … : Groupe ») = chef de groupe ; B et C = chef d'unité. Pas de colonnes « partagé par » ni « rôle ».
const PLAGE_ASSISTANTS = "'Partage aux assistants'!A2:G5000";
const roleDeLigne = (g, u) => !g && !u ? "equipe_nationale" : (g && (!u || /:\s*groupe$/i.test(u))) ? "chef_groupe" : "chef_unite";
// Date « jj/mm/aaaa » ou « aaaa-mm-jj » → fin de journée (ms), ou null si vide
const dateFin = t => { t = String(t || "").trim(); let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t); if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], 23, 59, 59); m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], 23, 59, 59) : null; };
const fr = ms => { const d = new Date(ms); return String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + d.getUTCFullYear(); };
const lignesAssistants = async env => (await lireFeuilleBrut(env, "", PLAGE_ASSISTANTS)).map((l, i) => ({ n: i + 2, date: String(l[0] || ""), groupe: String(l[1] || "").trim(), unite: String(l[2] || "").trim(), mail: String(l[3] || "").trim().toLowerCase(), nom: String(l[4] || "").trim(), prenom: String(l[5] || "").trim(), expire: dateFin(l[6]) })).filter(x => x.mail).map(x => ({ ...x, role: roleDeLigne(x.groupe, x.unite) }));
const PARTAGEABLES = ["chef_unite", "chef_groupe", "equipe_nationale"];
// Journal des actions de l'administration et des partages (qui, quoi, avant/après) : consultable dans Administration > Historique.
async function journaliserAction(env, email, type, detail) {
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS actions (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, email TEXT NOT NULL, type TEXT NOT NULL, detail TEXT NOT NULL)").run();
    await env.DB.prepare("INSERT INTO actions (ts, email, type, detail) VALUES (?1, ?2, ?3, ?4)").bind(Date.now(), email, type, JSON.stringify(detail).slice(0, 1500)).run();
    await env.DB.prepare("DELETE FROM actions WHERE id < (SELECT MAX(id) - 5000 FROM actions)").run();
  } catch { /* le journal ne doit jamais empêcher l'action */ }
}
async function requireAdmin(env, token) {
  const email = await sessionEmail(env, token);
  const u = await getUser(env, email);
  if (!u || u.role !== "admin") throw new Erreur("Réservé à l'administrateur.", 403);
  return email;
}
// Ouvre le compte au premier passage (adresse déjà prouvée par Google ou par le code) puis ouvre une session.
async function provisionner(env, email, nom, google, photo, fsggb) {
  const u = await getUser(env, email);
  if (!u) await saveUser(env, email, { role: "adherent", created: Date.now(), name: nom || "", google: !!google, picture: photo || "", fsggb: fsggb !== false });
  else if ((google && !u.google) || (!u.name && nom) || (photo && photo !== u.picture))
    await saveUser(env, email, { role: u.role, created: u.created, name: u.name || nom || "", google: !!u.google || !!google, picture: photo || u.picture || "", fsggb: u.fsggb === undefined ? fsggb !== false : !!u.fsggb });
  return nouvelleSession(env, email);
}

// ---------- jeton Google (Google Identity Services) ----------
async function verifyGoogle(env, credential) {
  if (typeof credential !== "string" || credential.length < 100 || credential.length > 4000) throw new Erreur("Jeton Google invalide.");
  const res = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(credential));
  if (res.status !== 200) throw new Erreur("Jeton Google refusé.");
  const info = await res.json();
  if (info.aud !== env.GOOGLE_CLIENT_ID) throw new Erreur("Jeton Google destiné à une autre application.");
  if (info.iss !== "accounts.google.com" && info.iss !== "https://accounts.google.com") throw new Erreur("Jeton Google invalide.");
  if (String(info.email_verified) !== "true" || !info.email) throw new Erreur("Adresse Google non vérifiée.");
  if (Number(info.exp) * 1000 < Date.now()) throw new Erreur("Jeton Google expiré.");
  return info;
}

// ---------- envoi du code par Gmail (compte de service, délégation à l'échelle du domaine) ----------
// GMAIL_SA_KEY (secret) : la clé JSON créée dans la console Google Cloud (voir cloudflare/MIGRATION.md).
function pem2binaire(pem) {
  const b64 = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, "");
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
// Jeton générique (compte de service, délégation à l'échelle du domaine) : un memo par couple (scope, compte
// usurpé) — Gmail (gmail.send, GMAIL_SENDER) et lecture Sheets/Drive (spreadsheets.readonly ou drive.readonly,
// n'importe quel compte @fsggb.fr qui a accès au fichier visé) partagent la même clé GMAIL_SA_KEY.
const memosJetonGoogle = new Map();
export async function jetonGoogle(env, scope, sub) {
  const cleMemo = scope + "|" + (sub || "");
  const m = memosJetonGoogle.get(cleMemo);
  if (m && Date.now() < m.t) return m.v;
  const cle = env.GMAIL_SA_KEY && typeof env.GMAIL_SA_KEY.get === "function" ? await env.GMAIL_SA_KEY.get() : env.GMAIL_SA_KEY;
  if (!cle) throw new Erreur("Compte de service indisponible : secret GMAIL_SA_KEY absent du serveur.", 503);
  const sa = JSON.parse(cle);
  const maintenant = Math.floor(Date.now() / 1000);
  const entete = { alg: "RS256", typ: "JWT" };
  const charge = { iss: sa.client_email, sub: sub || sa.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: maintenant, exp: maintenant + 3600 };
  const base = b64url(enc.encode(JSON.stringify(entete))) + "." + b64url(enc.encode(JSON.stringify(charge)));
  const clePrivee = await crypto.subtle.importKey("pkcs8", pem2binaire(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", clePrivee, enc.encode(base));
  const jwt = base + "." + b64url(signature);
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + jwt });
  const j = await res.json();
  if (!res.ok || !j.access_token) throw new Erreur("Compte de service Google refusé (" + scope + ") : " + (j.error_description || j.error || res.status), 502);
  memosJetonGoogle.set(cleMemo, { t: Date.now() + (j.expires_in - 120) * 1000, v: j.access_token });
  return j.access_token;
}
const jetonGmail = env => jetonGoogle(env, "https://www.googleapis.com/auth/gmail.send", env.GMAIL_SENDER);

// ---------- lecture de la feuille « base de données » (Outils, etc.) : compte de service, pas le compte
// personnel de l'administrateur — la délégation à l'échelle du domaine doit inclure le droit
// spreadsheets.readonly (en plus de gmail.send et drive déjà en place) dans la console d'administration Google
// Workspace (Sécurité > Contrôles des API > Délégation à l'échelle du domaine), pour le client du compte de
// service. SHEET_ID : identifiant de la feuille (dans son URL, après /d/) ; SHEET_SUB : compte @fsggb.fr usurpé
// pour la lecture (doit avoir accès à la feuille).
const PLAGE_OUTILS = "Outils!A2:K300", PLAGE_SECTIONS = "Sections!A2:C100", PLAGE_TEXTES = "Textes!A2:B2000";
const CLASSEUR_PAR_DEFAUT = "1a5kRDIxKSzTQe41KtVgSlgzVB6oj9aPEYYxvy7Z7Qxs";   // classeur « intranet » (var CLASSEUR_ID)
const memoFeuilles = new Map();
export async function lireFeuille(env, sub, plage) {
  // Cache court : mémoire de l'isolat 60 s, puis cache Cloudflare 3 min (données de configuration, pas de données de personnes).
  const m = memoFeuilles.get(plage); if (m && m.exp > Date.now()) return m.v;
  const cle = new Request("https://feuille.interne/" + encodeURIComponent((env.CLASSEUR_ID || CLASSEUR_PAR_DEFAUT) + "|" + plage));
  try { const c = await caches.default.match(cle); if (c) { const v = await c.json(); memoFeuilles.set(plage, { v, exp: Date.now() + 60000 }); return v; } } catch {}
  const v = await lireFeuilleBrut(env, sub, plage);
  memoFeuilles.set(plage, { v, exp: Date.now() + 60000 });
  try { await caches.default.put(cle, new Response(JSON.stringify(v), { headers: { "cache-control": "public, max-age=180" } })); } catch {}
  return v;
}
// ---------- écriture dans la feuille (compte de service ÉDITEUR requis) ----------
async function oublierFeuilles(env, plages) {
  for (const p of plages) { memoFeuilles.delete(p); try { await caches.default.delete(new Request("https://feuille.interne/" + encodeURIComponent((env.CLASSEUR_ID || CLASSEUR_PAR_DEFAUT) + "|" + p))); } catch {} }
}
async function appelSheets(env, chemin, corps, methode = "POST") {
  const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/spreadsheets", "");
  const res = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + (env.CLASSEUR_ID || CLASSEUR_PAR_DEFAUT) + chemin, { method: methode, headers: { authorization: "Bearer " + jeton, "content-type": "application/json" }, body: corps ? JSON.stringify(corps) : undefined });
  const j = await res.json().catch(() => ({}));
  if (res.status === 403) throw new Erreur("LECTURE_SEULE", 403);
  if (!res.ok) throw new Erreur("Écriture dans la feuille refusée : " + (j.error?.message || res.status), 502);
  return j;
}
// data : [{ range: "Outils!A5:B5", values: [[...]] }]

// ---------- Connexion unifiée « libre » : une application se branche sans inscription préalable ----------
// Principe (OAuth + PKCE) : l'application fournit elle-même son adresse de retour (ou ouvre une fenêtre), une preuve (challenge)
// et les droits qu'elle demande ; la personne, connectée à l'intranet, l'autorise une fois ; l'application reçoit un code à usage
// unique qu'elle ne peut échanger qu'avec sa preuve (verifier). Elle obtient alors l'identité et un jeton LIMITÉ à l'identité
// (jamais une session du portail). L'autorisation est mémorisée par origine et révocable depuis « Mon compte ».
const OCTETS_B64 = new TextEncoder();
async function sha256b64url(t) { const h = new Uint8Array(await crypto.subtle.digest("SHA-256", OCTETS_B64.encode(t))); let b = ""; h.forEach(c => { b += String.fromCharCode(c); }); return btoa(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
async function tablesApp(env) {
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS app_autorisations (email TEXT NOT NULL, origine TEXT NOT NULL, scopes TEXT NOT NULL DEFAULT '', nom TEXT NOT NULL DEFAULT '', cree INTEGER NOT NULL, maj INTEGER NOT NULL, PRIMARY KEY (email, origine))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS app_codes (hash TEXT PRIMARY KEY, email TEXT NOT NULL, origine TEXT NOT NULL, challenge TEXT NOT NULL, scopes TEXT NOT NULL, exp INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS app_jetons (hash TEXT PRIMARY KEY, email TEXT NOT NULL, origine TEXT NOT NULL, scopes TEXT NOT NULL, cree INTEGER NOT NULL, exp INTEGER NOT NULL)")
  ]);
}
// Origine acceptée comme adresse de retour : https partout ; http seulement sur la machine ou le réseau local (essais) ; « null » = page ouverte depuis un fichier.
function origineApp(o) {
  o = String(o || "");
  if (o === "null" || o === "file://") return "null";
  try {
    const u = new URL(o);
    if (u.protocol === "https:") return u.origin;
    if (u.protocol === "http:" && (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) || /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname))) return u.origin;
  } catch { /* invalide */ }
  return "";
}
function scopesApp(v) { return [...new Set(String(v || "profil").split(/[\s,]+/).filter(x => /^[a-z0-9._:\/-]{1,80}$/i.test(x)))].slice(0, 20).sort(); }

// Garde-fou : le serveur ne peut écrire QUE dans ces onglets (jamais « Administrateur », « Equipe nationale », « Groupes et unités » ni les
// onglets de données des jeunes), quoi que demande le code appelant. Limite les dégâts si une route était un jour mal protégée.
const ONGLETS_ECRITURE = new Set(["Outils", "Sections", "Textes", "Accueil", "Menu", "Documentation", "Bibliographie", "Revues", "Tutos", "Agenda Fédé", "Lieux de camp", "Partage aux assistants", "Formulaires"]);
function verifierPlageEcriture(plage) {
  const nom = String(plage || "").split("!")[0].replace(/^'|'$/g, "").replace(/''/g, "'");
  if (!ONGLETS_ECRITURE.has(nom)) throw new Erreur("Écriture refusée dans l'onglet « " + nom + " ».", 403);
}
async function ecrireFeuille(env, data, plagesAOublier) {
  for (const d of data || []) verifierPlageEcriture(d.range);
  if (data.length) await appelSheets(env, "/values:batchUpdate", { valueInputOption: "USER_ENTERED", data });
  await oublierFeuilles(env, plagesAOublier || []);
}
async function ajouterFeuille(env, plage, ligne, plagesAOublier) {
  verifierPlageEcriture(plage);
  await appelSheets(env, "/values/" + encodeURIComponent(plage) + ":append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS", { values: [ligne] });
  await oublierFeuilles(env, plagesAOublier || []);
}
const MSG_LECTURE_SEULE = "Enregistré sur le serveur, mais pas dans la feuille : partagez le classeur en « Éditeur » avec le compte de service du serveur (intranet-general-serveur@intranet-general.iam.gserviceaccount.com) pour que les modifications y soient répercutées.";
async function lireFeuilleBrut(env, sub, plage) {
  const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/spreadsheets.readonly", sub);
  const res = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + (env.CLASSEUR_ID || CLASSEUR_PAR_DEFAUT) + "/values/" + encodeURIComponent(plage), { headers: { authorization: "Bearer " + jeton } });
  const j = await res.json();
  if (!res.ok) throw new Erreur("Lecture de la feuille refusée : " + (j.error?.message || res.status), 502);
  return j.values || [];
}
export async function envoyerMail(env, destinataire, sujet, corps) {
  const message = ["From: Intranet FSGGB <" + env.GMAIL_SENDER + ">", "To: " + destinataire, "Subject: =?utf-8?B?" + btoa(unescape(encodeURIComponent(sujet))) + "?=", "Content-Type: text/plain; charset=utf-8", "", corps].join("\r\n");
  const jeton = await jetonGmail(env);
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/" + encodeURIComponent(env.GMAIL_SENDER) + "/messages/send", {
    method: "POST", headers: { authorization: "Bearer " + jeton, "content-type": "application/json" }, body: JSON.stringify({ raw: b64url(enc.encode(message)) })
  });
  if (!res.ok) throw new Erreur("L'envoi a échoué (" + res.status + ").", 502);
}
async function envoyerCode(env, email, code) {
  await envoyerMail(env, email, "Votre code de connexion à l'intranet FSGGB : " + code,
    "Votre code de connexion à l'intranet FSGGB : " + code + "\n\nIl est valable 10 minutes et ne sert qu'une fois.\nSi vous n'êtes pas à l'origine de cette demande, ignorez simplement ce message.");
}
async function envoyerLienMagique(env, email, token) {
  const lien = (env.SITE_RETOUR || "https://intranet.fsggb.workers.dev/") + "?lien=" + encodeURIComponent(token);
  await envoyerMail(env, email, "Votre lien de connexion à l'intranet FSGGB",
    "Cliquez sur ce lien pour vous connecter à l'intranet (valable 15 minutes, usage unique) :\n" + lien + "\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez simplement ce message.");
}

// ---------- quota et anti-abus (D1 remplace CacheService + PropertiesService du compteur journalier) ----------
async function purgerCodesExpires(env) { await env.DB.prepare("DELETE FROM login_codes WHERE exp < ?1").bind(Date.now()).run(); }
async function quotaJour(env) {
  const jour = new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ
  const q = await env.DB.prepare("SELECT n FROM login_codes_quota WHERE jour = ?1").bind(jour).first();
  return { jour, n: q ? q.n : 0 };
}
async function quotaIncrementer(env, jour) {
  await env.DB.prepare("INSERT INTO login_codes_quota (jour, n) VALUES (?1, 1) ON CONFLICT(jour) DO UPDATE SET n = n + 1").bind(jour).run();
}

// ---------- routes ----------
export async function authRoute(req, env, url, json, erreur) {
  try {
    if (url.pathname === "/auth/google") {
      const r = await req.json().catch(() => ({}));
      if (!env.GOOGLE_CLIENT_ID) throw new Erreur("La connexion Google n'est pas encore activée.", 503);
      const info = await verifyGoogle(env, r.credential);
      const email = cleanEmail(info.email);
      // Accès ouvert (26/11) à tout compte Google vérifié par Google (« ACCÈS MEMBRE ») : seul un compte @fsggb.fr
      // réellement Google Workspace de la fédération (hd confirmé, pas seulement l'allure de l'adresse) devient
      // membre de la fédération (fsggb=true, donne accès aux applications « protege » : ChatGDB, bibliothèque…).
      // Le code par e-mail (/auth/code/*) reste lui réservé aux adresses @fsggb.fr, inchangé.
      const estMembreFede = estFsggb(env, email) && String(info.hd || "").toLowerCase() === (env.GOOGLE_DOMAINE || "fsggb.fr");
      const photo = /^https:\/\/[^\s"<>]{1,500}$/.test(String(info.picture || "")) ? info.picture : "";
      const token = await provisionner(env, email, info.name, true, photo, estMembreFede);
      return json(200, { ok: true, token, user: publicUser(await effectif(env, email)) });
    }
    if (url.pathname === "/auth/code/demander") {
      const r = await req.json().catch(() => ({}));
      const email = cleanEmail(r.email);
      if (!email) throw new Erreur("Adresse e-mail invalide.");   // n'importe quelle adresse : le code prouve qu'elle appartient à la personne (accès membre ; les droits de chef viennent de la feuille)
      if (await adminGoogleSeul(env, email)) throw new Erreur("Les comptes administrateur se connectent uniquement avec Google.");
      if (!(await verifierHumain(env, req, r.humain))) throw new Erreur(MSG_ROBOT, 403);
      await purgerCodesExpires(env);
      const existant = await env.DB.prepare("SELECT * FROM login_codes WHERE email = ?1").bind(email).first();
      const maintenant = Date.now();
      if (existant && maintenant - existant.envoye < 45000) throw new Erreur("Un code vient d'être envoyé : patientez un instant avant d'en demander un autre.");
      let demandes = 1, demandesDepuis = maintenant;
      if (existant && maintenant - existant.demandes_depuis < 3600000) { demandes = existant.demandes + 1; demandesDepuis = existant.demandes_depuis; if (demandes > 5) throw new Erreur("Trop de demandes pour cette adresse. Réessayez dans une heure."); }
      const { jour, n } = await quotaJour(env);
      if (n >= (+env.CODE_QUOTA_JOUR || 90)) throw new Erreur("Envoi de codes momentanément indisponible : réessayez un peu plus tard ou utilisez Google.");
      const code = ("000000" + (parseInt((await sha256(crypto.randomUUID() + crypto.randomUUID())).slice(0, 8), 16) % 1000000)).slice(-6);
      const sel = (await sha256(crypto.randomUUID())).slice(0, 16);
      await env.DB.prepare(
        "INSERT INTO login_codes (email, hash, sel, essais, envoye, demandes, demandes_depuis, exp) VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?7) " +
        "ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, sel = excluded.sel, essais = 0, envoye = excluded.envoye, demandes = excluded.demandes, demandes_depuis = excluded.demandes_depuis, exp = excluded.exp"
      ).bind(email, await sha256(sel + ":" + email + ":" + code), sel, maintenant, demandes, demandesDepuis, maintenant + 600000).run();
      await quotaIncrementer(env, jour);
      await envoyerCode(env, email, code);
      return json(200, { ok: true });
    }
    if (url.pathname === "/auth/code/verifier") {
      const r = await req.json().catch(() => ({}));
      const email = cleanEmail(r.email);
      if (!email || await adminGoogleSeul(env, email)) throw new Erreur("Adresse non autorisée pour cette connexion.");
      const c = await env.DB.prepare("SELECT * FROM login_codes WHERE email = ?1 AND exp > ?2").bind(email, Date.now()).first();
      if (!c) throw new Erreur("Code expiré ou inconnu : demandez-en un nouveau.");
      const code = String(r.code || "").replace(/\D/g, "");
      if (code.length !== 6) throw new Erreur("Le code comporte 6 chiffres.");
      if (c.essais >= 5) { await env.DB.prepare("DELETE FROM login_codes WHERE email = ?1").bind(email).run(); throw new Erreur("Trop d'essais : demandez un nouveau code."); }
      if (!egal(await sha256(c.sel + ":" + email + ":" + code), c.hash)) { await env.DB.prepare("UPDATE login_codes SET essais = essais + 1 WHERE email = ?1").bind(email).run(); throw new Erreur("Code incorrect."); }
      await env.DB.prepare("DELETE FROM login_codes WHERE email = ?1").bind(email).run();
      const token = await provisionner(env, email, "", false, "", estFsggb(env, email));
      return json(200, { ok: true, token, user: publicUser(await effectif(env, email)) });
    }
    if (url.pathname === "/auth/magic/demander") {
      const r = await req.json().catch(() => ({}));
      const email = cleanEmail(r.email);
      if (!email) throw new Erreur("Adresse e-mail invalide.");   // n'importe quelle adresse : le code prouve qu'elle appartient à la personne (accès membre ; les droits de chef viennent de la feuille)
      if (await adminGoogleSeul(env, email)) throw new Erreur("Les comptes administrateur se connectent uniquement avec Google.");
      await env.DB.prepare("DELETE FROM magic_links WHERE exp < ?1").bind(Date.now()).run();
      const existant = await env.DB.prepare("SELECT * FROM magic_links WHERE email = ?1 ORDER BY envoye DESC LIMIT 1").bind(email).first();
      const maintenant = Date.now();
      if (existant && maintenant - existant.envoye < 45000) throw new Erreur("Un lien vient d'être envoyé : patientez un instant avant d'en demander un autre.");
      let demandes = 1, demandesDepuis = maintenant;
      if (existant && maintenant - existant.demandes_depuis < 3600000) { demandes = existant.demandes + 1; demandesDepuis = existant.demandes_depuis; if (demandes > 5) throw new Erreur("Trop de demandes pour cette adresse. Réessayez dans une heure."); }
      const { jour, n } = await quotaJour(env);
      if (n >= (+env.CODE_QUOTA_JOUR || 90)) throw new Erreur("Envoi momentanément indisponible : réessayez un peu plus tard ou utilisez Google.");
      const token = (await sha256(crypto.randomUUID() + crypto.randomUUID() + Date.now())) + (await sha256(crypto.randomUUID()));
      await env.DB.prepare("DELETE FROM magic_links WHERE email = ?1").bind(email).run();
      await env.DB.prepare("INSERT INTO magic_links (hash, email, envoye, demandes, demandes_depuis, exp) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
        .bind(await sha256(token), email, maintenant, demandes, demandesDepuis, maintenant + 900000).run();
      await quotaIncrementer(env, jour);
      await envoyerLienMagique(env, email, token);
      return json(200, { ok: true });
    }
    if (url.pathname === "/auth/magic/verifier") {
      const r = await req.json().catch(() => ({}));
      const token = String(r.token || "");
      if (!token) throw new Erreur("Lien invalide.");
      const h = await sha256(token);
      const l = await env.DB.prepare("SELECT * FROM magic_links WHERE hash = ?1 AND exp > ?2").bind(h, Date.now()).first();
      if (!l) throw new Erreur("Ce lien a expiré ou a déjà servi : redemandez-en un.");
      await env.DB.prepare("DELETE FROM magic_links WHERE hash = ?1").bind(h).run();
      const token2 = await provisionner(env, l.email, "", false, "", estFsggb(env, l.email));
      return json(200, { ok: true, token: token2, user: publicUser(await effectif(env, l.email)) });
    }
    if (url.pathname === "/auth/me") {
      const r = await req.json().catch(() => ({}));
      const email = await sessionEmail(env, r.token);
      const moi = publicUser(await effectif(env, email));
      // Accès partagé par quelqu'un d'autre : la personne doit le voir en clair (qui partage, jusqu'à quand).
      try {
        const hp = await env.DB.prepare("SELECT h.expire, g.nom AS gn, u.nom AS un FROM habilitations h LEFT JOIN groupes g ON g.id = h.groupe_id LEFT JOIN unites u ON u.id = h.unite_id WHERE h.email = ?1 AND h.source = 'partage' AND (h.expire IS NULL OR h.expire > ?2)").bind(email, Date.now()).first();
        if (hp && moi) moi.partage = { par: hp.un || hp.gn || "l'équipe nationale", expire: hp.expire ? fr(hp.expire) : "" };
      } catch { /* sans incidence */ }
      return json(200, { ok: true, user: moi });
    }
    // ---- Connexion unifiée « libre » (voir docs/connexion-unifiee.md) ----
    if (url.pathname === "/auth/app/code") {   // appelée par la page d'autorisation du portail (personne connectée)
      const r = await req.json().catch(() => ({}));
      const email = await sessionEmail(env, r.token), origine = origineApp(r.origine), scopes = scopesApp(r.scopes);
      if (!origine) throw new Erreur("Adresse de retour non acceptée (https obligatoire, http seulement en local).", 400);
      if (!/^[A-Za-z0-9_-]{43}$/.test(String(r.challenge || ""))) throw new Erreur("Preuve (challenge) invalide.", 400);
      await tablesApp(env);
      const dej = await env.DB.prepare("SELECT scopes FROM app_autorisations WHERE email = ?1 AND origine = ?2").bind(email, origine).first();
      const accorde = new Set(dej ? String(dej.scopes).split(" ") : []);
      if (!r.consentir && !scopes.every(x => accorde.has(x))) return json(200, { ok: true, consentement: true, origine, scopes, nouveaux: scopes.filter(x => !accorde.has(x)) });
      if (r.consentir) {
        const tous = [...new Set([...accorde, ...scopes])].filter(Boolean).sort().join(" "), nom = String(r.nom || "").slice(0, 60), maintenant = Date.now();
        await env.DB.prepare("INSERT INTO app_autorisations (email, origine, scopes, nom, cree, maj) VALUES (?1, ?2, ?3, ?4, ?5, ?5) ON CONFLICT(email, origine) DO UPDATE SET scopes = ?3, nom = CASE WHEN ?4 <> '' THEN ?4 ELSE nom END, maj = ?5").bind(email, origine, tous, nom, maintenant).run();
      }
      const code = (await sha256(crypto.randomUUID() + crypto.randomUUID())) + (await sha256(crypto.randomUUID()));
      await env.DB.prepare("DELETE FROM app_codes WHERE exp < ?1").bind(Date.now()).run();
      await env.DB.prepare("INSERT INTO app_codes (hash, email, origine, challenge, scopes, exp) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(await sha256(code), email, origine, String(r.challenge), scopes.join(" "), Date.now() + 120000).run();
      return json(200, { ok: true, code });
    }
    if (url.pathname === "/auth/app/echanger") {   // appelée par l'application elle-même (de n'importe quelle origine) : code + verifier
      const r = await req.json().catch(() => ({}));
      await tablesApp(env);
      const e = await env.DB.prepare("DELETE FROM app_codes WHERE hash = ?1 RETURNING email, origine, challenge, scopes, exp").bind(await sha256(String(r.code || ""))).first();   // usage unique, même en cas d'erreur ensuite
      if (!e || e.exp < Date.now()) throw new Erreur("Ce code a expiré ou a déjà servi : recommencez la connexion.", 403);
      if ((await sha256b64url(String(r.verifier || ""))) !== e.challenge) throw new Erreur("Preuve invalide.", 403);
      const orig = req.headers.get("Origin") || "";
      if (e.origine !== "null" && orig !== e.origine) throw new Erreur("Ce code n'a pas été demandé pour ce site.", 403);
      if (e.origine === "null" && orig && orig !== "null") throw new Erreur("Ce code n'a pas été demandé pour ce site.", 403);
      const u = await getUser(env, e.email); if (!u) throw new Erreur("Compte introuvable.", 403);
      const jeton = (await sha256(crypto.randomUUID() + crypto.randomUUID())) + (await sha256(crypto.randomUUID())).slice(0, 16), duree = 24 * 3600000, maintenant = Date.now();   // 24 h : la page redemande l'identité au gestionnaire à chaque ouverture
      await env.DB.prepare("INSERT INTO app_jetons (hash, email, origine, scopes, cree, exp) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(await sha256(jeton), e.email, e.origine, e.scopes, maintenant, maintenant + duree).run();
      return json(200, { ok: true, jeton, user: publicUser(await effectif(env, e.email)), scopes: e.scopes.split(" "), origine: e.origine, expire: maintenant + duree });
    }
    if (url.pathname === "/auth/app/moi") {   // application (navigateur ou serveur) : « ce jeton est-il valide, et pour qui ? »
      const r = await req.json().catch(() => ({}));
      await tablesApp(env);
      const j = await env.DB.prepare("SELECT email, origine, scopes, exp FROM app_jetons WHERE hash = ?1").bind(await sha256(String(r.jeton || ""))).first();
      if (!j || j.exp < Date.now()) throw new Erreur("Session de l'application expirée : reconnectez-vous.", 401);
      const u = await getUser(env, j.email); if (!u) throw new Erreur("Compte introuvable.", 401);
      return json(200, { ok: true, user: publicUser(await effectif(env, j.email)), scopes: j.scopes.split(" "), origine: j.origine });
    }
    if (url.pathname === "/auth/app/deconnecter") {
      const r = await req.json().catch(() => ({}));
      await tablesApp(env);
      if (r.jeton) await env.DB.prepare("DELETE FROM app_jetons WHERE hash = ?1").bind(await sha256(String(r.jeton))).run();
      return json(200, { ok: true });
    }
    if (url.pathname === "/auth/app/liste") {   // « Mon compte » : applications autorisées par la personne
      const r = await req.json().catch(() => ({}));
      const email = await sessionEmail(env, r.token); await tablesApp(env);
      const { results } = await env.DB.prepare("SELECT origine, scopes, nom, cree, maj FROM app_autorisations WHERE email = ?1 ORDER BY maj DESC").bind(email).all();
      return json(200, { ok: true, applications: results.map(a => ({ origine: a.origine, nom: a.nom, scopes: String(a.scopes).split(" ").filter(Boolean), cree: a.cree, maj: a.maj })) });
    }
    if (url.pathname === "/auth/app/revoquer") {
      const r = await req.json().catch(() => ({}));
      const email = await sessionEmail(env, r.token); await tablesApp(env); const origine = String(r.origine || "").slice(0, 200);
      await env.DB.batch([env.DB.prepare("DELETE FROM app_autorisations WHERE email = ?1 AND origine = ?2").bind(email, origine), env.DB.prepare("DELETE FROM app_jetons WHERE email = ?1 AND origine = ?2").bind(email, origine)]);
      return json(200, { ok: true });
    }
    // ---- Échange de code à usage unique (SSO vers les applications hors domaine, dont Apps Script) ----
    // 1) Le portail, session ouverte, demande un code pour une application précise (« aud », à lister dans
    //    APPS_AUTORISEES : jamais une valeur libre, pour qu'un site tiers ne puisse pas s'en faire délivrer).
    // 2) Il envoie la personne vers l'application avec ?code=… ; 3) l'application (navigateur ou serveur, ex. Apps
    //    Script) appelle /auth/echange/valider avec ce code et le même aud : le code ne sert qu'une fois, 60 secondes.
    if (url.pathname === "/auth/echange/emettre") {
      const r = await req.json().catch(() => ({}));
      const email = await sessionEmail(env, r.token);
      const aud = String(r.aud || "");
      if (!appAutorisee(env, aud)) throw new Erreur("Application non autorisée.", 403);
      const code = (await sha256(crypto.randomUUID() + crypto.randomUUID())) + (await sha256(crypto.randomUUID()));
      await env.DB.prepare("DELETE FROM echanges WHERE exp < ?1").bind(Date.now()).run();
      await env.DB.prepare("INSERT INTO echanges (hash, email, aud, exp) VALUES (?1, ?2, ?3, ?4)").bind(await sha256(code), email, aud, Date.now() + 60000).run();
      return json(200, { ok: true, code, expire_dans: 60 });
    }
    if (url.pathname === "/auth/echange/valider") {
      const r = await req.json().catch(() => ({}));
      const code = String(r.code || ""), aud = String(r.aud || "");
      if (!code || !appAutorisee(env, aud)) throw new Erreur("Code ou application invalide.", 403);
      // Suppression et lecture en une seule instruction : deux appels simultanés ne peuvent pas le consommer deux fois.
      const e = await env.DB.prepare("DELETE FROM echanges WHERE hash = ?1 RETURNING email, aud, exp").bind(await sha256(code)).first();
      if (!e || e.exp < Date.now() || e.aud !== aud) throw new Erreur("Ce code a expiré ou a déjà servi.", 403);
      const u = await getUser(env, e.email);
      if (!u) throw new Erreur("Compte introuvable.", 403);
      const rep = { ok: true, user: publicUser(await effectif(env, e.email)) };
      if (r.session) rep.token = await nouvelleSession(env, e.email);   // applications web hors domaine : leur propre session
      return json(200, rep);
    }
    // Serveur à serveur (Apps Script, ancienne version du portail) : « ce jeton de session est-il valide, et pour qui ? ».
    // Ne renvoie que l'identité et le rôle effectif, jamais de données de la feuille.
    if (url.pathname === "/auth/session/valider") {
      const r = await req.json().catch(() => ({}));
      const email = await sessionEmail(env, r.token);
      const u = await effectif(env, email);
      if (!u) throw new Erreur("Compte introuvable.", 403);
      return json(200, { ok: true, user: publicUser(u) });
    }
    if (url.pathname === "/auth/logout") {
      const r = await req.json().catch(() => ({}));
      if (r.token) {
        const h = await sha256(String(r.token)), s = await env.DB.prepare("SELECT email FROM sessions WHERE hash = ?1").bind(h).first();
        await env.DB.prepare("DELETE FROM sessions WHERE hash = ?1").bind(h).run();
        if (s) { try { await tablesApp(env); await env.DB.prepare("DELETE FROM app_jetons WHERE email = ?1").bind(s.email).run(); } catch { /* sans importance */ } }   // déconnexion du portail = déconnexion des sites branchés
      }
      return json(200, { ok: true });
    }
    // Métadonnées des outils (nom/description/image/lien/visibilité) lues dans la feuille « base de données »
    // fournie par l'administrateur, via le compte de service (pas le compte personnel d'un administrateur) : lecture
    // publique, les données elles-mêmes (liste des outils) ne sont pas sensibles. SHEET_SUB est provisoire : à
    // ajuster si le compte usurpé n'a pas accès à la feuille (voir le commentaire au-dessus de lireFeuille).
    if (url.pathname === "/auth/outils") {
      // Outils de la fédération : feuille « Outils » du classeur, lue par le compte de service. Visibilité par outil :
      // « All » = tout membre de la fédération connecté (@fsggb.fr) ; « Equipe nationale » = ce rôle et au-dessus ;
      // autre valeur (une ou plusieurs, séparées par des virgules) = nom d'un groupe ou d'une unité (le chef ou le membre de cette portée).
      const r = await req.json().catch(() => ({}));
      // Visiteur sans compte (aucune session) : même site, même page ; il ne reçoit que les outils marqués « Public ».
      const invite = !r.token && !r.comme;
      const reel = invite ? "" : await sessionEmail(env, r.token);
      if (r.comme && !adminDonnees(env, reel)) throw new Erreur("Simulation réservée à l'administrateur.", 403);
      const email = r.comme ? cleanEmail(r.comme) : reel;
      let u = invite ? { email: "", role: "adherent", fsggb: 0 } : await effectif(env, email);
      if (!u && r.comme) { const h = await env.DB.prepare("SELECT role, groupe_id, unite_id FROM habilitations WHERE email = ?1 AND (expire IS NULL OR expire > " + Date.now() + ")").bind(email).first(); if (h) u = { email, role: h.role, groupe_id: h.groupe_id, unite_id: h.unite_id, fsggb: 1 }; }
      if (!u) throw new Erreur("Adresse inconnue.", 404);
      const role = normRole(u.role), membre = u.fsggb === undefined ? true : !!u.fsggb, admin = role === "admin";
      const g = u.groupe_id ? await env.DB.prepare("SELECT nom FROM groupes WHERE id = ?1").bind(u.groupe_id).first() : null;
      const un = u.unite_id ? await env.DB.prepare("SELECT nom FROM unites WHERE id = ?1").bind(u.unite_id).first() : null;
      const miens = new Set([g && slug(g.nom), un && slug(un.nom)].filter(Boolean));
      const visible = v => {
        if (admin) return true;
        const vals = String(v || "").split(/[,;]/).map(x => x.trim()).filter(Boolean);
        if (!vals.length) return false;   // visibilité vide : jamais montré par défaut
        return vals.some(x => { const k = slug(x); return k === "public" ? true : invite ? false : k === "all" ? true : k === "equipe-nationale" ? ROLES.indexOf(role) >= ROLES.indexOf("equipe_nationale") && membre : k === "chefs" ? ROLES.indexOf(role) >= ROLES.indexOf("chef_unite") && membre : k === "chefs-de-groupe" ? ROLES.indexOf(role) >= ROLES.indexOf("chef_groupe") && membre : k === "admin" ? false : miens.has(k); });
      };
      // La feuille « Outils » pilote la grille : A nom, B description, C image, D lien, E visibilité, F section, G ordre, H masqué,
      // I clé, J options (featured, crop). La feuille « Sections » donne l'ordre et la rangée des sections.
      const lignes = await lireFeuille(env, "", PLAGE_OUTILS);
      let feuilleSections = []; try { feuilleSections = await lireFeuille(env, "", PLAGE_SECTIONS); } catch {}
      const lien = l => /^https?:\/\//i.test(l) ? l : /^(?![a-z][a-z0-9+.-]*:)[\w.\/-]+(\?[\w=&%.\/-]*)?$/i.test(l) ? l : (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(l) ? "https://" + l : "");
      const piloteFeuille = lignes.some(l => String(l[5] || "").trim());
      // Feuille « Outils » pilote : seules les modifications en attente d'écriture dans la feuille (table dispo_attente) s'y superposent.
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS dispo_attente (cle TEXT PRIMARY KEY, nom TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', section TEXT NOT NULL DEFAULT '', ordre INTEGER)").run();
      const dispo = new Map((await env.DB.prepare("SELECT cle, nom, description, section, ordre FROM " + (piloteFeuille ? "dispo_attente" : "disposition")).all()).results.map(d => [d.cle, d]));
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS outil_modifs (cle TEXT PRIMARY KEY, nom TEXT, description TEXT, url TEXT, image TEXT, publique TEXT, masque INTEGER NOT NULL DEFAULT 0, maj INTEGER NOT NULL)").run();
      const modifs = new Map((await env.DB.prepare("SELECT * FROM outil_modifs").all()).results.map(m => [m.cle, m]));
      const cleDe = l => /^o:[a-z0-9-]{1,100}$/.test(String(l[8] || "").trim()) ? String(l[8]).trim() : "o:" + slug(l[0]);
      const oui = v => /^(1|oui|x|true|vrai|yes)$/i.test(String(v || "").trim());
      for (const l of lignes) { const m = modifs.get(cleDe(l)); if (m) { if (m.url) l[3] = m.url; if (m.image) l[2] = m.image; if (m.publique) l[4] = m.publique; if (m.nom) l[0] = m.nom; if (m.description) l[1] = m.description; if (m.masque) l[7] = "1"; } }
      const pilote = lignes.some(l => String(l[5] || "").trim());
      const outils = lignes.filter(l => l[0] && lien(String(l[3] || "").trim()) && visible(l[4]) && (admin || !oui(l[7])))
        .map(l => {
          const cle = cleDe(l), d = dispo.get(cle), opts = String(l[9] || "").toLowerCase();
          const titreSec = String(l[5] || "").trim(), secId = titreSec ? slug(titreSec) : "";
          const rel = !/^https?:\/\//i.test(String(l[3]).trim()) && lien(String(l[3]).trim()) === String(l[3]).trim();
          return { cle, nom: (d && d.nom) || String(l[0]).trim(), desc: (d && d.description) || l[1] || "", lien: lien(String(l[3]).trim()), image: String(l[2] || "").trim().slice(0, 300),
            masque: oui(l[7]), featured: /featured/.test(opts), crop: /crop/.test(opts), fede: /fede/.test(opts) || /^fede$/i.test(String(l[10] || "").trim()), fsspx: /fsspx/.test(opts) || /^fsspx$/i.test(String(l[10] || "").trim()), vignette: String(l[10] || "").trim().slice(0, 200), defaut: /defaut/.test(opts), local: rel,
            section: (d && d.section) || secId, sectionTitre: titreSec, ordre: d && d.ordre !== null && d.ordre !== undefined ? d.ordre : (parseInt(l[6], 10) || 0) };
        });
      const layout = { sections: [], apps: [] };
      feuilleSections.filter(x => x[0]).forEach((x, i) => layout.sections.push({ id: slug(x[0]), titre: String(x[0]).trim(), ligne: String(x[2] || "").trim() || "r-" + slug(x[0]), ordre: parseInt(x[1], 10) || i + 1 }));
      for (const o of outils) if (o.sectionTitre && !layout.sections.some(x => x.id === slug(o.sectionTitre))) layout.sections.push({ id: slug(o.sectionTitre), titre: o.sectionTitre, ligne: "r-" + slug(o.sectionTitre), ordre: 99 });
      for (const [cle, d] of dispo) { const x = layout.sections.find(y => y.id === cle.slice(2)); if (cle.startsWith("s:")) { if (x) { x.titre = d.nom || x.titre; x.ligne = d.section || x.ligne; x.ordre = d.ordre; } else if (!pilote) layout.sections.push({ id: cle.slice(2), titre: d.nom, ligne: d.section, ordre: d.ordre }); } else if (cle.startsWith("a:") && !pilote) layout.apps.push({ id: cle.slice(2), nom: d.nom, desc: d.description, section: d.section, ordre: d.ordre }); }
      return json(200, { ok: true, outils, layout, pilote });
    }
    // ---- Portée de lecture des données du registre (appelé par le Worker « donnees ») ----
    // Renvoie ce que la personne a le droit de voir : administrateur des données (DONNEES_ADMINS) = tout ; chef de groupe =
    // son groupe ; chef d'unité = son unité ; tout autre profil = rien. Seul un administrateur peut demander « comme »
    // (voir ce que verrait une autre adresse) : la portée simulée est calculée exactement comme pour la vraie personne.
    if (url.pathname === "/auth/portee") {
      const r = await req.json().catch(() => ({}));
      const reel = await sessionEmail(env, r.token);
      if (r.comme && !adminDonnees(env, reel)) throw new Erreur("Simulation réservée à l'administrateur.", 403);
      return json(200, { ok: true, reel, admin_reel: adminDonnees(env, reel), ...(await porteeDonnees(env, r.comme ? cleanEmail(r.comme) : reel)), simule: !!r.comme });
    }
    // Profil d'une adresse, pour qu'un administrateur voie TOUT le site comme cette personne (lecture seule : le serveur
    // n'accepte « comme » que sur des lectures, jamais sur une écriture). Réservé à DONNEES_ADMINS.
    if (url.pathname === "/auth/profil") {
      const r = await req.json().catch(() => ({}));
      const reel = await sessionEmail(env, r.token);
      if (!adminDonnees(env, reel)) throw new Erreur("Simulation réservée à l'administrateur.", 403);
      const email = cleanEmail(r.comme);
      let u = await effectif(env, email);
      if (!u) {
        const h = await env.DB.prepare("SELECT role, groupe_id, unite_id FROM habilitations WHERE email = ?1 AND (expire IS NULL OR expire > " + Date.now() + ")").bind(email).first();
        u = { email, role: h ? h.role : "adherent", name: "", google: 0, picture: "", fsggb: estFsggb(env, email) ? 1 : 0, groupe_id: h ? h.groupe_id : null, unite_id: h ? h.unite_id : null };
      }
      const g = u.groupe_id ? await env.DB.prepare("SELECT nom FROM groupes WHERE id = ?1").bind(u.groupe_id).first() : null;
      const un = u.unite_id ? await env.DB.prepare("SELECT nom FROM unites WHERE id = ?1").bind(u.unite_id).first() : null;
      const h = await env.DB.prepare("SELECT 1 AS x FROM habilitations WHERE email = ?1 AND (expire IS NULL OR expire > " + Date.now() + ")").bind(email).first();
      return json(200, { ok: true, user: { ...publicUser(u), simule: true }, groupe_nom: g ? g.nom.trim() : "", unite_nom: un ? un.nom.trim() : "", connu: !!(await env.DB.prepare("SELECT 1 AS x FROM users WHERE email = ?1").bind(email).first()), chef: !!h });
    }
    // Adresses qu'un administrateur peut simuler : les accès chef déduits de la feuille « Groupes et unités ».
    if (url.pathname === "/auth/habilites") {
      const r = await req.json().catch(() => ({}));
      if (!adminDonnees(env, await sessionEmail(env, r.token))) throw new Erreur("Réservé à l'administrateur.", 403);
      const { results } = await env.DB.prepare("SELECT h.email, h.role, h.personne, h.source, h.expire, g.nom AS groupe, u.nom AS unite FROM habilitations h LEFT JOIN groupes g ON g.id = h.groupe_id LEFT JOIN unites u ON u.id = h.unite_id ORDER BY g.nom, u.nom, h.email").all();
      return json(200, { ok: true, habilites: results });
    }
    // ---- Entrées ajoutées par l'administrateur (applications, documentation), chacune avec SON public ----
    // Le filtrage se fait ICI, côté serveur : une entrée qui ne concerne pas la personne ne lui est jamais envoyée (ni son
    // nom, ni son adresse, ni la liste de ceux qui la voient). Seul l'administrateur reçoit aussi le public de chaque entrée.
    if (url.pathname === "/auth/entrees") {
      const r = await req.json().catch(() => ({}));
      const reel = await sessionEmail(env, r.token);
      if (r.comme && !adminDonnees(env, reel)) throw new Erreur("Simulation réservée à l'administrateur.", 403);
      const section = SECTIONS.includes(r.section) ? r.section : ""; if (!section) throw new Erreur("Section inconnue.");
      const p = await profilVue(env, r.comme ? cleanEmail(r.comme) : reel);
      const admin = !r.comme && p.role === "admin";
      const { results } = await env.DB.prepare("SELECT id, nom, description, url, audience FROM entrees WHERE section = ?1 ORDER BY nom").bind(section).all();
      const vues = results.filter(e => admin || audienceVisible(p, e.audience));
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS dispo_attente (cle TEXT PRIMARY KEY, nom TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', section TEXT NOT NULL DEFAULT '', ordre INTEGER)").run();
      const dispo = new Map((await env.DB.prepare("SELECT cle, section, ordre FROM disposition UNION ALL SELECT cle, section, ordre FROM dispo_attente").all()).results.map(d => [d.cle, d]));
      const pos = e => { const d = dispo.get("e:" + e.id); return { cle: "e:" + e.id, section: d ? d.section : "", ordre: d ? d.ordre : null }; };
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS outil_modifs (cle TEXT PRIMARY KEY, nom TEXT, description TEXT, url TEXT, image TEXT, publique TEXT, masque INTEGER NOT NULL DEFAULT 0, maj INTEGER NOT NULL)").run();
      const imgs = new Map((await env.DB.prepare("SELECT cle, image FROM outil_modifs WHERE cle LIKE 'e:%'").all()).results.map(m => [m.cle, m.image || ""]));
      return json(200, { ok: true, admin, entrees: vues.map(e => admin ? { ...e, audience: e.audience.split(","), image: imgs.get("e:" + e.id) || "", ...pos(e) } : { id: e.id, nom: e.nom, description: e.description, url: e.url, image: imgs.get("e:" + e.id) || "", ...pos(e) }) });
    }
    if (url.pathname === "/auth/entree/ecrire") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const section = SECTIONS.includes(r.section) ? r.section : ""; if (!section) throw new Erreur("Section inconnue.");
      const nom = String(r.nom || "").trim().slice(0, 60); if (!nom) throw new Erreur("Donnez un nom.");
      const desc = String(r.description || "").trim().slice(0, 200);
      const lien = String(r.url || "").trim(); if (!/^https:\/\/[^\s"'<>\\]{3,1500}$/.test(lien)) throw new Erreur("L'adresse doit commencer par https://.");
      const aud = [...new Set((Array.isArray(r.audience) ? r.audience : []).map(String))].slice(0, 12);
      if (!aud.length) throw new Erreur("Choisissez qui est concerné.");
      for (const a of aud) {
        if (/^(all|chef_unite|chef_groupe|equipe_nationale|admin)$/.test(a)) continue;
        if (a.startsWith("g:") && await env.DB.prepare("SELECT 1 FROM groupes WHERE id = ?1").bind(a.slice(2)).first()) continue;
        if (a.startsWith("u:") && await env.DB.prepare("SELECT 1 FROM unites WHERE id = ?1").bind(a.slice(2)).first()) continue;
        throw new Erreur("Public inconnu : " + a.slice(0, 40));
      }
      // Nouvelle application : elle est ajoutée à la feuille « Outils » (la feuille pilote la grille) ; sinon, secours : base du serveur.
      if (section === "outils" && !r.id) {
        try {
          const NOMS = { all: "All", chef_unite: "Chefs", chef_groupe: "Chefs de groupe", equipe_nationale: "Equipe nationale", admin: "Admin" };
          const vis = [];
          for (const a of aud) {
            if (NOMS[a]) vis.push(NOMS[a]);
            else if (a.startsWith("g:")) { const g = await env.DB.prepare("SELECT nom FROM groupes WHERE id = ?1").bind(a.slice(2)).first(); if (g) vis.push(g.nom); }
            else if (a.startsWith("u:")) { const u = await env.DB.prepare("SELECT nom FROM unites WHERE id = ?1").bind(a.slice(2)).first(); if (u) vis.push(u.nom); }
          }
          const brut = await lireFeuilleBrut(env, "", PLAGE_OUTILS), titre = String(r.sectionTitre || "").trim().slice(0, 60);
          const cles = new Set(brut.map(l => (/^o:/.test(String(l[8] || "").trim()) ? String(l[8]).trim() : "o:" + slug(l[0]))));
          let cle = "o:" + (slug(nom) || "outil"), k = 1; while (cles.has(cle)) cle = "o:" + slug(nom).slice(0, 90) + "-" + (++k);
          const ordre = Math.max(0, ...brut.filter(l => String(l[5] || "").trim() === titre).map(l => parseInt(l[6], 10) || 0)) + 1;
          await ajouterFeuille(env, "Outils!A:J", [nom, desc, String(r.image || "").trim().slice(0, 300), lien, vis.join(", ") || "All", titre, ordre, "", cle, ""], [PLAGE_OUTILS]);
          return json(200, { ok: true, id: cle.slice(2), cle });
        } catch (e) { if (!(e instanceof Erreur) || e.message !== "LECTURE_SEULE") throw e; }
      }
      const id = /^[a-z0-9-]{3,80}$/.test(String(r.id || "")) && await env.DB.prepare("SELECT 1 FROM entrees WHERE id = ?1").bind(r.id).first() ? r.id : (slug(nom) || "entree") + "-" + (await sha256(crypto.randomUUID())).slice(0, 6);
      await env.DB.prepare("INSERT INTO entrees (id, section, nom, description, url, audience, maj) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(id) DO UPDATE SET section = excluded.section, nom = excluded.nom, description = excluded.description, url = excluded.url, audience = excluded.audience, maj = excluded.maj")
        .bind(id, section, nom, desc, lien, aud.join(","), Date.now()).run();
      return json(200, { ok: true, id });
    }
    // Disposition (section, ordre, nom/description affichés) des outils dynamiques : stockée À PART de la mise en page partagée,
    // et renvoyée seulement avec les outils que la personne peut voir (aucune fuite d'un outil restreint).
    if (url.pathname === "/auth/outils/disposer") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const items = Array.isArray(r.items) ? r.items.slice(0, 300) : [];
      await journaliserAction(env, await sessionEmail(env, r.token), "disposition", { n: items.length });
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS dispo_attente (cle TEXT PRIMARY KEY, nom TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', section TEXT NOT NULL DEFAULT '', ordre INTEGER)").run();
      const lot = [];
      for (const it of items) {
        const cle = String(it.cle || ""); if (!/^[oeas]:[a-z0-9-]{1,100}$/.test(cle)) throw new Erreur("Outil inconnu : " + cle.slice(0, 40));
        const sec = String(it.section || "").slice(0, 60); if (sec && !/^[a-z0-9-]{1,60}$/.test(sec)) throw new Erreur("Section invalide.");
        const nomLibre = cle.startsWith("o:") || cle.startsWith("a:") || cle.startsWith("s:");
        lot.push(env.DB.prepare("INSERT INTO dispo_attente (cle, nom, description, section, ordre) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(cle) DO UPDATE SET nom = excluded.nom, description = excluded.description, section = excluded.section, ordre = excluded.ordre")
          .bind(cle, nomLibre ? String(it.nom || "").trim().slice(0, 60) : "", (cle.startsWith("o:") || cle.startsWith("a:")) ? String(it.description || "").trim().slice(0, 200) : "", sec, Math.max(0, Math.min(999, parseInt(it.ordre, 10) || 0))));
      }
      for (const c of (Array.isArray(r.supprimer) ? r.supprimer.slice(0, 50) : [])) if (/^s:[a-z0-9-]{1,60}$/.test(String(c))) lot.push(env.DB.prepare("DELETE FROM dispo_attente WHERE cle = ?1").bind(String(c)));
      if (lot.length) await env.DB.batch(lot);
      // Répercussion dans la feuille (sections, ordre, noms) ; si elle n'est pas modifiable, la disposition reste gardée sur le serveur.
      let avertissement;
      try {
        const titres = new Map(items.filter(it => String(it.cle).startsWith("s:")).map(it => [String(it.cle).slice(2), String(it.nom || "").trim()]));
        const rangs = new Map();
        const secs = items.filter(it => String(it.cle).startsWith("s:")).sort((x, y) => (+x.ordre || 0) - (+y.ordre || 0));
        secs.forEach(it => { if (!rangs.has(it.section)) rangs.set(it.section, "r" + (rangs.size + 1)); });
        const brut = await lireFeuilleBrut(env, "", PLAGE_OUTILS), data = [];
        for (const it of items) {
          const cle = String(it.cle); if (!cle.startsWith("o:")) continue;
          const i = brut.findIndex(l => (/^o:/.test(String(l[8] || "").trim()) ? String(l[8]).trim() : "o:" + slug(l[0])) === cle); if (i < 0) continue;
          const n = i + 2, l = brut[i];
          data.push({ range: "Outils!A" + n + ":B" + n, values: [[String(it.nom || l[0] || "").trim(), String(it.description !== undefined ? it.description : l[1] || "").trim()]] });
          data.push({ range: "Outils!F" + n + ":G" + n, values: [[titres.get(String(it.section)) || l[5] || "", Math.max(0, Math.min(999, parseInt(it.ordre, 10) || 0)) + 1]] });
        }
        if (secs.length) {   // on réécrit la plage en la complétant de lignes vides : jamais d'effacement avant l'écriture
          let avant = 0; try { avant = (await lireFeuilleBrut(env, "", PLAGE_SECTIONS)).length; } catch {}
          const lignes = secs.map((it, k) => [String(it.nom || "").trim(), k + 1, rangs.get(it.section)]);
          while (lignes.length < avant) lignes.push(["", "", ""]);
          data.push({ range: "Sections!A2:C" + (lignes.length + 1), values: lignes });
        }
        if (data.length) {
          await ecrireFeuille(env, data, [PLAGE_OUTILS, PLAGE_SECTIONS]);
          await env.DB.prepare("DELETE FROM dispo_attente").run();
        }
      } catch (e) { if (e instanceof Erreur && e.message === "LECTURE_SEULE") avertissement = MSG_LECTURE_SEULE; else console.log("disposer feuille: " + (e && e.message)); }
      return json(200, { ok: true, n: lot.length, avertissement });
    }
    // Contenu d'une rubrique de Documentation, DÉJÀ FILTRÉ selon la personne (rôle, groupe, unité). Simulation : admin seulement.
    if (url.pathname === "/auth/rubrique") {
      const r = await req.json().catch(() => ({}));
      const reel = await sessionEmail(env, r.token);
      if (r.comme && !adminDonnees(env, reel)) throw new Erreur("Simulation réservée à l'administrateur.", 403);
      const email = r.comme ? cleanEmail(r.comme) : reel, def = await defDe(env, String(r.rubrique || ""));
      if (!def) throw new Erreur("Rubrique inconnue.", 404);
      const p = await profilVue(env, email), rang = ROLES.indexOf(p.role);
      if (!p.membre || rang < ROLES.indexOf(def.min)) throw new Erreur("Cette rubrique ne vous est pas destinée.", 403);
      const brut = await lireFeuille(env, "", "'" + def.feuille + "'!" + def.plage);
      let portee = null; if (def.portee && p.role !== "admin" && rang < ROLES.indexOf("equipe_nationale")) { portee = await porteeDonnees(env, email); if (portee.acces === "aucun") throw new Erreur("Cette rubrique ne vous est pas destinée.", 403); }
      // Branches : un chef d'unité ne voit que les documents de sa branche (jaune : meute, clairière ; verte : troupe, compagnie ; rouge : clan, feu) et ceux de « Toutes ».
      let branche = "";
      if (def.cols.includes("branches") && rang < ROLES.indexOf("chef_groupe")) { const pp = await porteeDonnees(env, email), un = slug(pp.unite || ""); branche = /meute|clairiere|louveteau|louvette/.test(un) ? "jaune" : /troupe|compagnie|scout|guide/.test(un) ? "verte" : /clan|feu|routier/.test(un) ? "rouge" : ""; }
      const iBr = def.cols.indexOf("branches");
      const sortie = def.sortie || def.cols;
      const numero = new Map(brut.map((l, i) => [l, i + 2]));   // numéro de ligne dans la feuille (pour la modification par l'administrateur)
      const lignes = brut.filter(l => l.some(c => String(c || "").trim())).filter(l => !def.filtre || def.filtre(l, rang)).filter(l => { if (!branche || iBr < 0) return true; const b = slug(l[iBr] || ""); return !b || b === "toutes" || b.includes(branche); }).filter(l => {
        if (!portee || portee.acces === "tout") return true;
        const g = slug(l[0]), u = slug(l[1]);   // « Lieux de camp » : Groupe, Unité en colonnes A et B
        return g === portee.gk && (portee.acces === "groupe" || u === portee.uk);
      }).map(l => { const o = {}; def.cols.forEach((c, i) => { if (sortie.includes(c)) o[c] = String(l[i] === undefined ? "" : l[i]).trim().slice(0, 4000); }); if (p.role === "admin" && !r.comme) o._n = numero.get(l); if (o.lien !== undefined) o.lien = lienHttps(o.lien); if (o.video !== undefined) o.video = lienHttps(o.video); return o; });
      for (const o of lignes) {   // jetons de miniature (1re page) pour les revues et les documents du Drive
        if (r.rubrique === "Revues" && /^Revues_Files_\/[^/]+$/i.test(o.fichier || "")) o.mini = await signerMini(env, "p:" + o.fichier);
        else if ((r.rubrique === "Administratif" || r.rubrique === "Formulaires") && idDrive(o.lien)) o.mini = await signerMini(env, "i:" + idDrive(o.lien));
      }
      return json(200, { ok: true, rubrique: r.rubrique, colonnes: sortie, lignes, portee: portee ? portee.acces : "tout" });
    }
    // Textes de l'interface modifiables par l'administrateur (double-clic) : « texte d'origine » → « texte affiché ».
    // Lecture ouverte (ce sont des libellés, rien de sensible) ; écriture réservée à l'administrateur.
    // Lecture du « portail » : plus de disposition partagée à lire (la feuille « Outils » pilote la grille) ; renvoie seulement si la personne est administratrice.
    if (url.pathname === "/auth/portail/lire") {
      const r = await req.json().catch(() => ({}));
      let admin = false; try { const email = await sessionEmail(env, r.token); const u = await effectif(env, email); admin = !!u && normRole(u.role) === "admin"; } catch {}
      return json(200, { ok: true, admin, portail: null });
    }
    // Partage aux assistants : chaque membre partage SON propre accès professionnel avec les adresses de son choix, pour une durée facultative.
    // Les personnes choisies se connectent avec leur adresse (officielle ou personnelle) et ont les mêmes droits que lui ; elles ne peuvent pas repartager.
    if (url.pathname === "/auth/assistants" || url.pathname === "/auth/assistants/ajouter" || url.pathname === "/auth/assistants/retirer") {
      const r = await req.json().catch(() => ({}));
      const reel = await sessionEmail(env, r.token), u = await effectif(env, reel);
      const role = u ? normRole(u.role) : "adherent";
      const h = await env.DB.prepare("SELECT source FROM habilitations WHERE email = ?1 AND (expire IS NULL OR expire > " + Date.now() + ")").bind(reel).first();
      const peutPartager = (PARTAGEABLES.includes(role) || role === "admin") && !(h && h.source === "partage");
      const roleDonne = role === "admin" ? "equipe_nationale" : role;
      const gv = u && u.groupe_id ? await env.DB.prepare("SELECT nom FROM groupes WHERE id = ?1").bind(u.groupe_id).first() : null, uv = u && u.unite_id ? await env.DB.prepare("SELECT nom FROM unites WHERE id = ?1").bind(u.unite_id).first() : null;
      const gnom = role === "admin" ? "" : gv ? gv.nom : "", unom = role === "admin" ? "" : uv ? uv.nom : "";
      const norm = t => String(t || "").trim().replace(/\s+/g, " ").toLowerCase();
      const sontLesMiens = x => role === "admin" || (norm(x.groupe) === norm(gnom) && norm(x.unite) === norm(unom));   // administrateur : toutes les lignes ; sinon même groupe et même unité que moi (B et C)   // même groupe et même unité que moi (colonnes B et C)   // l'administrateur partage un accès « équipe nationale » (toutes les données, sans les droits d'administration)
      if (url.pathname === "/auth/assistants") {
        const rows = (await lignesAssistants(env).catch(() => [])).filter(sontLesMiens);
        return json(200, { ok: true, peut: peutPartager, role, motif: peutPartager ? "" : (role === "admin" ? "Les droits d'administrateur ne se partagent pas." : h && h.source === "partage" ? "Un accès partagé ne peut pas être repartagé." : "Votre profil n'a pas d'accès à partager."), assistants: rows.map(x => ({ mail: x.mail, nom: x.nom, prenom: x.prenom, expire: x.expire, termine: !!x.expire && x.expire < Date.now(), date: x.date })) });
      }
      if (!peutPartager) throw new Erreur("Vous ne pouvez pas partager votre accès.", 403);
      const mail = cleanEmail(r.mail);
      const rows = (await lignesAssistants(env)).filter(sontLesMiens);
      if (url.pathname === "/auth/assistants/ajouter") {
        if (mail === reel) throw new Erreur("C'est déjà votre adresse.");
        if (rows.length >= 20) throw new Erreur("20 personnes au plus.");
        if (rows.some(x => x.mail === mail && (role !== "admin" || (!x.groupe && !x.unite)))) throw new Erreur("Cette adresse est déjà dans votre liste (retirez-la d'abord pour changer la date).");
        let fin = null; if (r.expire) { fin = dateFin(String(r.expire)); if (!fin || fin < Date.now() || fin > Date.now() + 400 * 86400000) throw new Erreur("Date de fin invalide (dans le futur, un an au plus)."); }
                try { await ajouterFeuille(env, "'Partage aux assistants'!A:G", [new Date().toLocaleDateString("fr-FR"), gnom, unom, mail, String(r.nom || "").trim().slice(0, 60), String(r.prenom || "").trim().slice(0, 60), fin ? fr(fin) : ""], [PLAGE_ASSISTANTS]); }
        catch (e) { if (e instanceof Erreur && e.message === "LECTURE_SEULE") throw new Erreur("Le serveur ne peut pas écrire dans la feuille : elle doit être partagée avec lui en « Éditeur »."); throw e; }
        const ex = await env.DB.prepare("SELECT role FROM habilitations WHERE email = ?1").bind(mail).first();
        if (!ex || ROLES.indexOf(roleDonne) > ROLES.indexOf(ex.role)) await env.DB.prepare("INSERT INTO habilitations (email, role, groupe_id, unite_id, maj, expire, source) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'partage') ON CONFLICT(email) DO UPDATE SET role = excluded.role, groupe_id = excluded.groupe_id, unite_id = excluded.unite_id, maj = excluded.maj, expire = excluded.expire, source = 'partage'").bind(mail, roleDonne, u.groupe_id || null, roleDonne === "chef_unite" ? (u.unite_id || null) : null, Date.now(), fin).run();
        await journaliserAction(env, reel, "partage+", { mail, jusqu_au: fin ? fr(fin) : "sans limite" });
        return json(200, { ok: true });
      }
      const ligne = rows.find(x => x.mail === mail); if (!ligne) throw new Erreur("Cette personne n'est pas dans votre liste.", 404);
      await ecrireFeuille(env, [{ range: "'Partage aux assistants'!A" + ligne.n + ":G" + ligne.n, values: [["", "", "", "", "", "", ""]] }], [PLAGE_ASSISTANTS]);
      await env.DB.prepare("DELETE FROM habilitations WHERE email = ?1 AND source = 'partage'").bind(mail).run();
      await journaliserAction(env, reel, "partage-", { mail });
      return json(200, { ok: true });
    }
    // Administration : tous les comptes de la fédération (feuille + comptes ouverts) et, pour chacun, ce à quoi il a droit.
    // Vue « Accès de la fédération » : exactement la feuille « Groupes et unités » (une ligne = une personne, avec ses adresses officielle et personnelle),
    // rangée par groupe puis unité ; les accès partagés apparaissent sous la personne qui les a donnés ; les comptes hors feuille (administrateurs…) à part.
    // Synthèse des droits pour l'administrateur : pour chaque profil (visiteur, membre, chef d'unité…), ce qu'il voit — pages, rubriques de
    // documentation, outils, données d'inscription. Calculée à partir des mêmes règles que le reste du site (feuille Outils, feuille Menu, rubriques).
    if (url.pathname === "/auth/admin/droits") {
      await requireAdmin(env, (await req.json().catch(() => ({}))).token);
      // Profils : visiteur (sans compte), externe (compte non @fsggb.fr), puis les rôles de la fédération.
      const PROFILS = [
        { id: "visiteur", nom: "Visiteur", note: "sans compte" }, { id: "externe", nom: "Compte externe", note: "adresse hors fédération" },
        { id: "adherent", nom: "Adhérent", note: "adresse @fsggb.fr" }, { id: "chef_unite", nom: "Chef d’unité" }, { id: "chef_groupe", nom: "Chef de groupe" },
        { id: "equipe_nationale", nom: "Équipe nationale" }, { id: "admin", nom: "Administrateur" }
      ];
      const rang = id => id === "visiteur" || id === "externe" ? -1 : ROLES.indexOf(id);   // rang dans ROLES ; -1 : pas membre de la fédération
      const membre = id => id !== "visiteur" && id !== "externe";
      const atLeast = (id, r) => membre(id) && rang(id) >= ROLES.indexOf(r);
      // Valeur de cellule : "oui" | "non" | "selon" (selon le groupe ou l'unité de la personne)
      const ligne = (groupe, nom, detail, f) => ({ groupe, nom, detail: detail || "", acces: PROFILS.map(pr => f(pr.id)) });
      const lignes = [];
      // Pages
      lignes.push(ligne("Pages", "Accueil", "", () => "oui"), ligne("Pages", "Outils", "Selon la visibilité de chaque outil (ci-dessous)", () => "oui"),
        ligne("Pages", "Documentation", "Rubriques selon le profil (ci-dessous)", id => membre(id) ? "oui" : "non"),
        ligne("Pages", "Inscriptions", "Fiches des jeunes : dans la limite du groupe ou de l’unité", id => atLeast(id, "chef_unite") ? (id === "admin" || id === "equipe_nationale" ? "oui" : "selon") : "non"),
        ligne("Pages", "Partage aux assistants", "Donner un accès limité dans le temps", id => atLeast(id, "chef_unite") ? "oui" : "non"),
        ligne("Pages", "ChatGDB (assistant IA)", "", id => atLeast(id, "chef_unite") ? "oui" : "non"),
        ligne("Pages", "Administration", "Accès, données, simulation, historique", id => id === "admin" ? "oui" : "non"),
        ligne("Pages", "Modifier l’interface (mode édition)", "Ordinateur seulement", id => id === "admin" ? "oui" : "non"));
      // Données d'inscription (ce que voit chacun)
      lignes.push(ligne("Données d’inscription", "Mineurs, majeurs, camps, cotisations", "Chef d’unité : son unité · chef de groupe : son groupe · équipe nationale et administrateur : tout", id => id === "admin" || id === "equipe_nationale" ? "oui" : atLeast(id, "chef_unite") ? "selon" : "non"));
      // Rubriques de documentation (feuille Menu + règles de chaque rubrique)
      const menu = await lireFeuille(env, "", "Menu!A2:E100").catch(() => []);
      const audience = v => { const k = slug(v || "all") || "all"; return k === "all" ? "adherent" : k === "equipe-nationale" ? "equipe_nationale" : "admin"; };
      const vus = new Set();
      menu.filter(l => l[0] === "Documentation" && l[1]).forEach(l => {
        const nom = String(l[1]).trim(); if (vus.has(nom)) return; vus.add(nom);
        const def = RUBRIQUES[nom], min1 = audience(l[4]), min2 = def ? def.min : "adherent";
        const min = ROLES.indexOf(min1) > ROLES.indexOf(min2) ? min1 : min2;
        lignes.push(ligne("Documentation", nom, min === "adherent" ? "Tous les membres" : "À partir de : " + min.replace("_", " "), id => atLeast(id, min) ? "oui" : "non"));
      });
      // La page Documentation n'est « oui » que si au moins une rubrique est ouverte au profil ; sinon « selon » (documents partagés individuellement).
      const doc = lignes.find(l => l.groupe === "Pages" && l.nom === "Documentation");
      if (doc) doc.acces = doc.acces.map((a, i) => a === "oui" && !lignes.some(l => l.groupe === "Documentation" && l.acces[i] === "oui") ? "selon" : a);
      // Outils (feuille Outils) : visibilité « Public », « All », « Equipe nationale », « Chefs », ou noms de groupes/unités
      const outils = await lireFeuille(env, "", PLAGE_OUTILS).catch(() => []);
      outils.filter(l => String(l[0] || "").trim() && String(l[7] || "").trim() === "").forEach(l => {
        const vals = String(l[4] || "").split(/[,;]/).map(x => slug(x.trim())).filter(Boolean);
        const f = id => {
          if (id === "admin") return "oui";
          let r = "non";
          for (const k of vals) {
            if (k === "public") return "oui";
            if (k === "all" && id !== "visiteur") return "oui";
            if (k === "equipe-nationale" && atLeast(id, "equipe_nationale")) return "oui";
            if (k === "chefs" && atLeast(id, "chef_unite")) return "oui";
            if (k === "chefs-de-groupe" && atLeast(id, "chef_groupe")) return "oui";
            if (!["public", "all", "equipe-nationale", "chefs", "chefs-de-groupe", "admin"].includes(k) && membre(id)) r = "selon";   // un groupe ou une unité précise
          }
          return r;
        };
        lignes.push(ligne("Outils", String(l[0]).trim(), "Visibilité dans la feuille : " + (String(l[4] || "").trim() || "(vide : personne)"), f));
      });
      // Effectifs par profil (comptes ouverts)
      const { results } = await env.DB.prepare("SELECT role, fsggb, COUNT(*) AS n FROM users GROUP BY role, fsggb").all();
      const eff = {}; for (const r of results) { const id = r.fsggb ? normRole(r.role) : "externe"; eff[id] = (eff[id] || 0) + r.n; }
      return json(200, { ok: true, profils: PROFILS.map(pr => ({ ...pr, comptes: eff[pr.id] || 0 })), lignes });
    }
    if (url.pathname === "/auth/admin/arbre") {
      const r = await req.json().catch(() => ({})); await requireAdmin(env, r.token);
      const brut = await lireFeuilleBrut(env, "", "'Groupes et unités'!A1:L3000"), ent = (brut[0] || []).map(x => String(x || "").trim());
      const ix = n => ent.indexOf(n), iG = ix("Groupe"), iU = ix("Unité"), iM = ix("Mail"), iP = ix("Mail perso"), iA = ix("Mail (l ancien)"), iN = ix("Nom"), iPr = ix("Prénom");
      const users = new Map((await env.DB.prepare("SELECT email, role, name, google, created FROM users").all()).results.map(u => [u.email, u]));
      let ass = []; try { ass = await lignesAssistants(env); } catch {}
      const mailOk = m => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m) ? m : "";
      const groupes = new Map(), dansFeuille = new Set(), parMail = new Map();
      for (let i = 1; i < brut.length; i++) {
        const l = brut[i] || [], g = String(l[iG] || "").trim(), u = String(l[iU] || "").trim();
        const mails = [[iM, "officielle"], [iP, "personnelle"], [iA, "ancienne"]].map(([k, t]) => [k >= 0 ? mailOk(String(l[k] || "").trim().toLowerCase()) : "", t]).filter(x => x[0]);
        if (!g || !u || !mails.length) continue;
        const chefGroupe = /:\s*groupe$/i.test(u), roleFeuille = chefGroupe ? "chef_groupe" : "chef_unite";
        const personne = { nom: [iPr >= 0 ? l[iPr] : "", iN >= 0 ? l[iN] : ""].map(x => String(x || "").trim()).filter(Boolean).join(" "), role: roleFeuille, groupe: g, unite: u, mails: mails.map(([a, t]) => ({ a, t, connu: users.has(a) })), partages: [] };
        for (const m of mails) { dansFeuille.add(m[0]); parMail.set(m[0], personne); const us = users.get(m[0]); if (us && ROLES.indexOf(normRole(us.role)) > ROLES.indexOf(personne.role)) personne.role = normRole(us.role); }
        if (!groupes.has(g)) groupes.set(g, new Map()); const gu = groupes.get(g); if (!gu.has(u)) gu.set(u, []); gu.get(u).push(personne);
      }
      const hors = new Map();
      for (const x of ass) {
        if (x.expire && x.expire < Date.now()) continue;
        const nm = t => String(t || "").trim().replace(/\s+/g, " ").toLowerCase(), parent = [...new Set(parMail.values())].find(e => nm(e.groupe) === nm(x.groupe) && nm(e.unite) === nm(x.unite) && ["chef_unite", "chef_groupe", "equipe_nationale"].includes(normRole(e.role))), part = { a: x.mail, nom: (x.prenom + " " + x.nom).trim(), expire: x.expire, connu: users.has(x.mail) };
        if (parent) parent.partages.push(part); else hors.set(x.mail, { nom: part.nom, role: x.role || "chef_unite", mails: [{ a: x.mail, t: "partagée par " + (x.unite || x.groupe || "l'équipe nationale"), connu: part.connu }], partages: [] });
      }
      for (const [e, u] of users) if (!dansFeuille.has(e) && !hors.has(e) && ROLES.indexOf(normRole(u.role)) > 0 && !ass.some(x => x.mail === e)) hors.set(e, { nom: u.name || "", role: normRole(u.role), mails: [{ a: e, t: "compte", connu: true }], partages: [] });
      const sortie = [...groupes].sort((a, b) => a[0].localeCompare(b[0], "fr")).map(([g, us]) => ({ nom: g, unites: [...us].sort((a, b) => /:\s*groupe$/i.test(b[0]) - /:\s*groupe$/i.test(a[0]) || a[0].localeCompare(b[0], "fr")).map(([u, ps]) => ({ nom: u, personnes: ps.sort((a, b) => ROLES.indexOf(b.role) - ROLES.indexOf(a.role) || a.nom.localeCompare(b.nom, "fr")) })) }));
      return json(200, { ok: true, groupes: sortie, hors: [...hors.values()].sort((a, b) => ROLES.indexOf(b.role) - ROLES.indexOf(a.role)) });
    }
    if (url.pathname === "/auth/admin/comptes" || url.pathname === "/auth/admin/compte") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const habs = (await env.DB.prepare("SELECT h.email, h.role, g.nom AS groupe, u.nom AS unite FROM habilitations h LEFT JOIN groupes g ON g.id = h.groupe_id LEFT JOIN unites u ON u.id = h.unite_id").all()).results;
      const users = (await env.DB.prepare("SELECT email, role, name, google, fsggb, created FROM users").all()).results;
      let ass = []; try { ass = await lignesAssistants(env); } catch {}
      const parMail = new Map();
      for (const h of habs) parMail.set(h.email, { email: h.email, role: h.role, personne: h.personne || "", groupe: h.groupe || "", unite: h.unite || "", origine: h.source === "partage" ? "" : "Feuille « Groupes et unités »" });
      for (const x of ass) { if (x.expire && x.expire < Date.now()) continue; const e = parMail.get(x.mail) || { email: x.mail, role: x.role || "chef_unite", groupe: x.groupe, unite: x.unite, origine: "" }; e.origine = (e.origine ? e.origine + " + " : "") + "Accès partagé par " + (x.unite || x.groupe || "l'équipe nationale") + (x.expire ? " (jusqu'au " + fr(x.expire) + ")" : ""); e.assistant = true; parMail.set(x.mail, e); }
      for (const u of users) { const e = parMail.get(u.email) || { email: u.email, role: u.role, groupe: "", unite: "", origine: "Compte ouvert (aucun accès particulier)" }; if (ROLES.indexOf(normRole(u.role)) > ROLES.indexOf(normRole(e.role))) { e.role = u.role; e.origine = (e.origine && !/aucun accès/.test(e.origine) ? e.origine + " + " : "") + "Rôle donné par l'administrateur"; } e.nom = u.name || ""; e.connu = true; e.google = !!u.google; e.membre = !!u.fsggb; e.cree = u.created; parMail.set(u.email, e); }
      for (const e of parMail.values()) e.role = normRole(e.role);
      if (url.pathname === "/auth/admin/comptes") {
        // Une personne = une ligne, même si elle a une adresse officielle et une personnelle (regroupées d'après la ligne de la feuille).
        const personnes = new Map();
        for (const e of [...parMail.values()].sort((a, b) => (/@fsggb\.fr$/.test(b.email) ? 1 : 0) - (/@fsggb\.fr$/.test(a.email) ? 1 : 0) || a.email.localeCompare(b.email))) {
          const cle = e.personne || "seul|" + e.email, p0 = personnes.get(cle);
          if (!p0) personnes.set(cle, { ...e, adresses: [e.email] }); else { p0.adresses.push(e.email); if (ROLES.indexOf(normRole(e.role)) > ROLES.indexOf(normRole(p0.role))) p0.role = e.role; p0.connu = p0.connu || e.connu; }
        }
        const comptes = [...personnes.values()].sort((a, b) => a.email.localeCompare(b.email)).slice(0, 3000);
        const stats = { total: comptes.length, parRole: {}, ouverts: comptes.filter(c => c.connu).length, partages: ass.filter(x => !(x.expire && x.expire < Date.now())).length };
        for (const c of comptes) stats.parRole[normRole(c.role)] = (stats.parRole[normRole(c.role)] || 0) + 1;
        return json(200, { ok: true, comptes, stats });
      }
      const email = cleanEmail(r.email), c = parMail.get(email); if (!c) throw new Erreur("Compte introuvable.", 404);
      const rang = ROLES.indexOf(c.role), p = await porteeDonnees(env, email);
      const documentation = Object.entries(RUBRIQUES).filter(([, d]) => rang >= ROLES.indexOf(d.min)).map(([n]) => n);
      const membre = c.membre !== false;
      const g = (await env.DB.prepare("SELECT id FROM groupes WHERE nom = ?1").bind(c.groupe).first()), un = (await env.DB.prepare("SELECT id FROM unites WHERE nom = ?1 AND groupe_id = ?2").bind(c.unite, g ? g.id : "").first());
      const miens = new Set([g && slug(c.groupe), un && slug(c.unite)].filter(Boolean));
      const visibleOutil = v => { if (c.role === "admin") return true; const vals = String(v || "").split(/[,;]/).map(x => x.trim()).filter(Boolean); return vals.some(x => { const k = slug(x); return k === "public" ? true : k === "all" ? membre : k === "equipe-nationale" ? rang >= ROLES.indexOf("equipe_nationale") && membre : k === "chefs" ? rang >= ROLES.indexOf("chef_unite") && membre : k === "chefs-de-groupe" ? rang >= ROLES.indexOf("chef_groupe") && membre : k === "admin" ? false : miens.has(k); }); };
      let outils = []; try { outils = (await lireFeuille(env, "", PLAGE_OUTILS)).filter(l => l[0] && visibleOutil(l[4]) && !/^(1|oui|x|true)$/i.test(String(l[7] || "").trim())).map(l => String(l[0]).trim()); } catch {}
      const assistants = ass.filter(x => x.groupe === (c.groupe || "") && x.unite === (c.unite || "") && !(x.expire && x.expire < Date.now())).map(x => ({ mail: x.mail, nom: (x.prenom + " " + x.nom).trim() + (x.expire ? " (jusqu'au " + fr(x.expire) + ")" : "") }));
      c.adresses = c.personne ? [...parMail.values()].filter(x => x.personne === c.personne).map(x => x.email) : [c.email];
      return json(200, { ok: true, compte: c, acces: { donnees: p.acces === "tout" ? "Toutes les inscriptions" : p.acces === "groupe" ? "Les inscriptions de son groupe (" + p.groupe + ")" : p.acces === "unite" ? "Les inscriptions de son unité (" + p.unite + ", " + p.groupe + ")" : "Aucune donnée de personnes", documentation, outils, assistants } });
    }
    // Préférences de la personne (ex. conditions d'utilisation de ChatGDB déjà acceptées) : suivent le compte, quel que soit l'appareil ou le site.
    if (url.pathname === "/auth/prefs" || url.pathname === "/auth/prefs/ecrire") {
      const r = await req.json().catch(() => ({}));
      const email = await sessionEmail(env, r.token);
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS prefs (email TEXT NOT NULL, cle TEXT NOT NULL, valeur TEXT NOT NULL, maj INTEGER NOT NULL, PRIMARY KEY (email, cle))").run();
      if (url.pathname === "/auth/prefs") { const { results } = await env.DB.prepare("SELECT cle, valeur FROM prefs WHERE email = ?1 LIMIT 100").bind(email).all(); return json(200, { ok: true, prefs: Object.fromEntries(results.map(x => [x.cle, x.valeur])) }); }
      const cle = String(r.cle || ""), valeur = String(r.valeur === undefined ? "" : r.valeur).slice(0, 500);
      if (!/^[a-z0-9_.-]{1,60}$/.test(cle)) throw new Erreur("Préférence inconnue.");
      await env.DB.prepare("INSERT INTO prefs (email, cle, valeur, maj) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(email, cle) DO UPDATE SET valeur = excluded.valeur, maj = excluded.maj").bind(email, cle, valeur, Date.now()).run();
      return json(200, { ok: true });
    }
    // Modification d'une cellule d'une rubrique (Documentation, Bibliographie, Revues, Tutos, Agenda) par l'administrateur, directement dans la feuille.
    // Sécurité : colonne connue, ligne vérifiée (la valeur actuelle doit être celle que la personne a vue), annulable (journal + ancienne valeur).
    if (url.pathname === "/auth/cellule") {
      const r = await req.json().catch(() => ({}));
      const email = await requireAdmin(env, r.token), def = await defDe(env, String(r.rubrique || ""));
      if (!def || r.rubrique === "Lieux de camp") throw new Erreur("Rubrique non modifiable.");
      const n = parseInt(r.n, 10), ci = def.cols.indexOf(String(r.colonne || ""));
      if (!(n >= 2 && n <= 3000) || ci < 0) throw new Erreur("Cellule inconnue.");
      const lettre = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[ci], valeur = String(r.valeur === undefined ? "" : r.valeur).slice(0, 4000);
      const plage = "'" + def.feuille + "'!" + lettre + n;
      const actuel = String(((await lireFeuilleBrut(env, "", plage))[0] || [])[0] || "").trim();
      if (r.ancien !== undefined && actuel !== String(r.ancien).trim()) throw new Erreur("La feuille a changé depuis l'affichage : rechargez la page.", 409);
      try { await ecrireFeuille(env, [{ range: plage, values: [[valeur]] }], ["'" + def.feuille + "'!" + def.plage]); }
      catch (e) { if (e instanceof Erreur && e.message === "LECTURE_SEULE") throw new Erreur("Le serveur n'a pas le droit d'écrire dans la feuille : elle doit être partagée avec lui en « Éditeur »."); throw e; }
      await journaliserAction(env, email, "cellule", { rubrique: r.rubrique, ligne: n, colonne: r.colonne, avant: actuel.slice(0, 80), apres: valeur.slice(0, 80) });
      return json(200, { ok: true });
    }
    // Ajout d'une ligne dans une rubrique (administrateur) : écrite à la fin de la feuille correspondante.
    if (url.pathname === "/auth/ligne/ajouter") {
      const r = await req.json().catch(() => ({}));
      const email = await requireAdmin(env, r.token), def = await defDe(env, String(r.rubrique || ""));
      if (!def || r.rubrique === "Lieux de camp") throw new Erreur("Rubrique non modifiable.");
      const v = r.valeurs && typeof r.valeurs === "object" ? r.valeurs : {};
      const DEFAUT = { etat: "Propre", camp: "Non", acces: "" };
      const ligne = def.cols.map(c => String(v[c] === undefined ? (DEFAUT[c] || "") : v[c]).trim().slice(0, 4000));
      if (!ligne.some(x => x)) throw new Erreur("Remplissez au moins un champ.");
      const lettre = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[def.cols.length - 1];
      try { await ajouterFeuille(env, "'" + def.feuille + "'!A:" + lettre, ligne, ["'" + def.feuille + "'!" + def.plage]); }
      catch (e) { if (e instanceof Erreur && e.message === "LECTURE_SEULE") throw new Erreur("Le serveur n'a pas le droit d'écrire dans la feuille : elle doit être partagée avec lui en « Éditeur »."); throw e; }
      await journaliserAction(env, email, "ligne+", { rubrique: r.rubrique, titre: ligne[def.cols.indexOf("titre") >= 0 ? def.cols.indexOf("titre") : 0] });
      return json(200, { ok: true });
    }
    if (url.pathname === "/auth/journal") {
      const r = await req.json().catch(() => ({})); await requireAdmin(env, r.token);
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS actions (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, email TEXT NOT NULL, type TEXT NOT NULL, detail TEXT NOT NULL)").run();
      const { results } = await env.DB.prepare("SELECT ts, email, type, detail FROM actions ORDER BY id DESC LIMIT 300").all();
      return json(200, { ok: true, actions: results });
    }
    if (url.pathname === "/auth/textes") {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS textes (orig TEXT PRIMARY KEY, valeur TEXT NOT NULL, maj INTEGER NOT NULL)").run();
      const m = new Map(); try { (await lireFeuille(env, "", PLAGE_TEXTES)).forEach(l => { if (l[0] && l[1]) m.set(String(l[0]).trim(), String(l[1]).trim()); }); } catch {}
      (await env.DB.prepare("SELECT orig, valeur FROM textes LIMIT 3000").all()).results.forEach(t => m.set(t.orig, t.valeur));   // modifications en attente d'écriture dans la feuille
      return json(200, { ok: true, textes: [...m].map(([orig, valeur]) => ({ orig, valeur })) });
    }
    if (url.pathname === "/auth/textes/ecrire") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const orig = String(r.orig || "").trim().slice(0, 400), valeur = String(r.valeur || "").trim().slice(0, 800);
      if (!orig) throw new Erreur("Texte d'origine manquant.");
      await journaliserAction(env, await sessionEmail(env, r.token), "texte", { orig, valeur });
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS textes (orig TEXT PRIMARY KEY, valeur TEXT NOT NULL, maj INTEGER NOT NULL)").run();
      const effacer = !valeur || valeur === orig;
      try {
        const brut = await lireFeuilleBrut(env, "", PLAGE_TEXTES), i = brut.findIndex(l => String(l[0] || "").trim() === orig);
        if (i >= 0) await ecrireFeuille(env, [{ range: "Textes!A" + (i + 2) + ":B" + (i + 2), values: [effacer ? ["", ""] : [orig, valeur]] }], [PLAGE_TEXTES]);
        else if (!effacer) await ajouterFeuille(env, "Textes!A:B", [orig, valeur], [PLAGE_TEXTES]);
        await env.DB.prepare("DELETE FROM textes WHERE orig = ?1").bind(orig).run();
        return json(200, { ok: true });
      } catch (e) {
        if (!(e instanceof Erreur) || e.message !== "LECTURE_SEULE") throw e;
        if (effacer) await env.DB.prepare("DELETE FROM textes WHERE orig = ?1").bind(orig).run();
        else await env.DB.prepare("INSERT INTO textes (orig, valeur, maj) VALUES (?1, ?2, ?3) ON CONFLICT(orig) DO UPDATE SET valeur = excluded.valeur, maj = excluded.maj").bind(orig, valeur, Date.now()).run();
        return json(200, { ok: true, provisoire: true, avertissement: MSG_LECTURE_SEULE });
      }
    }
    // Modification complète d'un outil par l'administrateur : nom, description, adresse, image, public, masquage.
    // Outil de la feuille « Outils » (o:…) : écrit dans la feuille elle-même (elle pilote la grille) ; si le serveur n'a pas le droit d'y écrire, la
    // modification est gardée à part (elle s'applique quand même) et l'administrateur en est averti. Outil ajouté (e:…) : sa fiche est mise à jour.
    if (url.pathname === "/auth/outil/modifier") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const cle = String(r.cle || ""); if (!/^[oe]:[a-z0-9-]{1,100}$/.test(cle)) throw new Erreur("Outil inconnu.");
      const nom = String(r.nom || "").trim().slice(0, 60), desc = String(r.description || "").trim().slice(0, 200), image = String(r.image || "").trim().slice(0, 300);
      let adr = String(r.url || "").trim().slice(0, 1500); if (adr && !/^https:\/\/[^\s"'<>\\]{3,1500}$/.test(adr)) throw new Erreur("L'adresse doit commencer par https://.");
      if (image && !/^(Images\/[^"'<>\\]{1,250}|https:\/\/[^\s"'<>\\]{3,290})$/i.test(image)) throw new Erreur("Image : un chemin « Images/… » du Drive ou une adresse https://.");
      const publique = String(r.publique || "").trim().slice(0, 200), masque = r.masque ? 1 : 0;
      await journaliserAction(env, await sessionEmail(env, r.token), "outil", { cle, nom, url: adr, masque: !!masque, publique });
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS outil_modifs (cle TEXT PRIMARY KEY, nom TEXT, description TEXT, url TEXT, image TEXT, publique TEXT, masque INTEGER NOT NULL DEFAULT 0, maj INTEGER NOT NULL)").run();
      if (cle.startsWith("e:")) {
        const AUD = { all: "all", chefs: "chef_unite", "chefs-de-groupe": "chef_groupe", "equipe-nationale": "equipe_nationale", admin: "admin" };
        const aud = masque ? "admin" : (AUD[slug(publique)] || "");
        await env.DB.prepare("UPDATE entrees SET nom = COALESCE(NULLIF(?2, ''), nom), description = ?3, url = COALESCE(NULLIF(?4, ''), url), audience = COALESCE(NULLIF(?5, ''), audience), maj = ?6 WHERE id = ?1").bind(cle.slice(2), nom, desc, adr, aud, Date.now()).run();
        adr = "";
      }
      if (cle.startsWith("o:")) {
        try {
          const brut = await lireFeuilleBrut(env, "", PLAGE_OUTILS), i = brut.findIndex(l => (/^o:/.test(String(l[8] || "").trim()) ? String(l[8]).trim() : "o:" + slug(l[0])) === cle);
          if (i < 0) throw new Erreur("Outil introuvable dans la feuille.", 404);
          const l = brut[i], n = i + 2, VIS = { all: "All", public: "Public", chefs: "Chefs", "chefs-de-groupe": "Chefs de groupe", "equipe-nationale": "Equipe nationale", admin: "Admin" };
          const vis = VIS[slug(publique)] || l[4] || "";
          await ecrireFeuille(env, [
            { range: "Outils!A" + n + ":E" + n, values: [[nom || l[0] || "", desc, image || l[2] || "", adr || l[3] || "", vis]] },
            { range: "Outils!H" + n, values: [[masque ? "1" : ""]] },
            { range: "Outils!J" + n, values: [[String(l[9] || "").split(",").map(x => x.trim()).filter(x => x && x !== "defaut").concat(r.defaut ? ["defaut"] : []).join(",")]] }], [PLAGE_OUTILS]);
          await env.DB.prepare("DELETE FROM outil_modifs WHERE cle = ?1").bind(cle).run();
          return json(200, { ok: true });
        } catch (e) { if (!(e instanceof Erreur) || e.message !== "LECTURE_SEULE") throw e; }
      }
      await env.DB.prepare("INSERT INTO outil_modifs (cle, nom, description, url, image, publique, masque, maj) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(cle) DO UPDATE SET nom = excluded.nom, description = excluded.description, url = excluded.url, image = excluded.image, publique = excluded.publique, masque = excluded.masque, maj = excluded.maj")
        .bind(cle, nom, desc, adr, image, publique, masque, Date.now()).run();
      return json(200, { ok: true, provisoire: cle.startsWith("o:"), avertissement: cle.startsWith("o:") ? MSG_LECTURE_SEULE : undefined });
    }
    if (url.pathname === "/auth/entree/supprimer") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      await env.DB.prepare("DELETE FROM entrees WHERE id = ?1").bind(String(r.id || "")).run();
      return json(200, { ok: true });
    }
    // Rubriques d'un menu de l'ancien intranet (feuille « Menu », colonne Visible), déjà filtrées selon la personne.
    if (url.pathname === "/auth/menu") {
      const r = await req.json().catch(() => ({}));
      const reel = await sessionEmail(env, r.token);
      if (r.comme && !adminDonnees(env, reel)) throw new Erreur("Simulation réservée à l'administrateur.", 403);
      if (r.menu === "Accueil") {   // images des boutons de la page d'accueil (feuille « Accueil » : nom, lien, image)
        const pa = await profilVue(env, r.comme ? cleanEmail(r.comme) : reel);
        if (!pa.membre) return json(200, { ok: true, rubriques: [] });
        return json(200, { ok: true, rubriques: (await lireFeuille(env, "", "Accueil!A2:C20")).filter(l => l[0]).map(l => ({ nom: String(l[0]).trim(), image: String(l[2] || "").trim().slice(0, 200) })) });
      }
      const rubrique = ["Documentation", "Inscriptions"].includes(r.menu) ? r.menu : ""; if (!rubrique) throw new Erreur("Menu inconnu.");
      const p = await profilVue(env, r.comme ? cleanEmail(r.comme) : reel);
      const lignes = await lireFeuille(env, "", "Menu!A2:E100");
      const vis = v => { if (p.role === "admin") return true; const k = slug(v || "all") || "all"; return k === "all" ? p.membre : k === "equipe-nationale" ? p.membre && ROLES.indexOf(p.role) >= ROLES.indexOf("equipe_nationale") : false; };
      const lisible = nom => { const d = RUBRIQUES[nom]; return !d || p.role === "admin" || (p.membre && ROLES.indexOf(p.role) >= ROLES.indexOf(d.min)); };
      const visibles = lignes.filter(l => l[0] === rubrique && l[1] && vis(l[4]) && lisible(String(l[1]).trim())).map(l => ({ nom: String(l[1]).trim(), image: String(l[3] || "").trim().slice(0, 200) }));
      // Rubrique dont l'onglet existe dans le classeur : elle s'ouvre toute seule (voir defDe).
      await Promise.all(visibles.map(async v => { if (RUBRIQUES[v.nom]) { v.dyn = true; return; } try { await lireFeuille(env, "", "'" + v.nom + "'!A1:A1"); v.dyn = true; } catch { /* pas d'onglet : « Bientôt disponible » */ } }));
      return json(200, { ok: true, rubriques: visibles });
    }
    if (url.pathname === "/auth/admin/list") {
      await requireAdmin(env, (await req.json().catch(() => ({}))).token);
      const { results } = await env.DB.prepare("SELECT u.email, u.role, u.created, u.google, p.groupe_id, p.unite_id FROM users u LEFT JOIN portees p ON p.email = u.email ORDER BY u.email").all();
      return json(200, { ok: true, users: results.map(u => ({ email: u.email, role: normRole(u.role), created: u.created, google: !!u.google, groupe_id: u.groupe_id || null, unite_id: u.unite_id || null })) });
    }
    if (url.pathname === "/auth/admin/groupes") {
      await requireAdmin(env, (await req.json().catch(() => ({}))).token);
      const g = (await env.DB.prepare("SELECT id, nom FROM groupes ORDER BY nom").all()).results;
      const u = (await env.DB.prepare("SELECT id, groupe_id, nom FROM unites ORDER BY nom").all()).results;
      return json(200, { ok: true, groupes: g, unites: u });
    }
    if (url.pathname === "/auth/admin/groupe/creer") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const id = slug(r.nom); if (!id) throw new Erreur("Nom de groupe invalide.");
      const nom = String(r.nom).slice(0, 100);
      // Deux noms proches (« A B » et « a-b ») donnent le même identifiant : sans ce contrôle, créer le second
      // renommerait silencieusement le premier groupe (ON CONFLICT ci-dessous), en perdant son vrai nom.
      const existant = await env.DB.prepare("SELECT nom FROM groupes WHERE id = ?1").bind(id).first();
      if (existant && existant.nom !== nom) throw new Erreur("Un autre groupe (« " + existant.nom + " ») correspond déjà à cet identifiant : choisissez un nom moins proche.");
      await env.DB.prepare("INSERT INTO groupes (id, nom) VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom").bind(id, nom).run();
      return json(200, { ok: true, id });
    }
    if (url.pathname === "/auth/admin/unite/creer") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const groupeId = String(r.groupe_id || ""); if (!(await env.DB.prepare("SELECT 1 FROM groupes WHERE id = ?1").bind(groupeId).first())) throw new Erreur("Groupe inconnu.");
      if (!slug(r.nom)) throw new Erreur("Nom d'unité invalide.");
      const id = groupeId + "-" + slug(r.nom), nom = String(r.nom).slice(0, 100);
      const existante = await env.DB.prepare("SELECT nom FROM unites WHERE id = ?1").bind(id).first();
      if (existante && existante.nom !== nom) throw new Erreur("Une autre unité (« " + existante.nom + " ») correspond déjà à cet identifiant : choisissez un nom moins proche.");
      await env.DB.prepare("INSERT INTO unites (id, groupe_id, nom) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom").bind(id, groupeId, nom).run();
      return json(200, { ok: true, id });
    }
    if (url.pathname === "/auth/admin/scope") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const email = cleanEmail(r.email), u = await getUser(env, email);
      if (!u) throw new Erreur("Compte introuvable.");
      const groupeId = r.groupe_id ? String(r.groupe_id) : null, uniteId = r.unite_id ? String(r.unite_id) : null;
      if (groupeId && !(await env.DB.prepare("SELECT 1 FROM groupes WHERE id = ?1").bind(groupeId).first())) throw new Erreur("Groupe inconnu.");
      if (uniteId) {
        const un = await env.DB.prepare("SELECT groupe_id FROM unites WHERE id = ?1").bind(uniteId).first();
        if (!un) throw new Erreur("Unité inconnue.");
        if (!groupeId || un.groupe_id !== groupeId) throw new Erreur("Cette unité n'appartient pas au groupe indiqué.");
      }
      if (normRole(u.role) === "chef_unite" && (!groupeId || !uniteId)) throw new Erreur("Un chef d'unité doit avoir un groupe ET une unité.");
      if (normRole(u.role) === "chef_groupe" && !groupeId) throw new Erreur("Un chef de groupe doit avoir un groupe.");
      await env.DB.prepare("INSERT INTO portees (email, groupe_id, unite_id) VALUES (?1, ?2, ?3) ON CONFLICT(email) DO UPDATE SET groupe_id = excluded.groupe_id, unite_id = excluded.unite_id")
        .bind(email, groupeId, uniteId).run();
      return json(200, { ok: true });
    }
    if (url.pathname === "/auth/admin/role") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const email = cleanEmail(r.email), u = await getUser(env, email);
      if (!u) throw new Erreur("Compte introuvable.");
      if (!ROLES.includes(r.role)) throw new Erreur("Rôle inconnu.");
      if (adminProtege(env, email) && r.role !== "admin") throw new Erreur("Ce compte administrateur garde son rôle.");
      // Un compte Google externe (fsggb=false, ACCÈS MEMBRE ouvert à tous) ne peut pas devenir chef/équipe
      // nationale/admin : ces rôles supposent un vrai compte @fsggb.fr de la fédération.
      if (!u.fsggb && r.role !== "adherent" && r.role !== "parent") throw new Erreur("Ce compte n'est pas un compte @fsggb.fr : il ne peut pas recevoir ce rôle.");
      await saveUser(env, email, { role: r.role, created: u.created, name: u.name, google: u.google, picture: u.picture, fsggb: u.fsggb });
      return json(200, { ok: true });
    }
    if (url.pathname === "/auth/admin/delete") {
      const r = await req.json().catch(() => ({}));
      await requireAdmin(env, r.token);
      const email = cleanEmail(r.email);
      if (adminProtege(env, email)) throw new Erreur("Un compte administrateur ne peut pas être supprimé.");
      await env.DB.prepare("DELETE FROM portees WHERE email = ?1").bind(email).run();
      await env.DB.prepare("DELETE FROM users WHERE email = ?1").bind(email).run();
      return json(200, { ok: true });
    }
  } catch (e) { return erreur(e instanceof Erreur ? e.code : 500, e && e.message ? e.message : "Erreur du serveur."); }
  return erreur(404, "Adresse inconnue.");
}

// Pour les autres routes du Worker, une fois la bascule faite : vérifie un jeton de session /auth/* (remplace verifierJeton).
export async function quiEstCe(env, token, emailForce) {
  const email = emailForce || await sessionEmail(env, token);
  const u = await effectif(env, email);
  return { e: email, r: normRole(u.role), n: nomAffichable({ ...u, email }), groupe_id: u.groupe_id, unite_id: u.unite_id };
}
// Pour les futures routes de données sensibles (fiches sanitaires, listes d'adhérents…) : filtrer AVANT d'envoyer,
// jamais seulement côté affichage. `qui` est l'objet renvoyé par quiEstCe (ou getUser/publicUser).
export { peutVoirGroupe, peutVoirUnite };
