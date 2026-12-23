// Worker d'identité de la fédération (auth.fsggb.workers.dev) : API d'authentification unique pour toutes les
// applications, y compris celles qui ne partagent pas le domaine du portail (Apps Script…). Même code que le
// Worker « scouthub » (../src/auth.js) et même base D1 : les sessions et les comptes sont communs.
// Sont acceptées : les appels de navigateur depuis ORIGINES, et — pour /auth/echange/valider seulement — les appels
// de serveur à serveur sans en-tête Origin (UrlFetchApp d'Apps Script) : le code à usage unique sert alors de preuve.
import { authRoute } from "../src/auth.js";
import { cors } from "../src/commun.js";

const gestionnaire = {
  async fetch(req, env) {
    // Filet : une exception non prévue renvoie une réponse JSON avec les en-têtes CORS (sinon le navigateur affiche « serveur injoignable »).
    try { return await gestionnaire.traiter(req, env); } catch (e) {
      console.error("ERREUR " + new URL(req.url).pathname + " " + String(e && e.stack || e).slice(0, 600));
      const o = req.headers.get("Origin") || "";
      return new Response(JSON.stringify({ type: "error", ok: false, error: { message: "Erreur du serveur : réessayez dans un instant." } }), { status: 500, headers: { ...cors(env, o), "content-type": "application/json", "cache-control": "no-store" } });
    }
  },
  async traiter(req, env) {
    const origine = req.headers.get("Origin") || "", entetes = cors(env, origine), url = new URL(req.url);
    const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { ...entetes, ...(["/auth/app/echanger", "/auth/app/moi", "/auth/app/deconnecter"].includes(url.pathname) ? { "Access-Control-Allow-Origin": "*" } : {}), "content-type": "application/json", "cache-control": "no-store" } });
    const erreur = (status, message) => json(status, { type: "error", error: { message } });
    // Connexion unifiée libre : ces routes n'utilisent aucun cookie (jeton ou code + preuve dans le corps) ; elles sont donc ouvertes à toute origine, y compris une page locale (« null »).
    const routeLibre = ["/auth/app/echanger", "/auth/app/moi", "/auth/app/deconnecter"].includes(url.pathname);
    if (req.method === "OPTIONS" && routeLibre) return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "86400" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: entetes });
    if (req.method === "GET" && url.pathname === "/") return json(200, { ok: true, service: "auth" });
    if (req.method !== "POST") return erreur(405, "Méthode refusée.");
    const serveurAServeur = !origine && (url.pathname === "/auth/echange/valider" || url.pathname === "/auth/session/valider");
    // Applications extérieures (APPS_ORIGINES) : seulement les trois routes de la connexion unifiée, jamais le reste de l'API.
    const routeSso = routeLibre || ["/auth/echange/valider", "/auth/me", "/auth/logout"].includes(url.pathname) && String(env.APPS_ORIGINES || "").split(",").map(s => s.trim()).includes(origine);
    if (!serveurAServeur && !routeSso && !String(env.ORIGINES || "").split(",").map(s => s.trim()).includes(origine)) return erreur(403, "Origine refusée.");
    if (url.pathname.startsWith("/auth/")) return authRoute(req, env, url, json, erreur);
    return erreur(404, "Adresse inconnue.");
  }
};
export default gestionnaire;
