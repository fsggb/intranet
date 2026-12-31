// Noyau du serveur : tables de la base des comptes créées à la première utilisation (les autres sont dans schema.sql). Une seule définition de chacune.
const TABLES = {
  sessions_cles: "hash TEXT PRIMARY KEY, x TEXT NOT NULL, y TEXT NOT NULL, cree INTEGER NOT NULL",
  limites: "cle TEXT PRIMARY KEY, heure INTEGER NOT NULL, n INTEGER NOT NULL",
  app_autorisations: "email TEXT NOT NULL, origine TEXT NOT NULL, scopes TEXT NOT NULL DEFAULT '', nom TEXT NOT NULL DEFAULT '', cree INTEGER NOT NULL, maj INTEGER NOT NULL, PRIMARY KEY (email, origine)",
  app_codes: "hash TEXT PRIMARY KEY, email TEXT NOT NULL, origine TEXT NOT NULL, challenge TEXT NOT NULL, scopes TEXT NOT NULL, exp INTEGER NOT NULL",
  app_jetons: "hash TEXT PRIMARY KEY, email TEXT NOT NULL, origine TEXT NOT NULL, scopes TEXT NOT NULL, cree INTEGER NOT NULL, exp INTEGER NOT NULL",
  actions: "id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, email TEXT NOT NULL, type TEXT NOT NULL, detail TEXT NOT NULL",
  prefs: "email TEXT NOT NULL, cle TEXT NOT NULL, valeur TEXT NOT NULL, maj INTEGER NOT NULL, PRIMARY KEY (email, cle)",
  dispo_attente: "cle TEXT PRIMARY KEY, nom TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', section TEXT NOT NULL DEFAULT '', ordre INTEGER",
  outil_modifs: "cle TEXT PRIMARY KEY, nom TEXT, description TEXT, url TEXT, image TEXT, publique TEXT, masque INTEGER NOT NULL DEFAULT 0, maj INTEGER NOT NULL",
  neurons: "jour TEXT PRIMARY KEY, n REAL NOT NULL DEFAULT 0, appels INTEGER NOT NULL DEFAULT 0",
  dictees: "jour TEXT NOT NULL, qui TEXT NOT NULL, s REAL NOT NULL DEFAULT 0, PRIMARY KEY (jour, qui)",
  fichiers_comptes: "email TEXT PRIMARY KEY, octets INTEGER NOT NULL, maj INTEGER NOT NULL",
  vignettes: "cle TEXT PRIMARY KEY, type TEXT NOT NULL, donnees TEXT NOT NULL, maj INTEGER NOT NULL"
};
const pretes = new WeakMap();   // base → tables déjà vérifiées par cette instance : une seule fois chacune
// Renvoie true la première fois (pratique pour un ménage), false ensuite.
export async function tables(env, ...noms) {
  let vues = pretes.get(env.DB); if (!vues) pretes.set(env.DB, vues = new Set());
  const manquent = noms.filter(n => !vues.has(n)); if (!manquent.length) return false;
  for (const n of manquent) await env.DB.prepare("CREATE TABLE IF NOT EXISTS " + n + " (" + TABLES[n] + ")").run();
  for (const n of manquent) vues.add(n);
  return true;
}
