// Vérifie que le serveur répond comme prévu : rejoue les témoins et compare aux réponses de référence (dossier attendu/).
//   node cloudflare/tests/verifier.mjs             contrôle (à lancer avant de fusionner ; fait aussi par GitHub à chaque modification)
//   node cloudflare/tests/verifier.mjs --accepter  enregistre les nouvelles réponses comme référence, APRÈS avoir relu les écarts affichés
import { execFile } from "node:child_process"; import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs"; import { gzipSync, gunzipSync } from "node:zlib";
const ici = new URL("./", import.meta.url), accepter = process.argv.includes("--accepter"); let ko = 0;
const lancer = f => new Promise((ok, non) => execFile(process.execPath, ["--no-warnings", new URL(f, ici).pathname], { maxBuffer: 5e7 }, (e, o, x) => e && !o ? non(new Error(x || e.message)) : ok({ o, e })));
const temoins = ["temoin", "temoin-donnees", "temoin-chatgdb"], [secu, modeles, docs, fichiers, acces, ...reponses] = await Promise.all([lancer("securite.mjs"), lancer("modeles.mjs").catch(e => ({ e: e.message })), lancer("documents.mjs").catch(e => ({ e: e.message })), lancer("fichiers.mjs").catch(e => ({ e: e.message })), lancer("acces-chef.mjs"), ...temoins.map(t => lancer(t + ".mjs"))]);
console.log("Sécurité : " + (secu.e ? secu.o : secu.o.trim().split("\n").length - 1 + " contrôles réussis")); if (secu.e) ko++;
console.log("Dernière version de Claude : " + (modeles.e ? modeles.e : "contrôles réussis")); if (modeles.e) ko++;
console.log("Documents de l'intranet : " + (docs.e ? docs.e : docs.o.trim())); if (docs.e) ko++;
console.log("Mes fichiers : " + (fichiers.e ? fichiers.e : fichiers.o.trim())); if (fichiers.e) ko++;
console.log("Accès chef : " + acces.o.trim()); if (acces.e) ko++;
temoins.forEach((t, i) => {
  const ref = new URL("attendu/" + t + ".json.gz", ici), b = JSON.parse(reponses[i].o), a = existsSync(ref) ? JSON.parse(gunzipSync(readFileSync(ref))) : {};
  const ecarts = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  console.log(t + " : " + Object.keys(b).length + " réponses, " + ecarts.length + " écart(s)");
  for (const k of ecarts.slice(0, 20)) { const x = JSON.stringify(a[k]) || "(absent)", y = JSON.stringify(b[k]) || "(absent)"; let n = 0; while (x[n] === y[n]) n++; console.log("  " + k.slice(0, 100) + "\n    attendu : …" + x.slice(Math.max(0, n - 50), n + 120) + "\n    obtenu  : …" + y.slice(Math.max(0, n - 50), n + 120)); }
  if (accepter && ecarts.length) { mkdirSync(new URL("attendu/", ici), { recursive: true }); writeFileSync(ref, gzipSync(JSON.stringify(b), { level: 9 })); console.log("  → référence enregistrée"); } else ko += ecarts.length;
});
process.exit(ko ? 1 : 0);
