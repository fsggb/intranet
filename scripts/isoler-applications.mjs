// Applications de bureautique faites ailleurs (apps.txt, lignes « release ») : une règle ajoutée à leurs pages les empêche de joindre un serveur.
// Elles travaillent sur l'appareil ; une version piégée ne pourrait ni appeler les serveurs de la fédération, ni envoyer un fichier dehors.
// L'application elle-même n'est pas modifiée. Même règle sur l'intranet Cloudflare : ISOLEES dans cloudflare/intranet/src/index.js.
// Usage : node scripts/isoler-applications.mjs <dossier du site> Word Excel …     À lancer AVANT liste-fichiers.mjs.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const REGLE = "connect-src 'self' blob: data:; frame-src 'self' blob: data:; form-action 'none'; object-src 'none'; base-uri 'self'";
const [site, ...noms] = process.argv.slice(2);
for (const nom of noms) {
  const base = join(site, nom); if (!existsSync(base)) continue;
  let n = 0;
  for (const f of readdirSync(base, { recursive: true })) {
    if (!/\.html?$/i.test(f)) continue;
    const s = readFileSync(join(base, f), "utf8"); if (s.includes(REGLE)) continue;
    const balise = '<meta http-equiv="Content-Security-Policy" content="' + REGLE + '">', t = /<head[^>]*>/i.test(s) ? s.replace(/<head[^>]*>/i, m => m + balise) : balise + s;
    writeFileSync(join(base, f), t); n++;
  }
  console.log(nom + " : " + n + " page(s) isolée(s)");
}
