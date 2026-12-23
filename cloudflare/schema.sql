-- Consommation de ChatGDB par personne : une ligne par appel à Claude
CREATE TABLE IF NOT EXISTS usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  ts INTEGER NOT NULL,            -- millisecondes
  modele TEXT NOT NULL,
  entree INTEGER NOT NULL DEFAULT 0,
  sortie INTEGER NOT NULL DEFAULT 0,
  recherches INTEGER NOT NULL DEFAULT 0,
  dollars REAL NOT NULL DEFAULT 0,
  credits INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS usage_email_ts ON usage (email, ts);

-- Neurons Workers AI consommés par jour (créée aussi à la demande par le Worker)
CREATE TABLE IF NOT EXISTS neurons (jour TEXT PRIMARY KEY, n REAL NOT NULL DEFAULT 0, appels INTEGER NOT NULL DEFAULT 0);

-- ===== Rupture avec Apps Script : identité et sessions (remplace PropertiesService « u: » et « s: ») =====
-- Comptes @fsggb.fr. role : membre | responsable | admin (ROLES de l'ancien Code.gs à reprendre tel quel côté client).
CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  role TEXT NOT NULL DEFAULT 'membre',
  name TEXT NOT NULL DEFAULT '',
  google INTEGER NOT NULL DEFAULT 0,      -- 1 si déjà prouvé par Google au moins une fois
  picture TEXT NOT NULL DEFAULT '',       -- photo de compte Google (URL), jamais pour un compte prouvé par code e-mail
  fsggb INTEGER NOT NULL DEFAULT 1,       -- 0 pour un compte Google personnel externe (ACCÈS MEMBRE ouvert à tous)
  created INTEGER NOT NULL
);

-- Sessions ouvertes (jeton = sha256 envoyé au navigateur ; seul son empreinte est stockée).
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  exp INTEGER NOT NULL,                   -- expiration, millisecondes epoch
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_exp ON sessions (exp);

-- Codes de connexion à 6 chiffres, par e-mail (remplace CacheService « cd: »/« cl: »/« cn: » ; purge périodique des lignes expirées).
CREATE TABLE IF NOT EXISTS login_codes (
  email TEXT PRIMARY KEY,
  hash TEXT NOT NULL,                     -- sha256(sel + ':' + email + ':' + code)
  sel TEXT NOT NULL,
  essais INTEGER NOT NULL DEFAULT 0,
  envoye INTEGER NOT NULL,                -- horodatage du dernier envoi (anti-rafale)
  demandes INTEGER NOT NULL DEFAULT 1,    -- demandes dans l'heure glissante (anti-abus)
  demandes_depuis INTEGER NOT NULL,
  exp INTEGER NOT NULL
);

