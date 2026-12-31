# Intranet FSGGB (anciennement ScoutHub) : notes pour Claude

Portail des applications de la FSGGB (fsggb.github.io/intranet). Réponds à l'utilisateur en français.

## Outils à (ré)installer dans une nouvelle session, quand on en a besoin
Les sessions cloud repartent d'un conteneur neuf : ces outils disparaissent et sont à réinstaller.

1. **Cloudflare** (skills officielles + serveur MCP, pour Workers, D1, Durable Objects, Wrangler) :
   ```
   claude plugin marketplace add cloudflare/skills
   claude plugin install cloudflare@cloudflare
   ```
   Puis `/reload-plugins` (ou redémarrer Claude Code). La première action Cloudflare demande d'autoriser le compte
   (OAuth dans le navigateur). `/reload-plugins` n'est pas disponible en connexion distante : il faut alors une nouvelle session.
   Source : https://developers.cloudflare.com/agent-setup/prompt.md
2. **Graphify** (carte de connaissances du projet : code, docs, PDF ; ensuite `/graphify`) :
   ```
   pip install graphifyy      # deux « y »
   graphify install
   ```
3. **Skills de design et d'animation web** (dépôts de particuliers : lire leur contenu avant d'installer) :
   ```
   npx skills add nextlevelbuilder/ui-ux-pro-max-skill --skill ui-ux-pro-max -g -a claude-code -y
   npx skills add patricio0312rev/skills --skill framer-motion-animator -g -a claude-code -y
   npx skills add vercel-labs/skills --skill find-skills -g -a claude-code -y
   npx skills find "three.js 3d"
   ```
   Sur le PC de l'utilisateur, ces commandes se lancent dans PowerShell, puis on redémarre Claude Code.

