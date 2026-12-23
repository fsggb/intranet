// Vérifie que chaque adresse appelée par le navigateur (common.js, Hub.IDENTITE) existe bien dans le serveur (cloudflare/src/auth.js).
// À lancer avant de fusionner : node scripts/verifier-routes.mjs
import { readFileSync } from "node:fs";
const c = readFileSync(new URL("../common.js", import.meta.url), "utf8"), a = readFileSync(new URL("../cloudflare/src/auth.js", import.meta.url), "utf8");
const bloc = c.slice(c.indexOf("IDENTITE:"), c.indexOf("async call("));
const chemins = [...new Set([...bloc.matchAll(/"(\/auth\/[a-z\/]+)"/g)].map(m => m[1]))];
const manquants = chemins.filter(p => !a.includes('"' + p + '"'));
console.log(chemins.length + " adresses vérifiées, " + manquants.length + " manquante(s)" + (manquants.length ? " : " + manquants.join(", ") : "."));
process.exit(manquants.length ? 1 : 0);
