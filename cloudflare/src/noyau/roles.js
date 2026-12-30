// Noyau du serveur : les rôles, du plus petit au plus grand. Seule définition côté serveur (côté navigateur : noyau.js).
export const ROLES = ["adherent", "parent", "chef_unite", "chef_groupe", "equipe_nationale", "admin"];
export const normRole = r => ROLES.includes(r) ? r : "adherent";
export const rang = r => ROLES.indexOf(normRole(r));
export const auMoins = (role, min) => rang(role) >= ROLES.indexOf(min);
// Qui partage un accès, d'après les colonnes Groupe et Unité de la feuille : vides = équipe nationale ; groupe seul ou unité « … : Groupe » = chef de groupe ; sinon chef d'unité.
export const estGroupe = unite => /:\s*groupe$/i.test(String(unite || "").trim());
export const roleDeLigne = (g, u) => !g && !u ? "equipe_nationale" : (g && (!u || estGroupe(u))) ? "chef_groupe" : "chef_unite";
// Date « jj/mm/aaaa » ou « aaaa-mm-jj » → fin de journée (ms), ou null si vide
export const dateFin = t => { t = String(t || "").trim(); let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t); if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], 23, 59, 59); m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], 23, 59, 59) : null; };