## Repères (état au 28/11/2026)
- **Connexion unifiée des outils** : `sso.js` (une balise) + `/sortie/<outil>` ; mode d'emploi `docs/connexion-unifiee.md`, consignes à donner aux IA `docs/connexion-unifiee-pour-ia.md`, exemple `exemple-sso.html`.
- **Plus d'Apps Script** : le serveur d'origine (`backend/`) est abandonné (son adresse ne répond plus) ; tout passe par Cloudflare. Ne pas y retoucher.
- **Architecture** : voir `docs/architecture-cible.md`. Portail (ce dépôt) = sites statiques ; Workers : `auth` (comptes, sessions, outils, textes),
  `donnees` (miroir chiffré des feuilles, registre), `scouthub` (API du portail + ChatGDB : /chat, /chatgdb/*), `intranet` (sert le portail aux membres connectés,
  routeur vers les Workers d'outils, vignette du logo), `chatgdb` (dépôt ChatGDB). Déploiement : Cloudflare Workers Builds (connexion au dépôt, sans jeton).
- **La feuille du classeur pilote l'interface** : onglets Outils (colonnes A–J), Sections, Textes, Accueil, Menu, Documentation… Les modifications faites dans
  l'interface sont écrites dans la feuille si le compte de service (intranet-general-serveur@intranet-general.iam.gserviceaccount.com) est **Éditeur** ; sinon
  elles sont gardées sur le serveur (tables `outil_modifs`, `dispo_attente`, `textes`) et s'appliquent quand même.
- **ScoutHub est une plateforme de routage** : portail, connexion, administration, assemblage des applications (`apps.txt`, `.github/workflows/pages.yml`).
  Chaque application garde son contenu dans son dépôt.
- Base de connaissances de ChatGDB : dans le dépôt **ChatGDB** (`connaissances/src/**.md`, `scripts/connaissances.mjs`) ; le Worker `scouthub` la lit via la liaison `CHATGDB`.
- Tests de l'interface : créer un compte `test-*@fsggb.fr` + session dans D1 (jamais de vrai jeton administrateur), intercepter les écritures, supprimer ensuite.
- Un contrôle de sécurité bloque les suppressions massives en base et les partages de fichiers Drive : demander à l'utilisateur.

## Cloudflare : déploiement et un Worker par outil
- Fusionner sur `main` déclenche le déploiement par **Cloudflare** (Workers Builds ; un build qui échoue laisse l'ancienne version en ligne : après une fusion, contrôler `GET /accounts/<id>/builds/workers/<tag>/builds`) : auth `cloudflare/auth`, donnees `cloudflare/donnees`, scouthub `cloudflare`,
  intranet `cloudflare/intranet` (build `node construire.mjs`), chatgdb (dépôt ChatGDB, build `sh scripts/construire-worker.sh`).
  `.github/workflows/cloudflare.yml` n'est qu'un secours manuel.
- **Builds ciblés (30/11/2026)** : chaque Worker ne se reconstruit que si ses fichiers changent (« Build watch paths », réglés par l'API Builds avec le jeton `scouthub-wrangler-cli-2026-11`) :
  `auth` = `cloudflare/auth/*` + `cloudflare/src/*` ; `donnees` = `cloudflare/donnees/*` + `cloudflare/src/*` ; `scouthub` = `cloudflare/src/*` + `cloudflare/wrangler.jsonc` ;
  `intranet` = tout sauf `cloudflare/auth/*` et `cloudflare/donnees/*`. Un changement du portail (pages, scripts, styles) ne relance donc que l'intranet (~2 min au lieu de ~7).
  Si un Worker n'a pas redéployé après une fusion : vérifier ces chemins (`GET /accounts/<id>/builds/workers/<tag>/triggers`) avant de soupçonner le code.
- Un Worker par outil : l'intranet sert `/ChatGDB/*` via la liaison `CHATGDB`. Ajouter un outil = table `OUTILS` dans `cloudflare/intranet/src/index.js`
  + liaison dans `cloudflare/intranet/wrangler.jsonc` (le Worker de l'outil doit exister avant).
- Accès chef : feuille « Groupes et unités » (synchronisation à 23 h UTC, vérification à l'arrivée, ou Administration > Données > Tout synchroniser).
- **Cahier des charges** : `docs/cahier-des-charges.md` (à lire avant toute évolution). **Sécurité** : `docs/protection-des-donnees.md`.
- Page HTML modifiée (script en ligne, nouveau serveur appelé) : relancer `node scripts/csp.mjs`. Pas de `onclick="…"` ni de second script en ligne.
- Avant de fusionner : `node scripts/csp.mjs --verifier`, `node scripts/verifier-syntaxe.mjs` (syntaxe en mode module, comme Cloudflare ; `node --check x.js` seul donne de faux « OK » : un accent grave non échappé dans un texte avait bloqué le Worker `scouthub` du 10 au 12/12/2026 sans alerte), `node scripts/verifier-routes.mjs` (chaque adresse appelée par le portail doit exister dans la table `ROUTES` de `cloudflare/src/auth.js`) et `node cloudflare/tests/verifier.mjs` (réponses du serveur et sécurité, en une seconde). GitHub les refait à chaque envoi (`.github/workflows/tests.yml`).

## Noyau du serveur (24/12/2026) : une règle = un seul endroit
- `cloudflare/src/noyau/` est commun à TOUS les Workers. Ne jamais recopier une de ces fonctions ailleurs :
  `base.js` (empreintes, encodages, secrets, classe `Erreur`), `roles.js` (rôles, qui partage quoi), `http.js` (`serveur({...})` : origines, réponses, erreurs),
  `tables.js` (définition des tables créées à la volée), `sessions.js`, `appareil.js` (signature par l'appareil), `robots.js`, `google.js`, `feuilles.js` (lecture/écriture du classeur),
  `comptes.js` (qui est qui, quelle portée), `visibilite.js` (public d'une entrée).
- `cloudflare/src/identite/` : les adresses `/auth/*`, un fichier par sujet, chacun exporte `routes`. Nouvelle adresse = une ligne dans `routes` ; pour refuser : `throw new Erreur(message, code)`.
- Mode d'emploi complet (serveur et navigateur) : `docs/noyau.md`.
- **Noyau du navigateur : `noyau.js`** (session, profil, simulation, signature, adresses). Les pages passent par `Hub.call` ; aucun autre fichier ne touche à `scouthub.token` / `scouthub.user`.
  Une panne (`e.reseau`) ne déconnecte jamais ; seule `e.expiree` ramène à la connexion. Avant fusion : `node scripts/tester-noyau.mjs`. `sso.js` reste volontairement autonome (sites extérieurs).
- Changement voulu d'une réponse : `node cloudflare/tests/verifier.mjs` montre les écarts ; les relire, puis `--accepter`. Les données de ces tests sont inventées.

## À ne pas défaire : versions de Claude (30/12/2026)
Demande explicite du responsable : ChatGDB prend **toujours la dernière version de Claude**, sans mise à jour du code.
- **Un seul endroit** : `cloudflare/src/chatgdb.js`. `dernieresVersions` lit la liste chez Anthropic (gardée 6 h), `modelesProposes` donne aux interfaces
  la famille, l'identifiant, le nom et le prix, `envoyerClaude` fait TOUS les appels (relais `/chat` et messagerie d'aide). Pas de `fetch` direct vers l'API ailleurs.
- On raisonne par **famille** (`haiku`, `sonnet`, `opus`), jamais par version. Les identifiants « 5-5 » de `REPLI` ne sont qu'un filet de sécurité.
- Les versions récentes refusent leurs anciennes réflexions si le début de la conversation a changé (application ouverte dans le volet, résultats raccourcis).
  `envoyerClaude` refait alors la demande sur la même version avec `drop_block` : sans cela, retour silencieux à la 5.5.
- Contrôle : `node cloudflare/tests/modeles.mjs` (compris dans `verifier.mjs`). Haiku par défaut et Opus réservé à l'administrateur : choix de coût, ne pas changer sans demander.
- `backend/Code.gs` cite encore des modèles : serveur abandonné, ne pas s'en inspirer.
- La branche `claude/scout-hub-improvements-kzl2du` contient en plus `/avions` (abandonné) : ne pas la fusionner telle quelle ; partir de `main`.

## Charte graphique (31/12/2026)
- `docs/charte-graphique.md`. Couleurs : seulement dans `charte/couleurs.json`. Après une couleur ajoutée dans une feuille de style : `sh scripts/charte.sh`. `couleurs.css` ne se modifie pas à la main.
- Un seul thème sombre pour toutes les applications (celui du Carnet de chants), choisi par `theme.js`. Le thème clair reste celui par défaut.

## Documents, vendeurs, versions (30/12/2026) : à ne pas défaire
- **Documents lus dans la page** : lecteur intégré (`lecteur.js`, adresse `/document/<jeton>`), sans dépendre du lecteur PDF du navigateur. Ne pas remettre de cadre vers Drive.
- **ChatGDB lit les documents lui-même** : `cloudflare/src/documents.js` (texte, droits de la personne), extraction dans la page (`extraction.js` du dépôt ChatGDB). Demande explicite du responsable :
  ne rien « pré-mâcher », un nouveau document doit marcher sans intervention.
- **Fiches automatiques** : `cloudflare/src/fiches-documents.js`, toutes les 15 min, 3 au plus à la fois, 150 par jour, avec Haiku ; table `documents_fiches`, copie dans le dépôt privé `scouthub-data/fiches-documents/`.
- **Noyau de ChatGDB** : identité, style et règles communes sont dans `noyau.json` du dépôt ChatGDB (lu par `noyauChatgdb`) ; ici, seulement ce qui est propre à l'intranet.
- **Attente de ChatGDB** : une seule animation, `attente.js` du dépôt ChatGDB (`<gdb-attente>`), chargée par `aide.html` depuis `/ChatGDB/attente.js` ; règles dans `docs/noyau.md` de ce dépôt. Ne pas en refaire une ici.
- **Signalements de ChatGDB** : outil `signaler_probleme` (`signaler` dans `messagerie.js`) : un fil dans l'Aide + un e-mail, 5 par jour et par personne. Jamais par GitHub : `GITHUB_KEY` n'a pas le droit d'écrire dans le dépôt ChatGDB (403), seulement dans `scouthub-data` (brouillons de fiches : `fiches-brouillons/`).
- **Photos d'internet dans les artefacts** : `images-web.js` du dépôt ChatGDB. Ne pas remettre `https:` dans la politique de sécurité du cadre : une page pourrait faire sortir des informations.
- **Vendeurs** : onglet « Vendeurs » du classeur (Nom, Mail) ; visibilité « Vendeurs » dans `noyau/visibilite.js`. Section Boutique : 3 entrées administrateur, 2 vendeur, 1 pour les autres.
- **Version publiée** : changer `VERSION` + section dans `CHANGELOG.md` ; `release.yml` crée la version GitHub.

## Mes fichiers (31/12/2026) : à ne pas défaire
- Demande du responsable : ce que ChatGDB crée est fait **au nom de la personne**, qui le retrouve dans ses fichiers et dans les applications. Tout est dans `docs/mes-fichiers.md`.
- **Gros moteurs des applications** (Word : 133 Mo, 34 Mo compressés) : `cloudflare/applications` les compresse à la construction et annonce leur taille. Sans la taille annoncée et `ctx.waitUntil`,
  un téléchargement sur trois arrivait coupé, parfois avec une réponse « 200 » : l'application restait sur « Loading ». L'intranet ne laisse le navigateur garder un moteur que si sa taille est annoncée.
- **Applications Google Apps Script des autres** (Comptabilité, Annuaire, Gestion unité, Procuration…) : ne pas y toucher, le responsable de l'intranet ne s'en occupe pas. Seule la boutique est à lui.

## Crédits de ChatGDB et cartes IGN exportées (31/12/2026) : à ne pas défaire
- **Crédits : une tâche commencée va toujours au bout** (demande explicite du responsable). Le contrôle se fait au début du message (`/chatgdb/rapide`), pas à chaque appel de `/chat` ;
  seul un coupe-circuit reste (dépassement d'une fenêtre entière). Le dépassement est retiré des 5 heures suivantes (`etatCredits`). Fenêtre : 100 crédits (`CREDITS_FENETRE`), semaine : 300 (`CREDITS_SEMAINE`), choisis par le responsable.
- ChatGDB reçoit son solde à chaque message (`CREDITS` dans `chatgdb-prompt.js`) dans la partie variable, jamais dans la partie gardée en cache.
- **Cartes IGN hors de nos sites** : `cloudflare/src/cartes.js`. Une page exportée par ScoutMap porte un jeton signé (`POST /ign/jeton`, un an, limité à la zone du travail, 4° au plus) ;
  la tuile est servie si l'origine est connue OU si le jeton est valable. Ne jamais ouvrir le relais sans l'un des deux : c'est la licence IGN.
