// Assemble le dossier « build » : pour chaque ligne « release » de apps.txt, la dernière version publiée du dépôt (archive « <nom>-web-*.zip »),
// décompressée telle quelle dans build/<dossier>/. Équivalent de l'étape « Assembler le site » de l'ancien workflow GitHub Pages.
// Variable facultative GITHUB_TOKEN : évite la limite de requêtes anonymes de l'API GitHub.
import { readFileSync, mkdirSync, rmSync, readdirSync, statSync, existsSync, writeFileSync, cpSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { brotliCompressSync, constants as Z } from "node:zlib";
import { ecrireListe } from "../../scripts/liste-fichiers.mjs";

const ICI = new URL(".", import.meta.url).pathname, BUILD = join(ICI, "build");
const apps = readFileSync(join(ICI, "../../apps.txt"), "utf8").split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#")).map(l => l.split(/\s+/))
  .filter(([type]) => type === "release");
const entetes = { "user-agent": "scouthub-build", accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { authorization: "Bearer " + process.env.GITHUB_TOKEN } : {}) };
rmSync(BUILD, { recursive: true, force: true }); mkdirSync(BUILD, { recursive: true });
const versions = {}; let echecs = 0;
for (const [, dossier, depot, arg] of apps) {
  try {
    const motif = new RegExp("^" + arg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "-web-.*\\.zip$");
    let rel = null, asset = null;
    try { rel = await (await fetch(`https://api.github.com/repos/${depot}/releases/latest`, { headers: entetes })).json(); asset = (rel.assets || []).find(a => motif.test(a.name)); } catch {}
    if (!asset) {   // secours sans l'API (limite de requêtes anonymes) : page publique de la dernière version
      const r1 = await fetch(`https://github.com/${depot}/releases/latest`, { redirect: "manual", headers: { "user-agent": "scouthub-build" } });
      const tag = decodeURIComponent(((r1.headers.get("location") || "").match(/\/releases\/tag\/(.+)$/) || [])[1] || "");
      if (!tag) throw new Error("dernière version introuvable");
      const html = await (await fetch(`https://github.com/${depot}/releases/expanded_assets/${encodeURIComponent(tag)}`, { headers: { "user-agent": "scouthub-build" } })).text();
      const m = [...html.matchAll(/href="(\/[^"]+\/releases\/download\/[^"]+\/([^"\/]+\.zip))"/g)].find(x => motif.test(decodeURIComponent(x[2])));
      if (!m) throw new Error("archive « " + arg + "-web-*.zip » introuvable");
      rel = { tag_name: tag }; asset = { browser_download_url: "https://github.com" + m[1] };
    }
    const rep = await fetch(asset.browser_download_url, { redirect: "follow" });
    if (!rep.ok) throw new Error("téléchargement HTTP " + rep.status);
    const tmp = join(tmpdir(), "app-" + dossier); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
    writeFileSync(join(tmp, "a.zip"), Buffer.from(await rep.arrayBuffer()));
    execFileSync("unzip", ["-q", join(tmp, "a.zip"), "-d", join(tmp, "u")]);
    const sousDossiers = readdirSync(join(tmp, "u")).filter(n => statSync(join(tmp, "u", n)).isDirectory()), fichiers = readdirSync(join(tmp, "u")).filter(n => !statSync(join(tmp, "u", n)).isDirectory());
    const racine = sousDossiers.length === 1 && !fichiers.length ? join(tmp, "u", sousDossiers[0]) : join(tmp, "u");
    const dest = join(BUILD, dossier); cpSync(racine, dest, { recursive: true, dereference: true });
    // Certaines versions rangent le chargeur dans app/ alors qu'il importe ./snippets/ livré à la racine : copie à côté (aucun fichier de l'application n'est modifié).
    if (existsSync(join(dest, "app")) && existsSync(join(dest, "snippets")) && !existsSync(join(dest, "app", "snippets"))) cpSync(join(dest, "snippets"), join(dest, "app", "snippets"), { recursive: true });
    ecrireListe(BUILD, dossier);   // pour le téléchargement hors ligne ; avant le découpage des gros fichiers
    versions[dossier] = rel.tag_name; console.log(dossier, rel.tag_name);
  } catch (e) { echecs++; console.error("::warning:: " + dossier + " : " + e.message); }
}
// Cloudflare refuse les fichiers de plus de 25 Mio (moteur de Word : 133 Mo). On les compresse ici une fois pour toutes (brotli, 4 fois plus petit),
// puis on les découpe en morceaux de 20 Mio (nom.__p0, nom.__p1, …) que index.js remet bout à bout. Décompressé par le navigateur, le fichier est identique à l'original.
// _parts.json : { "Word/x.wasm": { n: nombre de morceaux, taille: octets compressés } }. La taille annoncée permet au navigateur de refuser un fichier coupé en route.
const MORCEAU = 20 * 1024 * 1024, parts = {};
(function parcourir(rel) {
  for (const nom of readdirSync(join(BUILD, rel))) {
    const r = rel ? rel + "/" + nom : nom, chemin = join(BUILD, r), st = statSync(chemin);
    if (st.isDirectory()) { parcourir(r); continue; }
    if (st.size <= 24 * 1024 * 1024) continue;
    const br = brotliCompressSync(readFileSync(chemin), { params: { [Z.BROTLI_PARAM_QUALITY]: 5, [Z.BROTLI_PARAM_LGWIN]: 22, [Z.BROTLI_PARAM_SIZE_HINT]: st.size } });
    let n = 0; for (let off = 0; off < br.length; off += MORCEAU, n++) writeFileSync(chemin + ".__p" + n, br.subarray(off, off + MORCEAU));
    rmSync(chemin); parts[r] = { n, taille: br.length }; console.log("compressé : " + r + " (" + (st.size / 1048576 | 0) + " Mio -> " + (br.length / 1048576 | 0) + " Mio, " + n + " morceau(x))");
  }
})("");
writeFileSync(join(BUILD, "_parts.json"), JSON.stringify(parts));
writeFileSync(join(BUILD, "mirrors.json"), JSON.stringify(versions));
console.log(Object.keys(versions).length + " applications assemblées, " + echecs + " échec(s)");
if (!Object.keys(versions).length) process.exit(1);   // rien d'assemblé : ne pas publier un site vide
