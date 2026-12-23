# Brancher un outil sur la connexion unifiée FSGGB — consignes pour une IA

À donner telle quelle à l'IA (ou au développeur) qui travaille sur un outil de la fédération. Contexte complet : `connexion-unifiee.md`.

## Objectif
Qu'une personne connectée à l'intranet de la fédération soit reconnue par l'outil sans mot de passe ni inscription préalable de l'outil. Fonctionne depuis n'importe quel site, `http://localhost`, ou un fichier HTML local.

## Outil web (site statique, fichier HTML, page servie par Apps Script…)
1. Dans la page, avant le reste du code :
   ```html
   <script src="https://intranet.fsggb.workers.dev/sso.js" data-scopes="profil" data-app="Nom de l'outil"></script>
   ```
2. Attendre l'identité avant d'afficher du contenu réservé :
   ```js
   const user = await ScoutHubSSO.ready;   // { email, name, picture, role, fsggb, groupe_id, unite_id } ou null
   ```
   - Sur un site `http(s)`, la page redirige toute seule vers l'intranet puis revient (silencieux si la personne a déjà autorisé ce site).
   - Pour un fichier local ou avec `data-auto="non"` : afficher un bouton « Se connecter » qui appelle `ScoutHubSSO.login()` (depuis un clic) ; `user` vaut `null` tant qu'on n'est pas connecté.
   - `user.fsggb === false` : compte hors fédération (jamais un membre). Rôles du plus faible au plus fort : `adherent`, `parent`, `chef_unite`, `chef_groupe`, `equipe_nationale`, `admin` ; `ScoutHubSSO.aRole("chef_unite")` teste un niveau.
3. Rien d'autre : pas de formulaire de connexion, pas de mot de passe, pas de lecture de cookie, **rien à déclarer côté fédération**.

## Si l'outil a besoin de Google (Drive, Sheets, Agenda, Gmail…)
Annoncer les droits dans `data-scopes` (ex. `data-scopes="profil drive.file calendar"`) puis les demander au moment de l'action de la personne (clic) :
```js
const jeton = await ScoutHubSSO.google(["drive.file"]);   // noms courts : voir ScoutHubSSO.SCOPES ; ou une adresse https://www.googleapis.com/auth/… complète
const r = await ScoutHubSSO.fetchGoogle("https://www.googleapis.com/drive/v3/files?pageSize=10", { scopes: ["drive.readonly"] });
```
Demander le droit le plus étroit (`drive.file` plutôt que `drive`). Google exige que l'origine de la page soit déclarée dans la console Google Cloud (client OAuth « Intranet general - Web » › Origines JavaScript autorisées) : demander à l'administrateur de l'ajouter (pour un essai local : `http://localhost:PORT`). Seules les adresses `@fsggb.fr` peuvent autoriser ces droits.

## Vérifier côté serveur (obligatoire pour toute décision de sécurité)
Le navigateur peut être trafiqué. La page envoie `ScoutHubSSO.jeton` à son serveur, qui appelle :
`POST https://auth.fsggb.workers.dev/auth/app/moi` avec `{"jeton": "..."}` → `{ ok, user, scopes, origine }` (sans en-tête `Origin` depuis un serveur).
Dans Google Apps Script : `UrlFetchApp.fetch(url, { method: "post", contentType: "application/json", payload: JSON.stringify({ jeton }) })`.

## À ne pas faire
- Ne pas copier le jeton ailleurs (journaux, URL, autre site, analytics).
- Ne pas se fier à `user` côté navigateur pour protéger des données.
- Ne pas contourner le contrôle `fsggb`.

## Vérifier que ça marche
Enregistrer `docs/exemple-connexion-locale.html` et l'ouvrir : le bouton ouvre la fenêtre de connexion de l'intranet, puis la page affiche l'identité. Recharger : identifié sans rien refaire. Retrait de l'accès : intranet › Mon compte › Sites connectés.
