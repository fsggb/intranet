// ---------- Avions en vol (ScoutMap, « Ciel et météo ») ----------
// adsb.lol publie gratuitement les positions (licence ODbL), mais un navigateur n'a pas le droit de le lire depuis un autre site : on relaie.
// Le lieu est arrondi à un demi-degré : adsb.lol ne sait pas où se trouve l'utilisateur, et tous les voisins partagent la même réponse, gardée 8 secondes.
export async function avions(req, env, ctx, url) {
  const rep = (s, o, d) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*", "cache-control": d ? "public, max-age=" + d : "no-store" } });
  const ref = req.headers.get("Referer") || req.headers.get("Origin") || "", ok = String(env.ORIGINES || "").split(",").map(x => x.trim()).filter(Boolean).concat(["http://localhost", "http://127.0.0.1"]);
  if (!ok.some(o => ref === o || ref.startsWith(o + "/") || ref.startsWith(o + ":"))) return rep(403, { erreur: "Réservé aux applications de ScoutHub." });
  const nb = n => { const v = url.searchParams.get(n); return v === null || !/^-?\d{1,3}(\.\d+)?$/.test(v) ? NaN : Math.round(+v * 2) / 2; }, lat = nb("lat"), lon = nb("lon");
  if (!(Math.abs(lat) <= 85 && Math.abs(lon) <= 180)) return rep(400, { erreur: "Lieu illisible." });
  const milles = url.searchParams.get("large") === "1" ? 250 : 100;   // milles nautiques : 460 ou 185 km
  const cle = new Request("https://cache.scouthub/avions/" + milles + "/" + lat + "/" + lon), garde = await caches.default.match(cle); if (garde) return garde;
  let j; try { const r = await fetch("https://api.adsb.lol/v2/point/" + lat + "/" + lon + "/" + milles, { headers: { "User-Agent": "ScoutHub-FSGGB" }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw 0; j = await r.json(); } catch { return rep(502, { erreur: "Le service des avions ne répond pas." }); }
  const t = +j.now || Date.now();
  const l = (Array.isArray(j.ac) ? j.ac : []).filter(a => typeof a.lat === "number" && typeof a.lon === "number" && typeof (a.alt_geom ?? a.alt_baro) === "number" && a.gs > 40).map(a => [
    String(a.flight || a.r || "").trim().slice(0, 10), String(a.t || "").slice(0, 6), +a.lat.toFixed(4), +a.lon.toFixed(4), Math.round((a.alt_geom ?? a.alt_baro) * 0.3048), Math.round(a.gs * 1.852), Math.round(a.track || 0), +(a.seen_pos || 0).toFixed(1)]);
  const res = rep(200, { t, avions: l }, 8); ctx.waitUntil(caches.default.put(cle, res.clone())); return res;
}