-- Quota global d'envoi de codes (protège le compte Gmail d'expéditeur), une ligne par jour calendaire Europe/Paris.
-- Partagé avec le lien magique (même compte d'envoi, même anti-abus).
CREATE TABLE IF NOT EXISTS login_codes_quota (jour TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);

-- ===== Groupes et unités : portée des rôles chef_groupe / chef_unite pour les futures données sensibles =====
-- (fiches sanitaires, listes d'adhérents…). Un chef_groupe voit tout son groupe (toutes ses unités) ; un
-- chef_unite ne voit que la sienne. Référence par identifiant court (slug), jamais par le nom affiché, qui
-- peut changer sans casser les données déjà liées.
CREATE TABLE IF NOT EXISTS groupes (id TEXT PRIMARY KEY, nom TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS unites (
  id TEXT PRIMARY KEY,
  groupe_id TEXT NOT NULL REFERENCES groupes(id),
  nom TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS unites_groupe ON unites (groupe_id);

-- Portée d'un compte : quel groupe/unité il représente (chef_groupe : groupe_id seul ; chef_unite : les deux ;
-- équipe nationale/admin : aucun, ils voient tout ; adhérent/parent : le groupe/unité auquel la personne appartient).
-- Table à part (plutôt qu'une colonne ajoutée à « users ») pour que ce fichier reste rejouable sans erreur.
CREATE TABLE IF NOT EXISTS portees (
  email TEXT PRIMARY KEY REFERENCES users(email),
  groupe_id TEXT REFERENCES groupes(id),
  unite_id TEXT REFERENCES unites(id)
);

-- Liens magiques (un clic à la place des 6 chiffres) : le jeton lui-même sert de clé, son empreinte seule est stockée.
CREATE TABLE IF NOT EXISTS magic_links (
  hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  envoye INTEGER NOT NULL,
  demandes INTEGER NOT NULL DEFAULT 1,
  demandes_depuis INTEGER NOT NULL,
  exp INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS magic_links_email ON magic_links (email);

-- Codes d'échange à usage unique (SSO vers les applications hors domaine) : seule l'empreinte du code est stockée,
-- durée de vie 60 s, liés à une application précise (aud) ; supprimés à la première utilisation.
CREATE TABLE IF NOT EXISTS echanges (
  hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  aud TEXT NOT NULL,
  exp INTEGER NOT NULL
);

-- Accès chef déduit de la feuille « Groupes et unités » (remplie par le Worker donnees à chaque synchronisation).
CREATE TABLE IF NOT EXISTS habilitations (
  email TEXT PRIMARY KEY,
  role TEXT NOT NULL,                     -- chef_groupe | chef_unite
  groupe_id TEXT,
  unite_id TEXT,
  maj INTEGER NOT NULL,
  expire INTEGER                          -- fin d'un partage à un assistant (ms) ; vide : sans limite
);
-- Ouverture des données sensibles : jeton de 15 minutes obtenu par ré-authentification Google récente (empreinte seule).
CREATE TABLE IF NOT EXISTS sessions_donnees (
  hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  exp INTEGER NOT NULL
);

-- Entrées ajoutées par l'administrateur (applications, documentation) avec leur public (filtré côté serveur).
CREATE TABLE IF NOT EXISTS entrees (
  id TEXT PRIMARY KEY,
  section TEXT NOT NULL,                  -- outils | documentation
  nom TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  audience TEXT NOT NULL,                 -- jetons séparés par des virgules : all, chef_unite, chef_groupe, equipe_nationale, admin, g:<groupe>, u:<unité>
  maj INTEGER NOT NULL
);

-- Disposition des outils dynamiques (feuille « Outils » : cle « o:<nom> » ; entrées de l'administrateur : cle « e:<id> »).
CREATE TABLE IF NOT EXISTS disposition (
  cle TEXT PRIMARY KEY,
  nom TEXT NOT NULL DEFAULT '',           -- nom affiché si l'administrateur a renommé l'outil de la feuille
  description TEXT NOT NULL DEFAULT '',
  section TEXT NOT NULL DEFAULT '',       -- identifiant de la section ('' = section par défaut)
  ordre INTEGER NOT NULL DEFAULT 0        -- position dans la section
);

-- Textes de l'interface modifiés par l'administrateur (double-clic)
CREATE TABLE IF NOT EXISTS textes (orig TEXT PRIMARY KEY, valeur TEXT NOT NULL, maj INTEGER NOT NULL);

-- Modifications d'outils par l'administrateur (nom, description, adresse, image, public, masquage)
CREATE TABLE IF NOT EXISTS outil_modifs (cle TEXT PRIMARY KEY, nom TEXT, description TEXT, url TEXT, image TEXT, publique TEXT, masque INTEGER NOT NULL DEFAULT 0, maj INTEGER NOT NULL);

-- Modifications de disposition en attente d'écriture dans la feuille « Outils » (quand le serveur n'y est pas encore éditeur)
CREATE TABLE IF NOT EXISTS dispo_attente (cle TEXT PRIMARY KEY, nom TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', section TEXT NOT NULL DEFAULT '', ordre INTEGER);

-- Préférences de la personne (suivent le compte)
CREATE TABLE IF NOT EXISTS prefs (email TEXT NOT NULL, cle TEXT NOT NULL, valeur TEXT NOT NULL, maj INTEGER NOT NULL, PRIMARY KEY (email, cle));

-- Journal des actions (administration, partages)
CREATE TABLE IF NOT EXISTS actions (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, email TEXT NOT NULL, type TEXT NOT NULL, detail TEXT NOT NULL);
