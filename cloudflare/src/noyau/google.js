// Noyau du serveur : Google (compte de service, envoi d'e-mails, vérification d'une connexion Google).
import { Erreur, deB64, enc, secret, versB64url } from "./base.js";

// Jeton générique (compte de service, délégation à l'échelle du domaine) : un memo par couple (scope, compte
// usurpé) — Gmail (gmail.send, GMAIL_SENDER) et lecture Sheets/Drive (spreadsheets.readonly ou drive.readonly,
// n'importe quel compte @fsggb.fr qui a accès au fichier visé) partagent la même clé GMAIL_SA_KEY.
export const memosJetonGoogle = new Map();
export async function jetonGoogle(env, scope, sub) {
  const cleMemo = scope + "|" + (sub || "");
  const m = memosJetonGoogle.get(cleMemo);
  if (m && Date.now() < m.t) return m.v;
  const cle = await secret(env.GMAIL_SA_KEY);
  if (!cle) throw new Erreur("Compte de service indisponible : secret GMAIL_SA_KEY absent du serveur.", 503);
  const sa = JSON.parse(cle);
  const maintenant = Math.floor(Date.now() / 1000);
  const entete = { alg: "RS256", typ: "JWT" };
  const charge = { iss: sa.client_email, sub: sub || sa.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: maintenant, exp: maintenant + 3600 };
  const base = versB64url(enc.encode(JSON.stringify(entete))) + "." + versB64url(enc.encode(JSON.stringify(charge)));
  const clePrivee = await crypto.subtle.importKey("pkcs8", deB64(sa.private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----|\s+/g, "")), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", clePrivee, enc.encode(base));
  const jwt = base + "." + versB64url(signature);
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + jwt });
  const j = await res.json();
  if (!res.ok || !j.access_token) throw new Erreur("Compte de service Google refusé (" + scope + ") : " + (j.error_description || j.error || res.status), 502);
  memosJetonGoogle.set(cleMemo, { t: Date.now() + (j.expires_in - 120) * 1000, v: j.access_token });
  return j.access_token;
}
// ---------- jeton Google (Google Identity Services) ----------
export async function verifyGoogle(env, credential) {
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
export async function envoyerMail(env, destinataire, sujet, corps) {
  const message = ["From: Intranet FSGGB <" + env.GMAIL_SENDER + ">", "To: " + destinataire, "Subject: =?utf-8?B?" + btoa(unescape(encodeURIComponent(sujet))) + "?=", "Content-Type: text/plain; charset=utf-8", "", corps].join("\r\n");
  const jeton = await jetonGoogle(env, "https://www.googleapis.com/auth/gmail.send", env.GMAIL_SENDER);
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/" + encodeURIComponent(env.GMAIL_SENDER) + "/messages/send", {
    method: "POST", headers: { authorization: "Bearer " + jeton, "content-type": "application/json" }, body: JSON.stringify({ raw: versB64url(enc.encode(message)) })
  });
  if (!res.ok) throw new Erreur("L'envoi a échoué (" + res.status + ").", 502);
}
