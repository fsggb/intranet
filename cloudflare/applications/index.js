// Sert uniquement les fichiers statiques des applications. Joignable par la liaison de service de l'intranet seulement.
// Les fichiers de plus de 25 Mio (WebAssembly) sont stockés compressés, en morceaux (voir construire.mjs), et remis bout à bout ici, en flux.
// À ne pas défaire (31/12/2026) : la taille annoncée (FixedLengthStream) et « ctx.waitUntil ». Sans eux, un téléchargement sur trois s'arrêtait
// en route, parfois sans erreur : Word restait bloqué sur « Loading ».
const TYPES = { wasm: "application/wasm", js: "text/javascript; charset=utf-8", json: "application/json", bin: "application/octet-stream", ttf: "font/ttf", otf: "font/otf", woff2: "font/woff2", png: "image/png", jpg: "image/jpeg", mp4: "video/mp4", pdf: "application/pdf", data: "application/octet-stream" };
let manifeste = null;
async function lireManifeste(env) {
  if (!manifeste) { try { manifeste = await (await env.ASSETS.fetch("https://outil.interne/_parts.json")).json(); } catch { manifeste = {}; } }
  return manifeste;
}
export default {
  async fetch(req, env, ctx) {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Méthode refusée.", { status: 405 });
    const url = new URL(req.url), cle = decodeURIComponent(url.pathname).replace(/^\//, "");
    const gros = (await lireManifeste(env))[cle];
    if (!gros) return env.ASSETS.fetch(req);
    const ext = cle.slice(cle.lastIndexOf(".") + 1).toLowerCase();
    const headers = { "content-type": TYPES[ext] || "application/octet-stream", "content-encoding": "br", "content-length": String(gros.taille), "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" };
    if (req.method === "HEAD") return new Response(null, { headers, encodeBody: "manual" });
    const { readable, writable } = new FixedLengthStream(gros.taille);
    ctx.waitUntil((async () => {
      try {
        for (let i = 0; i < gros.n; i++) {
          const r = await env.ASSETS.fetch("https://outil.interne/" + encodeURI(cle) + ".__p" + i);
          if (!r.ok || !r.body) throw new Error("morceau manquant");
          await r.body.pipeTo(writable, { preventClose: true });
        }
        await writable.getWriter().close();
      } catch (e) { try { await writable.abort(e); } catch {} }
    })());
    return new Response(readable, { headers, encodeBody: "manual" });   // déjà compressé
  }
};
