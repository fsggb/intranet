// Politique de contenu (CSP) des pages du portail : seuls NOS scripts s'exécutent, et une page ne parle qu'aux serveurs de la fédération.
// Écrite dans chaque page (<meta>), donc active aussi bien sur GitHub Pages que sur l'intranet Cloudflare.
//   node scripts/csp.mjs             met à jour les pages
//   node scripts/csp.mjs --verifier  échoue si une page n'est pas à jour ou contient un script en ligne non prévu
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const RACINE = new URL("..", import.meta.url).pathname, verifier = process.argv.includes("--verifier");
const SERVEURS = "https://auth.fsggb.workers.dev https://donnees.fsggb.workers.dev https://scouthub.fsggb.workers.dev https://intranet.fsggb.workers.dev";
const GOOGLE = "https://accounts.google.com/gsi/", TURNSTILE = "https://challenges.cloudflare.com";
const HORS = new Set(["exemple-sso.html", "chatgdb.html"]);          // exemple à recopier ailleurs ; simple renvoi
const SENSIBLES = new Set(["registre.html", "inscriptions.html"]);   // fiches de personnes : aucune image ni cadre venus d'ailleurs
let ecarts = 0;
for (const f of readdirSync(RACINE).filter(n => n.endsWith(".html") && !HORS.has(n))) {
  const avant = readFileSync(RACINE + f, "utf8");
  let s = avant.replace(/ *<meta http-equiv="Content-Security-Policy"[^>]*>\n/, "");
  const enLigne = [...s.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  if (/\son[a-z]+="/.test(s)) { console.error(f + " : gestionnaire en ligne (onclick=…) interdit, à déplacer dans un fichier .js"); ecarts++; }
  if (enLigne.length > 1) { console.error(f + " : " + enLigne.length + " scripts en ligne, un seul est prévu (anti-cadre)"); ecarts++; }
  const empreintes = enLigne.map(x => "'sha256-" + createHash("sha256").update(x).digest("base64") + "'").join(" "), prive = SENSIBLES.has(f);
  const regles = [
    "default-src 'none'",
    "script-src 'self' " + empreintes + " " + GOOGLE + "client " + TURNSTILE,
    "style-src 'self' 'unsafe-inline' " + GOOGLE + "style",
    "img-src 'self' data: blob: " + (prive ? "https://*.googleusercontent.com" : "https:"),
    "font-src 'self' data:",
    "connect-src 'self' " + SERVEURS + " " + GOOGLE + (f === "admin.html" ? " https://www.googleapis.com" : ""),
    "frame-src 'self' blob: " + (prive ? GOOGLE : "https:"),
    "media-src 'self' blob:", "worker-src 'self'", "manifest-src 'self'", "object-src 'self' blob:", "base-uri 'self'", "form-action 'self'"
  ].join("; ");
  s = s.replace(/(<meta charset="utf-8">\n)/, "$1  <meta http-equiv=\"Content-Security-Policy\" content=\"" + regles + "\">\n");
  if (!s.includes("Content-Security-Policy")) { console.error(f + " : balise charset introuvable"); ecarts++; }
  if (s === avant) continue;
  if (verifier) { console.error(f + " : politique à mettre à jour (node scripts/csp.mjs)"); ecarts++; } else { writeFileSync(RACINE + f, s); console.log("mise à jour : " + f); }
}
console.log(ecarts ? ecarts + " écart(s)." : "Politique de contenu à jour.");
process.exit(ecarts ? 1 : 0);
