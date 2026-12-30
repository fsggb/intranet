// Worker d'identité de la fédération (auth.fsggb.workers.dev) : comptes, sessions, contenu du portail, connexion unifiée des applications.
// Appels acceptés : les pages des sites de la fédération (ORIGINES) ; toute origine pour les adresses « libres », qui n'utilisent ni cookie ni
// session (un code et sa preuve suffisent) ; un serveur (sans en-tête Origin) pour valider un code ou une session.
import { authRoute } from "../src/auth.js";
import { serveur } from "../src/noyau/http.js";
import { liste } from "../src/noyau/base.js";

const LIBRES = new Set(["/auth/app/echanger", "/auth/app/moi", "/auth/app/deconnecter"]);
const SERVEUR = new Set(["/auth/echange/valider", "/auth/session/valider"]);
const APPLICATIONS = new Set(["/auth/echange/valider", "/auth/me", "/auth/logout"]);   // seules adresses ouvertes aux sites extérieurs (APPS_ORIGINES)

export default serveur({
  service: "auth",
  libre: chemin => LIBRES.has(chemin),
  ouvert: (chemin, origine, env) => (!origine && SERVEUR.has(chemin)) || (APPLICATIONS.has(chemin) && liste(env.APPS_ORIGINES).includes(origine)),
  traiter: c => c.chemin.startsWith("/auth/") ? authRoute(c) : null
});
