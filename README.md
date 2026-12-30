# ScoutHub

Portail FSGGB : toutes les applications sont accessibles sans compte et gardent leur nom et leur comportement d'origine. Un compte (Google ou e-mail) sert à l'assistant ChatGDB, à la bibliothèque, à Mon compte et à l'administration. Il n'y a plus de stockage de fichiers dans ScoutHub : les applications enregistrent sur l'ordinateur de l'utilisateur.

Projet en cours (ChatGDB, rôles, crédits, connexion Google) : `fsggb/ChatGDB` → `docs/projet-chatgdb.md`.

## Architecture
- `index.html`, `app.js`, `portail.js`, `styles.css`, `hub.css`, `config.js` : portail statique (GitHub Pages). `config.js` donne la mise en page d'origine ; l'administrateur la modifie dans **Administration, Affichage du portail** (glisser-déposer, masquer, renommer, logos) et le résultat est enregistré par le serveur dans `portail.json` du dépôt de données privé.
- `apps.txt` : **liste des applications assemblées sur le domaine de ScoutHub**. Chaque application reste dans son dépôt, sans modification (ni nom, ni icône, ni script ajouté) ; `.github/workflows/pages.yml` va chercher la dernière version (dernière version publiée, ou compilation Rust/WebAssembly du dernier commit, mise en cache par commit) et la sert sous `https://fsggb.github.io/ScoutHub/<dossier>/`. `.github/workflows/sync.yml` compare toutes les 15 minutes les versions (`scripts/versions.sh`) au site publié (`mirrors.json`) et redéploie s'il y a du nouveau ; un déploiement complet a aussi lieu chaque nuit.
- `sw.js` : met en cache les gros fichiers compilés (WebAssembly) des applications, dont le nom change à chaque version : première ouverture normale, suivantes instantanées.
- `ChatGDB/` (dépôt `fsggb/ChatGDB`) : assistant, intégré comme les autres. `ChatGDB/connaissances/depots.txt` : dépôts dont la fiche `CHATGDB.md` alimente l’assistant.
- `admin.html`, `admin.js` : console d'administration (comptes, données). L'affichage du portail se règle dans la feuille Google, seule source.
- `noyau.js` : noyau du navigateur (session, droits, adresses des serveurs) ; `cloudflare/src/noyau/` : noyau commun à tous les serveurs. Mode d'emploi : [docs/noyau.md](docs/noyau.md).
- `cloudflare/` : serveurs (Cloudflare Workers) : `auth` (connexion, contenu), `donnees` (inscriptions), `scouthub` (ChatGDB, Aide), `intranet` (site protégé).
- `backend/` : ancien serveur Google Apps Script, abandonné, gardé pour mémoire.

## Ajouter une application
Une ligne dans `apps.txt` (type `release`, `trunk`, `excali` ou `static`, voir l'en-tête du fichier), une tuile dans `config.js` (ou, plus simple, « Ajouter un lien d'application » dans la console), puis `git push` : le déploiement fait le reste.

## Serveurs
Chaque envoi sur `main` publie les serveurs concernés (Workers Builds de Cloudflare). Réglages et secrets : [docs/architecture-cible.md](docs/architecture-cible.md) et `cloudflare/MIGRATION.md`.

## Sécurité
Aucun mot de passe : connexion Google ou code reçu par e-mail. Les demandes sensibles sont signées par l'appareil, les inscriptions sont chiffrées sur le serveur : voir [docs/protection-des-donnees.md](docs/protection-des-donnees.md).

## Licence

© FSGGB, tous droits réservés. Le code peut être lu, mais **pas copié, modifié ni réutilisé sans accord écrit** : voir [LICENSE.md](LICENSE.md).
