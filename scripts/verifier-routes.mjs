// Contrôle l'accord entre le navigateur (noyau.js, sso.js) et le serveur (cloudflare/src) : adresses appelées, adresses signées, rôles.
// À lancer avant de fusionner : node scripts/verifier-routes.mjs
import { readFileSync } from "node:fs";
const lire = f => readFileSync(new URL("../" + f, import.meta.url), "utf8"), [{ ROUTES, SIGNEES }, { ROLES }] = await Promise.all([import("../cloudflare/src/auth.js"), import("../cloudflare/src/noyau/roles.js")]);
const fenetre = { SCOUTHUB_AUTH_API: "x" };
new Function("window", "document", "localStorage", "sessionStorage", lire("noyau.js"))(fenetre, { currentScript: { src: "https://x/noyau.js" } }, { getItem: () => null }, { getItem: () => null });
const { ACTIONS, ROLES: rolesNavigateur } = fenetre.Noyau, fautes = [], chemins = Object.values(ACTIONS).filter(a => typeof a === "string");
for (const c of chemins) if (!ROUTES[c]) fautes.push("adresse absente du serveur : " + c);
if (!lire("noyau.js").includes("const SIGNEES = " + SIGNEES + ";")) fautes.push("SIGNEES diffère entre noyau.js et cloudflare/src/auth.js");
const liste = JSON.stringify(ROLES.filter(r => r !== "membre")), dansSso = JSON.stringify(JSON.parse(/const roles = (\[[^\]]+\])/.exec(lire("sso.js"))[1]));
if (JSON.stringify(rolesNavigateur) !== liste) fautes.push("rôles : noyau.js " + JSON.stringify(rolesNavigateur) + " ≠ serveur " + liste);
if (dansSso !== liste) fautes.push("rôles : sso.js " + dansSso + " ≠ serveur " + liste);
console.log(chemins.length + " adresses vérifiées, " + (fautes.length ? fautes.length + " faute(s) :\n  " + fautes.join("\n  ") : "tout concorde."));
process.exit(fautes.length ? 1 : 0);
