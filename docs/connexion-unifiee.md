# Connexion unifiée de la fédération

Une personne se connecte **une fois** (Google ou code e-mail) ; l'intranet et les applications extérieures la reconnaissent.

## Les pièces

| Pièce | Rôle |
|---|---|
| `auth.fsggb.workers.dev` (`cloudflare/auth/`) | Identité unique : comptes, sessions, codes d'échange. Base D1 commune. |
| `intranet.fsggb.workers.dev` (`cloudflare/intranet/`) | Portail servi **uniquement aux personnes connectées** : le contrôle se fait dans le Worker, avant d'envoyer la page. Cookie `HttpOnly`. |
| `fsggb.github.io/ScoutHub` | Portail public de test des applications ; la connexion passe par `auth.fsggb.workers.dev` (`config.js`). Le contrôle avant envoi y est impossible (zone GitHub). |

## En bref

Une personne se connecte **une fois**, sur l'intranet. Toute page qui contient **une balise** (`sso.js`) la reconnaît ensuite, **sans rien à déclarer côté fédération** : la page fournit elle-même son adresse de retour et les droits dont elle a besoin. Ça marche depuis n'importe quel site (GitHub Pages, Netlify…), depuis `http://localhost`, et même depuis un **fichier HTML ouvert sur un ordinateur ou un téléphone**.

```html
<script src="https://intranet.fsggb.workers.dev/sso.js" data-scopes="profil"></script>
<script>
  ScoutHubSSO.ready.then(user => {      // { email, name, picture, role, fsggb, groupe_id, unite_id } ou null
    if (!user) bouton.onclick = () => ScoutHubSSO.login();   // seulement si data-auto="non" ou fichier local
  });
</script>
```

Un fichier d'essai complet est fourni : `docs/exemple-connexion-locale.html` (à enregistrer et ouvrir tel quel).

## Comment ça marche (OAuth + PKCE)

```
Page ──► génère un secret (verifier) et son empreinte (challenge)
Page ──► intranet /autoriser.html?retour=…&challenge=…&scopes=…           (ou une fenêtre : mode « popup »)
            personne connectée à l'intranet ? sinon écran de connexion (Google ou code e-mail)
            première fois sur ce site ? écran « ce site demande à vous identifier — Autoriser / Refuser »
Page ◄── retour avec un code à usage unique (2 minutes)    (ou postMessage en mode fenêtre)
Page ──► auth /auth/app/echanger { code, verifier }  ──► identité + jeton d'application (30 jours)
```

