// Ancienne adresse https://fsggb.github.io/ScoutHub/ : GitHub Pages ne redirige pas après le renommage d'un dépôt.
// Ce script fabrique ce qu'il faut publier dans le dépôt « fsggb.github.io » (site de l'organisation) pour que rien ne casse :
//   ScoutHub/*.js, *.css, assets/  vraies copies : d'autres applications (ChatGDB, ScoutMap, SoLeadWorks…) les chargent par cette adresse ;
//   ScoutHub/*.html                redirection vers la même page de /intranet/, paramètres et ancre conservés ;
//   404.html                       même redirection pour toute autre adresse (ScoutHub/Word/, ScoutHub/Excel/…).
// Usage : node scripts/compat-scouthub.mjs <dossier de sortie>
// Ne JAMAIS recréer un dépôt nommé « ScoutHub » : GitHub cesserait de rediriger les anciens liens git et API.
import { readdirSync, mkdirSync, writeFileSync, cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = fileURLToPath(new URL("../", import.meta.url)), sortie = process.argv[2];
if (!sortie) { console.error("Usage : node scripts/compat-scouthub.mjs <dossier de sortie>"); process.exit(1); }
const dest = join(sortie, "ScoutHub"); mkdirSync(dest, { recursive: true });

const page = (script, corps) => `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Intranet FSGGB</title>
<script>${script}</script></head>
<body><p>${corps}</p></body></html>
`;
let pages = 0, copies = 0;
for (const nom of readdirSync(RACINE)) {
  if (nom.endsWith(".html")) {
    const cible = "/intranet/" + (nom === "index.html" ? "" : nom);
    writeFileSync(join(dest, nom), page(`location.replace(${JSON.stringify(cible)} + location.search + location.hash);`, `L’intranet a changé d’adresse : <a href="${cible}">ouvrir l’intranet</a>.`)); pages++;
  } else if (/\.(js|css)$/.test(nom)) { cpSync(join(RACINE, nom), join(dest, nom)); copies++; }
}
cpSync(join(RACINE, "assets"), join(dest, "assets"), { recursive: true });
writeFileSync(join(sortie, "404.html"), page(
  `if (/^\\/ScoutHub(\\/|$)/.test(location.pathname)) location.replace("/intranet/" + location.pathname.slice(10) + location.search + location.hash);`,
  `Page introuvable. <a href="/intranet/">Ouvrir l’intranet</a>.`));
writeFileSync(join(sortie, ".nojekyll"), "");
console.log(pages + " pages redirigées, " + copies + " scripts et styles copiés dans " + dest);
