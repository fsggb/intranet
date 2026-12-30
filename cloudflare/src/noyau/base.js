// Noyau du serveur : outils de base, utilisés par tous les Workers. Aucune règle métier ici.
export const enc = new TextEncoder(), dec = new TextDecoder();
export const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
export const versB64 = octets => { const u = new Uint8Array(octets); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
export const deB64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
export const versB64url = octets => versB64(octets).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const deB64url = t => deB64(String(t).replace(/-/g, "+").replace(/_/g, "/"));
export const sha256 = async t => hex(await crypto.subtle.digest("SHA-256", enc.encode(t)));
export const sha256b64url = async t => versB64url(await crypto.subtle.digest("SHA-256", enc.encode(t)));
export async function hmac(cle, texte) {
  const k = await crypto.subtle.importKey("raw", typeof cle === "string" ? enc.encode(cle) : cle, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(texte)));
}
// Comparaison en temps constant : la durée ne dit pas combien de caractères sont justes.
export function egal(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
export const jetonAleatoire = (octets = 64) => hex(crypto.getRandomValues(new Uint8Array(octets)));
export const jourUtc = () => new Date().toISOString().slice(0, 10);
export const slug = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
export const liste = v => String(v || "").split(",").map(x => x.trim()).filter(Boolean);
// Secret d'un Worker : texte (secret du Worker) ou Secrets Store du compte (liaison avec .get()).
export const secret = async v => v && typeof v.get === "function" ? v.get() : v;
// Refus prévu, montré tel quel à la personne ; toute autre exception devient « Erreur du serveur ».
export class Erreur extends Error { constructor(msg, code = 400, detail) { super(msg); this.code = code; this.detail = detail; } }
export function cleanEmail(v) {
  const e = String(v || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 120) throw new Erreur("Adresse e-mail invalide.");
  return e;
}