- **Aucune inscription préalable** : l'origine du site est déduite de l'adresse de retour (ou de la fenêtre) et l'autorisation de la personne est mémorisée **par site**. Elle se retire à tout moment dans *Mon compte › Sites connectés*.
- **Deux modes, choisis automatiquement** : *redirection* sur un site `http(s)` (la page part vers l'intranet et revient) ; *fenêtre* pour une page ouverte depuis un fichier (une petite fenêtre répond à la page avec `postMessage`). Forcer avec `data-mode="redirect"` ou `"popup"`.
- **Sites de la fédération** (`fsggb.github.io`, `intranet…`, `*.fsggb.fr`) qui ne demandent que l'identité : autorisés d'office, rien à afficher.
- `http://` n'est accepté que pour `localhost`, `127.0.0.1` et le réseau local (essais) ; partout ailleurs `https://` est obligatoire.

## Où est gardée la connexion

La connexion appartient à **l'intranet** (son cookie de session) : **la page n'en garde rien**. À chaque ouverture ou actualisation, elle demande au gestionnaire de connexion « qui est connecté maintenant ? » : changer de compte ou se déconnecter dans l'intranet est donc répercuté dès l'actualisation de la page. Le jeton d'application dure 24 h au plus et est révoqué quand la personne se déconnecte du portail.

Options (attributs de la balise) : `data-cache="onglet"` retient l'identité le temps de l'onglet (évite l'aller-retour à chaque page, au prix d'un changement de compte non vu avant la fermeture de l'onglet) ; `data-persister="oui"` la garde dans le stockage local du site (outil utilisable hors connexion ; le changement de compte n'est alors pas répercuté).

## Ce que reçoit l'application

| Besoin | Code |
|---|---|
| Savoir qui est là | `const user = await ScoutHubSSO.ready` : `email`, `name`, `picture`, `role` (`adherent`, `parent`, `chef_unite`, `chef_groupe`, `equipe_nationale`, `admin`), `fsggb` (`false` = compte hors fédération), `groupe_id`, `unite_id` |
| Tester un niveau | `ScoutHubSSO.aRole("chef_unite")` |
| Fermer la session | `await ScoutHubSSO.logout()` |
| Accéder au Drive, à Sheets, Agenda, Gmail… | `const jeton = await ScoutHubSSO.google(["drive.file", "calendar"])` ou `ScoutHubSSO.fetchGoogle(url, { scopes: ["sheets"] })` |
| Vérifier côté serveur | `POST https://auth.fsggb.workers.dev/auth/app/moi` avec `{"jeton": "<jeton envoyé par la page>"}` → `{ok, user, scopes, origine}` |

Le **jeton d'application** est limité à l'identité : il ne donne **aucun accès** aux données du portail ni aux autres applications.

### Droits Google (Drive, Agenda, Sheets, Gmail…)
`data-scopes` (ou l'argument de `google()`) accepte les noms courts de `ScoutHubSSO.SCOPES` : `profil`, `drive`, `drive.file`, `drive.readonly`, `drive.appdata`, `sheets`, `sheets.readonly`, `docs`, `docs.readonly`, `slides`, `calendar`, `calendar.readonly`, `calendar.events`, `gmail.readonly`, `gmail.send`, `gmail.compose`, `gmail`, `contacts`, `contacts.readonly`, `tasks`, `forms`, `forms.reponses`, `youtube`, `photos`, `meet`, `chat`, ou n'importe quelle adresse complète `https://www.googleapis.com/auth/…`.

- Les droits annoncés s'affichent sur l'écran d'autorisation ; **Google demande ensuite lui-même son accord**, au moment où la page appelle `google()`. Une page qui n'appelle jamais `google()` n'obtient jamais d'accès au Drive.
- Prendre le droit **le plus étroit** (`drive.file` plutôt que `drive`). Le jeton Google dure 1 heure et reste en mémoire dans la page.
- **Limite imposée par Google** (pas par la fédération) : Google n'accepte les droits Drive/Sheets/Agenda que depuis une origine déclarée dans la console Google Cloud (client « Intranet general - Web » › *Origines JavaScript autorisées*). L'identité, elle, n'a pas cette contrainte. Un site de test sur `http://localhost:PORT` doit être ajouté avec son port. Avec le type d'application « Interne » (Workspace de la fédération), aucune vérification Google n'est nécessaire, mais seules les adresses `@fsggb.fr` peuvent autoriser ces droits.
- *Évolution possible* : un « courtier » côté serveur (le serveur obtiendrait les jetons Google au nom de la personne, sans déclaration d'origine) nécessiterait d'ajouter le **secret du client OAuth Google** dans le Secrets Store Cloudflare ; il n'est pas en place.

## Sécurité

- Le **code** est à usage unique (2 minutes) et lié à l'origine du site ; il ne s'échange qu'avec le **verifier** (secret gardé par la page, jamais envoyé avant l'échange) : intercepter le code ne sert à rien. Testé : mauvais verifier, autre origine, rejeu → refusés.
- Le **jeton d'application** est tiré au hasard (≈ 200 bits), stocké sous forme d'empreinte, valable 24 h, révoqué à la déconnexion du portail, révocable (*Mon compte › Sites connectés*) et limité à l'identité.
- L'écran d'autorisation indique l'origine du site et avertit pour tout site extérieur à la fédération ou local. **Le risque résiduel est celui de tout « Se connecter avec… »** : un site malveillant autorisé par la personne connaît son identité (nom, adresse, profil fédéral, groupe, unité) ; ne jamais autoriser un site inconnu.
- Les routes appelables de partout (`/auth/app/echanger`, `/auth/app/moi`, `/auth/app/deconnecter`) n'utilisent aucun cookie : tout est dans le corps de la requête.
- Les applications **côté serveur** (Apps Script…) peuvent aussi utiliser l'ancien échange de code (`/sortie/<outil>` + `backend/SSO.gs`) ou, mieux, vérifier le jeton envoyé par leur page avec `/auth/app/moi`.

## Brancher un outil Google Apps Script

Un script Apps Script s'exécute côté serveur : c'est lui qui vérifie le code (il n'y a pas de `localStorage` à partager).

1. Choisir l'identifiant (ex. `agenda`) et le déclarer comme ci-dessus (`APPS_AUTORISEES` et `APPS_EXTERNES` avec l'adresse `/exec` du script ; pas besoin d'`APPS_ORIGINES`).
2. Coller `backend/SSO.gs` dans le projet, puis au début de `doGet(e)` :

```javascript
function doGet(e) {
  var u = ssoUtilisateur_(e, 'agenda');          // { email, role, name, fsggb } ou null
  if (!u) {                                       // pas encore reconnu : on passe par l'intranet (silencieux si déjà connecté)
    return HtmlService.createHtmlOutput('<script>window.top.location.href="https://intranet.fsggb.workers.dev/sortie/agenda";</script>');
  }
  // … la suite de l'application, avec u.email / u.role
}
```

Pour utiliser les services Google dans un script Apps Script, déclarer les droits dans `appsscript.json` (`oauthScopes`) : le script s'exécute alors au nom de la personne, sans passer par `ScoutHubSSO.google()`.

Le code reçu (`?code=…&aud=agenda`) ne sert qu'une fois : l'application ne doit pas le garder, ni se fier à une adresse e-mail passée dans l'URL.

## Pourquoi pas « un script qui lit le stockage d'un site central » ?

C'était l'idée de départ (un cadre invisible vers un site qui garde la session). Elle ne tient plus : Chrome, Safari, Firefox et Brave **séparent le stockage des cadres tiers** (chaque site a son propre espace, même pour le même cadre) ou le bloquent. Ça marche parfois, puis ça casse à la mise à jour d'un navigateur. La redirection ci-dessus est la seule méthode qui fonctionne partout, et elle est invisible quand la personne est déjà connectée (deux redirections, moins d'une demi-seconde).

## Sécurité

- `sso.js` est le seul fichier à inclure depuis la fédération ; il ne contient aucun secret. Un outil qui reçoit une session (`session: true`) obtient une session complète du compte : **n'enregistrer que des outils de confiance** (le code de l'outil peut lire le jeton). Un outil ne doit jamais envoyer ce jeton à un autre site.
- Les routes appelables depuis un site extérieur sont limitées à trois (`/auth/echange/valider`, `/auth/me`, `/auth/logout`) et à l'origine déclarée dans `APPS_ORIGINES`.
- Le retour après connexion n'est accepté que vers l'adresse déclarée dans `APPS_EXTERNES` (pas de redirection libre).

- Le code est à usage unique, valable 60 s, lié à l'application (`aud`) ; un essai avec un autre `aud` le détruit.
- Seule l'empreinte du code est stockée (table D1 `echanges`).
- Un compte Google personnel (`fsggb: false`) obtient une session « membre » mais **n'est pas** un membre de la fédération : les applications doivent tester `user.fsggb`.
- Le cookie de l'intranet n'est jamais transmis à la production ni aux applications.
- Google : l'origine `https://intranet.fsggb.workers.dev` doit figurer dans les « origines JavaScript autorisées » du client OAuth, sinon seul le code e-mail fonctionne sur l'intranet.
