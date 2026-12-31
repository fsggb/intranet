// Noyau du serveur : la feuille Google qui pilote l'intranet (lecture avec cache court ; écriture limitée à une liste d'onglets).
import { Erreur } from "./base.js";
import { jetonGoogle } from "./google.js";

// ---------- lecture de la feuille « base de données » (Outils, etc.) : compte de service, pas le compte
// personnel de l'administrateur — la délégation à l'échelle du domaine doit inclure le droit
// spreadsheets.readonly (en plus de gmail.send et drive déjà en place) dans la console d'administration Google
// Workspace (Sécurité > Contrôles des API > Délégation à l'échelle du domaine), pour le client du compte de
// service. SHEET_ID : identifiant de la feuille (dans son URL, après /d/) ; SHEET_SUB : compte @fsggb.fr usurpé
// pour la lecture (doit avoir accès à la feuille).
export const PLAGE_OUTILS = "Outils!A2:K300", PLAGE_SECTIONS = "Sections!A2:C100", PLAGE_TEXTES = "Textes!A2:B2000";
export const CLASSEUR_PAR_DEFAUT = "1a5kRDIxKSzTQe41KtVgSlgzVB6oj9aPEYYxvy7Z7Qxs";   // classeur « intranet » (var CLASSEUR_ID)
export const memoFeuilles = new Map();
export async function lireFeuilleBrut(env, sub, plage) {
  const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/spreadsheets.readonly", sub);
  const res = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + (env.CLASSEUR_ID || CLASSEUR_PAR_DEFAUT) + "/values/" + encodeURIComponent(plage), { headers: { authorization: "Bearer " + jeton } });
  const j = await res.json();
  if (!res.ok) throw new Erreur("Lecture de la feuille refusée : " + (j.error?.message || res.status), 502);
  return j.values || [];
}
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
// Onglet facultatif (absent de la feuille d'origine) : vide s'il n'existe pas, et l'absence est retenue 60 s pour ne pas redemander à chaque page.
export async function feuilleFacultative(env, plage) {
  try { return await lireFeuille(env, "", plage); } catch { memoFeuilles.set(plage, { v: [], exp: Date.now() + 60000 }); return []; }
}
// ---------- écriture dans la feuille (compte de service ÉDITEUR requis) ----------
export async function oublierFeuilles(env, plages) {
  for (const p of plages) { memoFeuilles.delete(p); try { await caches.default.delete(new Request("https://feuille.interne/" + encodeURIComponent((env.CLASSEUR_ID || CLASSEUR_PAR_DEFAUT) + "|" + p))); } catch {} }
}
export const MSG_LECTURE_SEULE = "Non enregistré : la feuille est la seule source de l'intranet et le serveur n'a pas le droit d'y écrire. Modifiez-la directement, ou partagez le classeur en « Éditeur » avec le compte de service (intranet-general-serveur@intranet-general.iam.gserviceaccount.com).";
export async function appelSheets(env, chemin, corps, methode = "POST") {
  const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/spreadsheets", "");
  const res = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + (env.CLASSEUR_ID || CLASSEUR_PAR_DEFAUT) + chemin, { method: methode, headers: { authorization: "Bearer " + jeton, "content-type": "application/json" }, body: corps ? JSON.stringify(corps) : undefined });
  const j = await res.json().catch(() => ({}));
  if (res.status === 403) throw Object.assign(new Erreur(MSG_LECTURE_SEULE, 403), { lectureSeule: true });
  if (!res.ok) throw new Erreur("Écriture dans la feuille refusée : " + (j.error?.message || res.status), 502);
  return j;
}
// Garde-fou : le serveur ne peut écrire QUE dans ces onglets (jamais « Administrateur », « Equipe nationale », « Groupes et unités » ni les
// onglets de données des jeunes), quoi que demande le code appelant. Limite les dégâts si une route était un jour mal protégée.
export const ONGLETS_ECRITURE = new Set(["Outils", "Sections", "Textes", "Accueil", "Menu", "Documentation", "Bibliographie", "Revues", "Tutos", "Agenda Fédé", "Lieux de camp", "Partage aux assistants", "Formulaires"]);
export function verifierPlageEcriture(plage) {
  const nom = String(plage || "").split("!")[0].replace(/^'|'$/g, "").replace(/''/g, "'");
  if (!ONGLETS_ECRITURE.has(nom)) throw new Erreur("Écriture refusée dans l'onglet « " + nom + " ».", 403);
}
// Un texte saisi par quelqu'un reste un texte : l'apostrophe de tête (invisible dans la feuille) empêche Google d'y lire une formule. Sans elle, un chef qui
// partage son accès pouvait écrire « ='Mineurs'!B2 » comme nom d'assistant et lire, dans sa propre liste, les données des autres groupes. Dates et nombres gardent leur type.
const inerte = v => typeof v !== "string" || v === "" || /^(\d{1,2}\/\d{1,2}\/\d{4}|\d{1,9})$/.test(v) ? v : "'" + v;
const inertes = lignes => lignes.map(l => l.map(inerte));
export async function ecrireFeuille(env, data, plagesAOublier) {
  for (const d of data || []) verifierPlageEcriture(d.range);
  if (data.length) await appelSheets(env, "/values:batchUpdate", { valueInputOption: "USER_ENTERED", data: data.map(d => ({ ...d, values: inertes(d.values) })) });
  await oublierFeuilles(env, plagesAOublier || []);
}
export async function ajouterFeuille(env, plage, ligne, plagesAOublier) {
  verifierPlageEcriture(plage);
  await appelSheets(env, "/values/" + encodeURIComponent(plage) + ":append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS", { values: inertes([ligne]) });
  await oublierFeuilles(env, plagesAOublier || []);
}
