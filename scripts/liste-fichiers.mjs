// Écrit <application>/_fichiers.json : liste exacte des fichiers et de leur taille, pour le téléchargement hors ligne (hors-ligne.js).
// Usage : node scripts/liste-fichiers.mjs <dossier du site> Word Excel …     À lancer AVANT tout découpage des gros fichiers.
import { readdirSync, statSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
const INUTILE = /(\.(br|gz|map|md|d\.ts)|(^|\/)(LICENSE[^\/]*|package\.json|_fichiers\.json|\.[^\/]*))$/i;
export function ecrireListe(site, nom) {
  const base = join(site, nom), fichiers = [], h = createHash("sha1");
  if (!existsSync(join(base, "index.html"))) return null;
  (function parcourir(rel) {
    for (const n of readdirSync(join(base, rel)).sort()) {
      const r = rel ? rel + "/" + n : n, st = statSync(join(base, r));
      if (st.isDirectory()) { parcourir(r); continue; }
      if (INUTILE.test(r)) continue;
      fichiers.push([r, st.size]); h.update(r + ":" + st.size + ":"); h.update(readFileSync(join(base, r)));
    }
  })("");
  const liste = { version: h.digest("hex").slice(0, 12), taille: fichiers.reduce((t, f) => t + f[1], 0), fichiers };
  writeFileSync(join(base, "_fichiers.json"), JSON.stringify(liste));
  return liste;
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const [site, ...noms] = process.argv.slice(2);
  for (const n of noms) { const l = ecrireListe(site, n); console.log(n, l ? l.fichiers.length + " fichiers, " + (l.taille / 1048576 | 0) + " Mio" : "absente"); }
}
