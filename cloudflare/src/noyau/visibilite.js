// Noyau du serveur : qui voit quoi (colonne « Visibilité » de la feuille, public d'une entrée, rubriques de documentation).
import { slug } from "./base.js";
import { nomsPortee } from "./comptes.js";
import { feuilleFacultative, lireFeuille } from "./feuilles.js";
import { ROLES, normRole } from "./roles.js";

// Colonne « Visibilité » / « Visible » de la feuille : une seule règle pour tous les onglets. « Public » = tout le monde ; « All » = toute personne
// connectée ; « Chefs », « Chefs de groupe », « Equipe nationale » = ce rôle et au-dessus ; « Vendeurs » = adresses de l'onglet « Vendeurs » (console de la boutique) ; sinon le nom d'un groupe ou d'une unité (virgule = ou).
// Vendeurs de la boutique : ce n'est pas un rôle (un vendeur garde son rôle ailleurs), seulement une liste d'adresses, onglet « Vendeurs » (Nom, Mail).
// Elle décide de ce qui s'AFFICHE dans l'intranet ; la console garde sa propre connexion et sa propre liste (boutique, GOOGLE_VENDEURS).
export const estVendeur = async (env, email) => !!email && (await feuilleFacultative(env, "Vendeurs!A2:B200")).some(l => String(l[1] || "").trim().toLowerCase() === String(email).toLowerCase());
export async function regleVisible(env, u, invite) {
  const role = normRole(u.role), membre = u.fsggb === undefined ? (u.membre === undefined ? true : !!u.membre) : !!u.fsggb, rang = ROLES.indexOf(role);
  if (role === "admin") return () => true;
  const [noms, vendeur] = await Promise.all([nomsPortee(env, u), membre && !invite ? estVendeur(env, u.email) : false]);
  const miens = new Set([slug(noms.groupe), slug(noms.unite)].filter(Boolean)), MIN = { "equipe-nationale": "equipe_nationale", chefs: "chef_unite", "chefs-de-groupe": "chef_groupe" };
  return v => String(v || "").split(/[,;]/).map(x => slug(x.trim())).filter(Boolean)   // case vide : jamais montré par défaut
    .some(k => k === "public" ? true : invite || k === "admin" ? false : k === "all" ? true : k === "vendeurs" ? vendeur : MIN[k] ? membre && rang >= ROLES.indexOf(MIN[k]) : miens.has(k));
}
export const SECTIONS = ["outils", "documentation"];   // sections où l'administrateur peut ajouter une entrée
// Public d'une entrée : liste de jetons « all », « chef_unite » (ce rôle ET au-dessus), « chef_groupe », « equipe_nationale »,
// « admin », « g:<groupe> », « u:<unité> ». Toujours réservé aux membres de la fédération (@fsggb.fr).
export function audienceVisible(p, audience) {
  if (!p.membre) return false;
  const rang = ROLES.indexOf(p.role), national = rang >= ROLES.indexOf("equipe_nationale");
  return String(audience || "").split(",").some(a => {
    if (a === "all") return true;
    if (a === "admin") return p.role === "admin";
    if (ROLES.includes(a)) return rang >= ROLES.indexOf(a);
    if (a.startsWith("g:")) return national || p.groupe_id === a.slice(2);
    if (a.startsWith("u:")) return national || p.unite_id === a.slice(2) || (p.role === "chef_groupe" && !!p.groupe_id && a.slice(2).startsWith(p.groupe_id + "-"));
    return false;
  });
}
// Rubriques de Documentation lues dans le classeur (feuille, colonnes, qui peut les lire). Le filtrage se fait ICI, côté serveur.
//  min : rôle minimum (tout membre @fsggb.fr au-dessus de cette marche) ; portee : lignes limitées au groupe / à l'unité de la personne ;
//  filtre : règle par ligne (colonne « Accès » : TOUS = chefs d'unité et plus, LIMITE = chefs de groupe et plus).
// Rubrique pilotée uniquement par la feuille : toute rubrique du menu « Documentation » dont l'onglet existe dans le classeur
// (colonnes : Titre, Lien, Description, Catégorie) s'affiche sans code supplémentaire ; l'audience est celle du menu.
export const COLS_GENERIQUES = ["titre", "lien", "description", "categorie"];
export const RUBRIQUES = {
  "Bibliographie": { feuille: "Bibliographie", plage: "A2:E500", min: "chef_unite", cols: ["branches", "categorie", "titre", "auteur", "remarques"] },
  "Administratif": { feuille: "Documentation", plage: "A2:H500", min: "chef_unite", cols: ["menu", "categorie", "titre", "lien", "etat", "camp", "acces", "remarques"],
    filtre: (l, rang) => !!l[2] && (String(l[6] || "").toUpperCase() !== "LIMITE" || rang >= ROLES.indexOf("chef_groupe")), sortie: ["menu", "categorie", "titre", "lien", "remarques"] },
  "Revues": { feuille: "Revues", plage: "A2:C1000", min: "chef_unite", cols: ["nom", "numero", "fichier"] },
  "Tutos": { feuille: "Tutos", plage: "A2:F300", min: "chef_unite", cols: ["nom", "type", "lien", "video", "miniature", "description"] },
  // Formulaires d'inscription : les liens sont dans la feuille « Documentation » (catégorie « Formulaires d'inscription »), pas dans un onglet à part.
  "Formulaires": { feuille: "Documentation", plage: "A2:H500", min: "chef_unite", cols: ["menu", "categorie", "titre", "lien", "etat", "camp", "acces", "remarques"],
    filtre: (l, rang) => !!l[2] && slug(l[1]) === "formulaires-d-inscription" && (String(l[6] || "").toUpperCase() !== "LIMITE" || rang >= ROLES.indexOf("chef_groupe")), sortie: ["menu", "categorie", "titre", "lien", "remarques"] },
  "Agenda Fédé": { feuille: "Agenda Fédé", plage: "A2:F500", min: "equipe_nationale", cols: ["tache", "mois", "type", "description", "personne", "faite"] },
  "Lieux de camp": { feuille: "Lieux de camp", plage: "A2:L3000", min: "chef_unite", portee: true, cols: ["groupe", "unite", "annee", "region", "departement", "superficie", "feu", "bois", "eau", "frigos", "abris", "commentaire"] }
};
export async function defDe(env, nom) {
  if (RUBRIQUES[nom]) return RUBRIQUES[nom];
  if (!nom || nom.length > 60 || /[!':]/.test(nom)) return null;
  const menu = await lireFeuille(env, "", "Menu!A2:E100").catch(() => []);
  if (!menu.some(l => l[0] === "Documentation" && String(l[1] || "").trim() === nom)) return null;
  return { feuille: nom, plage: "A2:D500", min: "chef_unite", cols: COLS_GENERIQUES };
}
