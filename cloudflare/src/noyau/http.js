// Noyau du serveur : la porte d'entrée commune des Workers qui répondent au navigateur (auth, scouthub, donnees).
// Une seule façon de contrôler l'origine, de répondre, et d'attraper les erreurs.
import { Erreur, liste } from "./base.js";

export function cors(env, origine) {
  const ok = liste(env.ORIGINES), apps = liste(env.APPS_ORIGINES);   // APPS_ORIGINES : sites extérieurs branchés sur la connexion unifiée
  return {
    "Access-Control-Allow-Origin": ok.includes(origine) || apps.includes(origine) ? origine : ok[0] || "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-scouthub-jeton",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}
const PARTOUT = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "86400" };

// serveur({ service, traiter, lecture, libre, ouvert }) → { fetch }
//   traiter(c)            demandes POST venues d'une origine autorisée ; c = { req, env, ctx, url, chemin, origine, entetes, json, erreur }
//   lecture(c)            facultatif : demandes GET (renvoie une réponse, ou rien pour continuer)
//   libre(chemin)         facultatif : adresses ouvertes à toute origine (elles ne se fient à aucun cookie)
//   ouvert(chemin, origine, env)   facultatif : autres exceptions au contrôle de l'origine
export function serveur({ service, traiter, lecture, libre = () => false, ouvert = () => false }) {
  return {
    async fetch(req, env, ctx) {
      const url = new URL(req.url), chemin = url.pathname, origine = req.headers.get("Origin") || "";
      const entetes = libre(chemin) ? PARTOUT : cors(env, origine);
      const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { ...entetes, "content-type": "application/json", "cache-control": "no-store" } });
      const erreur = (status, message) => json(status, { type: "error", error: { message } });
      try {
        if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: entetes });
        const c = { req, env, ctx, url, chemin, origine, entetes, json, erreur };
        if (req.method === "GET") {
          if (chemin === "/") return json(200, { ok: true, service });
          const rep = lecture && await lecture(c); if (rep) return rep;
        }
        if (req.method !== "POST") return erreur(405, "Méthode refusée.");
        if (!libre(chemin) && !liste(env.ORIGINES).includes(origine) && !ouvert(chemin, origine, env)) return erreur(403, "Origine refusée.");
        return await traiter(c) || erreur(404, "Adresse inconnue.");
      } catch (e) {
        if (e instanceof Erreur) return json(e.code, { type: "error", error: { ...e.detail, message: e.message } });
        // Panne imprévue : le détail reste dans le journal du serveur, la personne reçoit un message simple (avec les en-têtes CORS, sinon le navigateur dit « injoignable »).
        console.error("ERREUR " + chemin + " " + String(e && e.stack || e).slice(0, 600));
        return erreur(500, "Erreur du serveur : réessayez dans un instant.");
      }
    }
  };
}
