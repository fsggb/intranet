// Service d'identité et de contenu (Worker « auth ») : toutes les adresses /auth/*.
// Ce fichier ne contient que l'aiguillage. Les règles vivent dans noyau/, les adresses dans identite/ (une famille par fichier).
// Secret : GMAIL_SA_KEY (compte de service Google). Variables : voir cloudflare/auth/wrangler.jsonc et docs/architecture.md.
import { Erreur } from "./noyau/base.js";
import { exigerPreuve } from "./noyau/appareil.js";
import { sessionEmail } from "./noyau/sessions.js";
import { routes as connexion } from "./identite/connexion.js";
import { routes as applications } from "./identite/applications.js";
import { routes as contenu } from "./identite/contenu.js";
import { routes as partage } from "./identite/partage.js";
import { routes as edition } from "./identite/edition.js";
import { routes as administration } from "./identite/administration.js";

export const ROUTES = { ...connexion, ...applications, ...contenu, ...partage, ...edition, ...administration };
// Demandes qui exigent la signature de l'appareil : tout ce qui donne des droits, montre les comptes ou écrit dans la feuille.
// La règle porte sur le DÉBUT de l'adresse : une nouvelle adresse d'administration est protégée d'office.
export const SIGNEES = /^\/auth\/(admin\/|assistants(\/|$)|cellule$|ligne\/|entree\/|outil\/|outils\/disposer$|textes\/ecrire$|journal$|habilites$|sessions\/)/;

export async function authRoute(c) {
  const route = Object.hasOwn(ROUTES, c.chemin) && ROUTES[c.chemin];
  if (!route) throw new Erreur("Adresse inconnue.", 404);
  const r = await c.req.json().catch(() => ({})) || {};
  if (SIGNEES.test(c.chemin) && c.url.hostname !== "auth.interne") {   // « auth.interne » : appel d'un autre Worker de la fédération (liaison de service), qui a déjà vérifié la signature
    await sessionEmail(c.env, r.token);   // la session d'abord : une session finie reste « expirée »
    await exigerPreuve(c.env, c.chemin, r);
  }
  return route({ ...c, r });
}
