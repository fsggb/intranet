// Ancienne adresse https://fsggb.github.io/ScoutHub/ : GitHub Pages ne redirige pas après le renommage d'un dépôt.
// Ce script fabrique ce qu'il faut publier dans le dépôt « fsggb.github.io » (site de l'organisation) pour que rien ne casse :
//   ScoutHub/*.js, *.css, assets/  vraies copies : d'autres applications (ChatGDB, ScoutMap, SoLeadWorks…) les chargent par cette adresse ;
//   ScoutHub/*.html                redirection vers la même page de /intranet/, paramètres et ancre conservés ;
//   404.html                       même redirection pour toute autre adresse (ScoutHub/Word/, ScoutHub/Excel/…).
// AVANT le renommage, le site du projet répond à /ScoutHub/ et ces pages servent à l'inverse : /intranet/… mène à /ScoutHub/…. APRÈS, c'est le site du
// projet qui répond à /intranet/. Entre les deux (une ou deux minutes), un garde-fou empêche les deux redirections de se renvoyer la balle.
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
// vers(b) : même adresse dans l'autre dossier, une seule fois par tranche de 20 s
const vers = b => `(function(){var a=location.pathname.match(/^\\/(ScoutHub|intranet)(?=\\/|$)/i),k="bascule-intranet",t=0;if(!a)return;try{t=+sessionStorage.getItem(k)||0}catch(e){}if(Date.now()-t<20000){document.addEventListener("DOMContentLoaded",function(){document.body.textContent="Page introuvable ou intranet en cours de mise à jour : réessayez dans une minute."});return}try{sessionStorage.setItem(k,Date.now())}catch(e){}location.replace("/"+${b}+(location.pathname.slice(a[0].length)||"/")+location.search+location.hash)})();`;
const autre = '(a[1].toLowerCase()==="intranet"?"ScoutHub":"intranet")';
let pages = 0, copies = 0;
for (const nom of readdirSync(RACINE)) {
  if (nom.endsWith(".html")) {
    const cible = "/intranet/" + (nom === "index.html" ? "" : nom);
    writeFileSync(join(dest, nom), page(vers(autre), `L’intranet a changé d’adresse : <a href="${cible}">ouvrir l’intranet</a>.`)); pages++;
  } else if (/\.(js|css)$/.test(nom)) { cpSync(join(RACINE, nom), join(dest, nom)); copies++; }
}
cpSync(join(RACINE, "assets"), join(dest, "assets"), { recursive: true });
writeFileSync(join(sortie, "404.html"), page(vers(autre), `Page introuvable. <a href="/intranet/">Ouvrir l’intranet</a>.`));
mkdirSync(join(sortie, "intranet"), { recursive: true });
writeFileSync(join(sortie, "intranet", "index.html"), page(vers(autre), `<a href="/ScoutHub/">Ouvrir l’intranet</a>`));
// SolidCraft (tuile « SolidWorks » de la feuille Outils) : l'adresse de la feuille est /ScoutCAD/, l'application est publiée par le dépôt JavaBatchCSS/ScoutCAD.
// Elle reste ainsi sur une autre origine : elle ne peut pas lire la session de l'intranet.
const SOLIDCRAFT = "https://javabatchcss.github.io/ScoutCAD/";
mkdirSync(join(sortie, "ScoutCAD"), { recursive: true });
writeFileSync(join(sortie, "ScoutCAD", "index.html"), page(`location.replace("${SOLIDCRAFT}"+(location.search||"?lang=fr")+location.hash)`, `<a href="${SOLIDCRAFT}?lang=fr">Ouvrir SolidCraft</a>`).replace("<title>Intranet FSGGB</title>", "<title>SolidCraft</title>"));
writeFileSync(join(sortie, ".nojekyll"), "");
console.log(pages + " pages redirigées, " + copies + " scripts et styles copiés dans " + dest);
