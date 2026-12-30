// Protections communes au Worker « auth » (et, pour les alertes, au Worker « donnees »). Voir docs/protection-des-donnees.md
//
// 1. APPAREIL LIÉ : à la connexion, le navigateur fabrique une paire de clés dont la partie privée ne peut pas être exportée, et confie
//    la partie publique au serveur. Chaque demande sensible (inscriptions, documents, administration, partage d'accès) est signée.
//    Un jeton de session copié (vol du stockage, capture, journal) ne suffit donc plus : sans la clé de l'appareil, il n'ouvre rien de sensible.
// 2. LIMITES PAR CONNEXION RÉSEAU : freine les robots qui demandent ou devinent des codes. L'adresse IP n'est jamais écrite, seulement une empreinte du jour.
import { Erreur, deB64url, enc, jourUtc, sha256 } from "./base.js";
import { tables } from "./tables.js";

const TOLERANCE = 5 * 60000;          // écart d'horloge admis entre l'appareil et le serveur
const DELAI_LIAISON = 15 * 60000;     // la clé se dépose dans le quart d'heure qui suit la connexion…
const REPRISE = Date.UTC(2026, 11, 27);   // … sauf pour les sessions ouvertes avant cette date (mise en service) : à leur prochaine visite

async function table(env) {
  if (await tables(env, "sessions_cles")) await env.DB.prepare("DELETE FROM sessions_cles WHERE cree < ?1").bind(Date.now() - 40 * 864e5).run();   // plus longue qu'aucune session
}
const COORD = /^[A-Za-z0-9_-]{43}$/;

// Session confiée à une application extérieure : jamais de données sensibles, et aucune clé ne pourra y être liée.
export async function sessionSansDonnees(env, token) {
  await table(env);
  await env.DB.prepare("INSERT OR IGNORE INTO sessions_cles (hash, x, y, cree) VALUES (?1, '', '', ?2)").bind(await sha256(token), Date.now()).run();
}
// Renvoie "" si la clé est bien celle de la session, sinon le motif du refus. La première clé déposée est définitive.
export async function lierCle(env, token, cle) {
  if (!cle || !COORD.test(String(cle.x || "")) || !COORD.test(String(cle.y || ""))) return "Clé invalide.";
  await table(env);
  const h = await sha256(String(token)), s = await env.DB.prepare("SELECT created FROM sessions WHERE hash = ?1").bind(h).first();
  if (!s) return "Session expirée : reconnectez-vous.";
  const deja = await env.DB.prepare("SELECT x, y FROM sessions_cles WHERE hash = ?1").bind(h).first();
  if (!deja) {
    if (s.created >= REPRISE && Date.now() - s.created > DELAI_LIAISON) return "Reconnectez-vous pour ouvrir cette page.";
    await env.DB.prepare("INSERT OR IGNORE INTO sessions_cles (hash, x, y, cree) VALUES (?1, ?2, ?3, ?4)").bind(h, cle.x, cle.y, Date.now()).run();
  }
  const c = await env.DB.prepare("SELECT x, y FROM sessions_cles WHERE hash = ?1").bind(h).first();
  return c && c.x === cle.x && c.y === cle.y ? "" : "Cette session a été ouverte sur un autre appareil : reconnectez-vous.";
}
// Texte signé : heure, adresse demandée et contenu exact de la demande (jeton compris). Même calcul dans appareil.js.
export const texteSigne = (t, chemin, corps) => t + "\n" + chemin + "\n" + corps;
// Le corps reçu, sans sa preuve, tel que le navigateur l'a écrit (JSON garde l'ordre des champs).
export function separerPreuve(r) { const { preuve, ...reste } = r || {}; return { preuve, corps: JSON.stringify(reste) }; }
// Renvoie "ok", "absente" (session ou page d'avant la mise en service), "heure" ou "refus".
export async function verifierPreuve(env, token, chemin, corps, preuve) {
  if (!preuve) return "absente";
  const t = +preuve.t, s = String(preuve.s || "");
  if (!Number.isFinite(t) || !/^[A-Za-z0-9_-]{86}$/.test(s)) return "refus";
  if (Math.abs(Date.now() - t) > TOLERANCE) return "heure";
  await table(env);
  const c = await env.DB.prepare("SELECT x, y FROM sessions_cles WHERE hash = ?1").bind(await sha256(String(token))).first();
  if (!c || !c.x) return "refus";
  try {
    const cle = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: c.x, y: c.y }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, cle, deB64url(s), enc.encode(texteSigne(t, chemin, corps))) ? "ok" : "refus";
  } catch { return "refus"; }
}
// Réponse d'erreur commune : le navigateur sait quoi faire d'après « code » (recaler l'heure, ou reconnecter la personne).
export const refusPreuve = etat => etat === "heure"
  ? { code: "heure", heure: Date.now(), message: "L'heure de cet appareil est décalée : la demande est renouvelée." }
  : { code: "appareil", message: "Par sécurité, reconnectez-vous pour ouvrir cette page (rechargez-la d'abord si elle était déjà ouverte)." };

// Refuse la demande si elle n'est pas signée par l'appareil de la session (r : contenu reçu, preuve comprise).
export async function exigerPreuve(env, chemin, r) {
  const { preuve, corps } = separerPreuve(r), etat = await verifierPreuve(env, r.token, chemin, corps, preuve);
  if (etat === "ok" || (etat === "absente" && env.PREUVE_OBLIGATOIRE !== "1")) return;
  const { message, ...detail } = refusPreuve(etat);
  throw new Erreur(message, 403, detail);
}

// Au plus « max » demandes par heure pour une même connexion réseau et un même usage. En cas de panne de la base, ne bloque personne.
export async function limiteReseau(env, req, usage, max) {
  try {
    const ip = req.headers.get("cf-connecting-ip"); if (!ip) return true;
    const heure = Math.floor(Date.now() / 3600000), jour = jourUtc();
    const cle = usage + ":" + (await sha256(jour + "|" + (env.GOOGLE_CLIENT_ID || "") + "|" + ip)).slice(0, 24) + ":" + heure;
    await tables(env, "limites");
    const r = await env.DB.prepare("INSERT INTO limites (cle, heure, n) VALUES (?1, ?2, 1) ON CONFLICT(cle) DO UPDATE SET n = n + 1 RETURNING n").bind(cle, heure).first();
    if (r.n === 1) await env.DB.prepare("DELETE FROM limites WHERE heure < ?1").bind(heure - 24).run();
    return r.n <= max;
  } catch { return true; }
}
