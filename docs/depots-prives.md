# Passer les dépôts GitHub en privé

Principe : GitHub = le code seulement. Cloudflare publie (Workers Builds, à chaque fusion sur `main`). Plus rien ne dépend de `fsggb.github.io`.

## État (1er décembre 2026)
Tout est déployé par Cloudflare Workers Builds ; l'intranet sert chaque outil par une liaison de service (aucun accès à GitHub Pages pour ces outils).
| Site | Worker | Dépôt / branche | Comment c'est construit | Liaison |
|---|---|---|---|---|
| Suite *craft (Word, Excel, PowerPoint, PDF…) | `applications` | ScoutHub, `main`, dossier `cloudflare/applications` | `node construire.mjs` télécharge la dernière version publiée (fichiers > 25 Mio découpés puis réassemblés par `index.js`) | `APPLICATIONS` |
| ScoutMap | `scoutmap` | ScoutMap, `main` | `sh scripts/construire-worker.sh` | `SCOUTMAP` |
| CathIA | `cathia` | CathIA, `main` | `sh scripts/construire-worker.sh` | `CATHIA` |
| DivinumOfficium | `divinum` | DivinumOfficium, branche `cloudflare` | Action GitHub (génération quotidienne) qui pousse le site sur la branche `cloudflare` | `DIVINUM` |
| ScoutDraft (AutoCAD) | `scoutdraft` | ScoutDraft, branche `cloudflare` | Action GitHub (compilation Rust/WebAssembly) qui pousse le site sur la branche `cloudflare` | à ajouter après le premier déploiement |
| ScoutCAD (SolidWorks) | `scoutcad` | ScoutCAD, branche `cloudflare` | idem | à ajouter après le premier déploiement |
| ChatGDB | `chatgdb` | ChatGDB, `main` | `sh scripts/construire-worker.sh` | `CHATGDB` |

La branche `cloudflare` est produite par le workflow `cloudflare.yml` / `site.yml` du dépôt (jeton automatique de GitHub, aucun secret) : la compilation lourde reste sur GitHub Actions (cache, 60 min), Cloudflare ne fait que déployer.

Les Workers, connexions de dépôts et déclencheurs de build ont été créés par l'API Cloudflare (jeton de la session). Pour en ajouter un : créer un Worker (`PUT /accounts/<id>/workers/scripts/<nom>`), connecter le dépôt (`PUT /builds/repos/connections`), créer le déclencheur (`POST /builds/triggers` : `external_script_id` = « tag » du Worker, `build_token_uuid` d'un déclencheur existant), lancer un build (`POST /builds/triggers/<uuid>/builds`).

## Passer un dépôt en privé
Quand l'outil s'ouvre correctement sur l'intranet : GitHub › Settings › General › Danger zone › Change visibility › Private. GitHub Pages s'arrête : sans effet, plus rien ne l'utilise. Les workflows `pages.yml` restants (ScoutHub, ChatGDB, ScoutMap) peuvent être supprimés ou laissés en lancement manuel.

Réglage déjà fait : le Worker `intranet` ne se reconstruit pas quand seul `cloudflare/applications/*` change.

## Autres dépendances à `fsggb.github.io` retirées ou à retirer
- Lien de connexion par e-mail (`SITE_RETOUR`) : pointe maintenant l'intranet.
- `ORIGINES` des Workers `auth`, `donnees`, `scouthub` : l'entrée `https://fsggb.github.io` pourra être retirée une fois tous les dépôts passés en privé.
- Workflows GitHub Pages (`pages.yml` de chaque dépôt) : à désactiver ou supprimer après la bascule (ils échoueraient sans Pages).
- Dépôts tiers `storytold/*` (suite *craft) : publics, lus seulement pour leurs archives publiées ; non concernés par le passage en privé de la fédération.
