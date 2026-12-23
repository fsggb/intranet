// Contrôle de syntaxe de tous les fichiers JavaScript des Workers et du portail, EN MODE MODULE (comme Cloudflare).
// `node --check fichier.js` seul donne de faux « OK » sur les fichiers qui utilisent import/export : d'où ce script.
// Usage : node scripts/verifier-syntaxe.mjs   (à lancer avant de fusionner, avec verifier-routes.mjs)
import { readdirSync, statSync, copyFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
const racines = ["cloudflare", ".", "scripts"], vus = new Set(), tmp = mkdtempSync(join(tmpdir(), "syntaxe-")), erreurs = [];
const fichiers = (d, profond) => readdirSync(d).flatMap(n => {
  if (["node_modules", ".git", "backend", "docs"].includes(n)) return [];
  const p = join(d, n), s = statSync(p);
  return s.isDirectory() ? (profond ? fichiers(p, true) : []) : /\.(m?js)$/.test(n) ? [p] : [];
});
for (const r of racines) for (const f of fichiers(r, r !== ".")) {
  if (vus.has(f)) continue; vus.add(f);
  const copie = join(tmp, "c.mjs"); copyFileSync(f, copie);
  const o = spawnSync(process.execPath, ["--check", copie], { encoding: "utf8" });
  if (o.status !== 0) erreurs.push(f + "\n" + (o.stderr || "").split("\n").slice(0, 6).join("\n"));
}
console.log(vus.size + " fichiers vérifiés, " + erreurs.length + " erreur(s).");
if (erreurs.length) { console.log(erreurs.join("\n\n")); process.exit(1); }
