# Renommer le dépôt ScoutHub en « intranet »

But : servir le portail à https://fsggb.github.io/intranet/. Le code accepte déjà les deux adresses.

**Attention** : GitHub redirige git et l'API après un renommage, mais PAS GitHub Pages. ChatGDB, ScoutMap, SoLeadWorks, ScoutOffice,
ScoutDraft et ScoutCraft chargent des fichiers depuis `/ScoutHub/` : sans l'étape 3, ils perdent la connexion unique.

1. Fusionner cette branche dans `main` ; contrôler que les Workers `intranet`, `auth` et `scouthub` se sont déployés.
2. Renommer le dépôt (Settings > General > Repository name : `intranet`), puis lancer le workflow « Deploy ScoutHub » à la main.
3. Aussitôt, publier la compatibilité dans le dépôt `fsggb/fsggb.github.io` (Pages activé sur `main`) :
   `node scripts/compat-scouthub.mjs <copie locale de fsggb.github.io>`, puis commit et push.
4. Vérifier : `/intranet/`, `/ScoutHub/` (redirigé), `/ScoutHub/common.js` (200), ChatGDB, ScoutMap, SoLeadWorks ; la connexion des builds Cloudflare
   au dépôt ; la clé `GITHUB_KEY` du Worker `scouthub` (synchronisation, workflow `prevenir-scouthub.yml` de ChatGDB).
5. Remplacer peu à peu `/ScoutHub/` par `/intranet/` dans les applications, puis relancer l'étape 3 après chaque changement de `common.js`,
   `config.js`, `hub.css` ou `scouthub-client.js`, tant que des applications utilisent l'ancienne adresse.

Ne jamais recréer un dépôt nommé `ScoutHub` : cela supprimerait les redirections de GitHub. Les clés `scouthub.*` du navigateur gardent leur nom
(les changer déconnecterait tout le monde).
