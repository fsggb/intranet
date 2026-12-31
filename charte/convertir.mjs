// Charte de la fédération : remplace les couleurs écrites en dur d'une feuille de style par des variables,
// et écrit les deux thèmes (clair : couleurs d'origine, inchangées ; sombre : charte/couleurs.json).
//   node convertir.mjs [--verifier] [--papier "sélecteurs"] [--sombre-dans "sélecteurs"] [--barre "sélecteurs"] sortie.css feuille.css…
// --papier : zones qui restent claires dans le thème sombre (feuilles à imprimer, carte). --verifier : échoue si une feuille contient encore une couleur en dur.
// Sans danger à relancer : les couleurs déjà converties sont conservées. L'impression est toujours claire.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i < 0 ? "" : args.splice(i, 2)[1]; };
const papier = opt("--papier"), sombreDans = opt("--sombre-dans"), barre = opt("--barre"), v = args.indexOf("--verifier"), verifier = v >= 0 && !!args.splice(v, 1);
const [sortie, ...feuilles] = args, C = JSON.parse(readFileSync(new URL("couleurs.json", import.meta.url), "utf8"));
const S = C.sombre, NOMS = { white: "#ffffff", black: "#000000" };
function lire(c) {   // → [r, v, b, alpha]
  c = NOMS[c.toLowerCase()] || c; let m;
  if (c[0] === "#") { let h = c.slice(1); if (h.length < 5) h = [...h].map(x => x + x).join(""); const n = [0, 2, 4, 6].map(i => parseInt(h.slice(i, i + 2), 16)); return [n[0], n[1], n[2], h.length === 8 ? +(n[3] / 255).toFixed(3) : 1]; }
  if ((m = /^rgba?\(([^)]+)\)$/i.exec(c))) { const n = m[1].split(/[\s,/]+/).filter(Boolean).map(x => x.endsWith("%") ? parseFloat(x) / 100 : +x); return n.some(isNaN) ? null : [n[0], n[1], n[2], n[3] ?? 1]; }
  return null;
}
const tsl = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const x = Math.max(r, g, b), n = Math.min(r, g, b), l = (x + n) / 2, d = x - n; if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)); return [60 * (x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4), s, l]; };
const rvb = (h, s, l) => { const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; };
const ecrire = (c, a) => a >= 1 ? "#" + c.map(x => x.toString(16).padStart(2, "0")).join("") : `rgba(${c.join(",")},${a})`;
const marine = (h, s, l) => h > 215 && h < 255 && s > .3;
// La couleur sombre qui remplace une couleur claire, selon son rôle. null = on garde la couleur d'origine.
function sombre(role, c) {
  const [h, s, l] = tsl(c), a = c[3], t = (nom, al = a) => ecrire(lire(S[nom]).slice(0, 3), al), chroma = (Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3))) / 255;
  if (role === "o") return a < 1 && l < .35 ? ecrire([0, 0, 0], +Math.min(.75, a * 2.6).toFixed(2)) : a >= 1 ? sombre("l", c) : null;
  if (role === "f") {
    if (l > .99) return a < .4 ? null : t("panel");
    if (l < .3 && marine(h, s, l)) return a < .35 ? ecrire(lire(S.accent).slice(0, 3), +(a * 1.6).toFixed(3)) : a < .97 ? ecrire(lire(S.barre).slice(0, 3), a) : t(l < .22 ? "navy" : "navy-2");
    if (l < .5 && a < .2) return ecrire([255, 255, 255], a);
    if (l < .72) return null;
    if (chroma < .075) return l > .965 ? t("bg") : l > .9 ? t("navy-3") : t("line-2");
    if (marine(h, s, l)) return l > .97 ? t("bg") : l > .9 ? t("navy-3") : t("line-2");
    return ecrire(rvb(h, Math.min(.36, s * .5), .2 + (1 - l) * .25), a);
  }
  if (role === "l") {
    if (l < .3 && marine(h, s, l)) return a < .4 ? t("line") : t("accent");
    if (chroma < .09 || marine(h, s, l)) return l > .985 ? (a < 1 ? null : t("panel")) : l > .86 ? t("line") : l > .7 ? t("line-2") : l < .3 ? t(a < .4 ? "line" : "muted") : null;
    return l > .72 ? ecrire(rvb(h, Math.min(.45, s), .36), a) : null;
  }
  // texte et traits
  if (l > .6) return null;
  if (marine(h, s, l) && s > .55) return t(l < .25 ? "accent" : "accent-2");
  if (chroma < .22 && l < .62) return t(l < .27 ? "ink" : l < .4 ? "ink" : "muted", l < .4 && l >= .27 ? a * .86 : a);
  return ecrire(rvb(h, Math.min(.85, s), Math.max(.7, 1 - l * .75)), a);
}
const role = p => /^(background|background-color|background-image)$/.test(p) ? "f" : /^(color|fill|stroke|caret-color|text-decoration(-color)?|accent-color|-webkit-text-fill-color)$/.test(p) ? "t" : /^(border|outline|column-rule)/.test(p) ? "l" : /^(box-shadow|text-shadow|filter|-webkit-text-stroke)$/.test(p) ? "o" : "";
const trouve = new Map(), COULEUR = /#[0-9a-f]{3,8}\b|rgba?\([^()]*\)|\b(?:white|black)\b/gi; let reste = 0;
function variable(r, brut, garde) {
  const c = lire(brut); if (!c || c[3] === 0) return brut; const d = garde ? null : sombre(r, c); if (!d || d === ecrire(c.slice(0, 3), c[3])) return brut;
  const n = `--${r}-` + ecrire(c.slice(0, 3), 1).slice(1) + (c[3] < 1 ? "-" + String(Math.round(c[3] * 100)).padStart(2, "0") : ""); trouve.set(n, [ecrire(c.slice(0, 3), c[3]), d]); reste++; return `var(${n})`;
}
const hors = (texte, f) => texte.split(/(url\((?:"[^"]*"|'[^']*'|[^)]*)\)|"[^"]*"|'[^']*'|var\([^()]*\))/).map((x, i) => i % 2 ? x : f(x)).join("");   // jamais dans une image, un texte ou une variable
function regle(corps) {
  const morceaux = hors(corps, x => x.replace(/;/g, "\u0001")).split("\u0001"), decl = morceaux.map(d => /^(\s*(?:\/\*[\s\S]*?\*\/\s*)*)([-\w]+)(\s*:\s*)([\s\S]*)$/.exec(d));
  // fond franc (or, vert, rouge…) gardé tel quel : le texte posé dessus reste aussi tel quel
  const fond = decl.map(m => m && role(m[2]) === "f" ? m[4] : "").join(" "), nomme = /var\(--(gold|ok|warn|danger)\)/.test(fond), vus = fond.match(COULEUR) || [];
  const franc = nomme || vus.length > 0 && !/gradient/.test(fond) && vus.every(x => { const c = lire(x); return c && c[3] > .5 && !sombre("f", c) && tsl(c)[2] > .4; });
  return morceaux.map((d, i) => { const m = decl[i], r = m && role(m[2]); if (!r) return d;
    let val = hors(m[4], x => x.replace(COULEUR, y => variable(r, y, franc && r === "t")));
    if ((r === "t" || r === "l") && !(franc && r === "t")) val = val.replace(/var\(--navy(-2|-soft)?\)/g, (x, y) => { reste++; return y ? "var(--accent-2)" : "var(--accent)"; });
    if (r === "t" && franc) val = val.replace(/var\(--navy(-2|-soft)?\)/g, () => { reste++; return "#000761"; });   // marine sur or : lisible dans les deux thèmes
    return m[1] + m[2] + m[3] + val; }).join(";");
}
function feuille(css) {   // parcours des blocs ; rien n'est touché dans @media print, @font-face ni dans la racine
  let out = "", i = 0;
  const bloc = (stop) => { let debut = i; while (i < css.length) { const c = css[i];
      if (c === "/" && css[i + 1] === "*") { i = css.indexOf("*/", i) + 2; if (i < 2) i = css.length; continue; }
      if (c === '"' || c === "'") { i++; while (i < css.length && css[i] !== c) { if (css[i] === "\\") i++; i++; } i++; continue; }
      if (c === "}" && stop) { out += css.slice(debut, i + 1); i++; return; }
      if (c === ";") { i++; continue; }
      if (c === "{") { const sel = css.slice(debut, i).replace(/\/\*[\s\S]*?\*\//g, "").split(";").pop().trim(); out += css.slice(debut, i + 1); i++;
        if (/^@(media|supports|container|layer)/.test(sel) && !/^@media\s+print/.test(sel)) bloc(true);
        else { const d = i; let n = 1; while (i < css.length && n) { if (css[i] === '"' || css[i] === "'") { const q = css[i++]; while (i < css.length && css[i] !== q) { if (css[i] === "\\") i++; i++; } } else if (css[i] === "{") n++; else if (css[i] === "}") n--; i++; }
          const corps = css.slice(d, i - 1), brut = /^@/.test(sel) && !/^@(-webkit-)?keyframes/.test(sel) || /^:root\b/.test(sel) || /data-theme/.test(sel);
          out += (brut ? corps : /^@/.test(sel) ? corps.replace(/\{([^{}]*)\}/g, (x, y) => "{" + regle(y) + "}") : regle(corps)) + "}"; }
        debut = i; continue; }
      i++; } out += css.slice(debut); };
  bloc(false); return out;
}
const connus = existsSync(sortie) ? [...readFileSync(sortie, "utf8").matchAll(/(--[ftlo]-[0-9a-f]{6}(?:-\d\d)?):([^;}]+)/g)] : [], racine = {};
for (const f of feuilles) {
  const avant = readFileSync(f, "utf8"), n0 = reste, apres = feuille(avant);
  if (verifier) { if (reste > n0) { console.error(f + " : " + (reste - n0) + " couleur(s) en dur, à convertir (node charte/convertir.mjs)"); process.exitCode = 1; } }
  else if (apres !== avant) writeFileSync(f, apres);
  for (const m of apres.matchAll(/:root\s*\{([^}]*)\}/g)) for (const x of m[1].matchAll(/--([\w-]+)\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))\s*(?=;|$)/gi)) racine[x[1]] ??= x[2];
  for (const x of apres.matchAll(/var\((--([ftlo])-([0-9a-f]{6})(?:-(\d\d))?)\)/g)) if (!trouve.has(x[1])) { const c = [...lire("#" + x[3]).slice(0, 3), x[4] ? +x[4] / 100 : 1]; trouve.set(x[1], [ecrire(c.slice(0, 3), c[3]), sombre(x[2], c) || ecrire(c.slice(0, 3), c[3])]); }
}
const alias = k => C.alias[k] || k, cles = [...trouve.keys()].sort(), nommes = Object.keys(racine).filter(k => S[alias(k)]);
const ajout = Object.keys(C.clair).filter(k => !(k in racine)), ligne = o => o.map(([k, x]) => `${k}:${x}`).join(";");
const clair = ligne([...nommes.map(k => ["--" + k, racine[k]]), ...ajout.map(k => ["--" + k, C.clair[k]]), ...cles.map(k => [k, trouve.get(k)[0]])]);
const nuit = ligne([...nommes.map(k => ["--" + k, S[alias(k)]]), ...ajout.map(k => ["--" + k, S[k]]), ["--shadow", "0 2px 10px rgba(0,0,0,.4)"], ["--shadow-l", "0 12px 34px rgba(0,0,0,.55)"], ["--sh1", "0 2px 10px rgba(0,0,0,.4)"], ["--sh2", "0 12px 34px rgba(0,0,0,.55)"], ...cles.map(k => [k, trouve.get(k)[1]])]);
const D = ":root[data-theme=dark]", dans = l => l.split(",").map(s => D + " " + s.trim()).join(",");
const css = `/* Fichier écrit par charte/convertir.mjs (dépôt de l'intranet) : ne pas le modifier à la main.\n   Clair : couleurs d'origine. Sombre : thème du Carnet de chants, le même partout. L'impression est toujours claire. */\n:root{${clair};color-scheme:light}\n@media screen{\n${D}{${nuit};color-scheme:dark}\n`
  + (papier ? `${dans(papier)}{${clair};color-scheme:light;color:var(--ink)}\n` : "") + (sombreDans ? `${dans(sombreDans)}{${nuit};color-scheme:dark;color:var(--ink)}\n` : "")
  + `:where(${D} dialog){background-color:var(--panel);color:var(--ink)}:where(${D}) :where(select,textarea,input:not([type=range],[type=checkbox],[type=radio],[type=color],[type=file],[type=image])){background-color:${S.bg};color:var(--ink);border-color:var(--line-2)}\n`
  + (barre ? `${dans(barre)}{background:${S.barre};box-shadow:0 1px 0 ${S.line}}\n` : "") + "}\n";
if (!verifier) { writeFileSync(sortie, css); console.log(`${reste} couleurs converties, ${cles.length} variables, ${Math.round(css.length / 1024)} Ko`); }
else if (!process.exitCode) console.log("couleurs : charte respectée");
