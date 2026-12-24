# Le noyau : une règle, un seul endroit

L'intranet a été construit par couches successives : la même règle (qui est connecté, qui a droit à quoi, comment parler à Google) était écrite plusieurs fois,
avec de petites différences. Depuis le 24/12/2026, tout ce qui est commun est dans deux noyaux. Le reste du code les utilise et ne refait rien.

| | Où | Ce qu'il sait faire |
|---|---|---|
| Noyau du serveur | `cloudflare/src/noyau/` | sessions, droits, signature de l'appareil, Google, classeur, réponses, erreurs |
| Noyau du navigateur | `noyau.js` | session, profil, simulation, signature de l'appareil, adresses des serveurs, erreurs |

## Côté serveur
Tous les Workers (`auth`, `donnees`, `scouthub`, `intranet`) importent les mêmes fichiers :

| Fichier | Contenu |
|---|---|
| `base.js` | empreintes, encodages, secrets, classe `Erreur` |
| `roles.js` | les six rôles et leur ordre, lecture d'une ligne de la feuille |
| `http.js` | `serveur({ … })` : origines autorisées, réponses, erreurs ; tout Worker commence par là |
| `tables.js` | tables créées à la volée |
| `sessions.js`, `appareil.js`, `robots.js` | sessions, signature par l'appareil, contrôle anti-robot |
| `google.js`, `feuilles.js` | jetons Google, e-mails, lecture et écriture du classeur |
| `comptes.js` | qui est cette personne, que peut-elle voir |
| `visibilite.js` | qui voit une entrée, d'après la feuille |

Les adresses `/auth/*` sont dans `cloudflare/src/identite/`, un fichier par sujet, qui exporte `routes`. Pour refuser une demande : `throw new Erreur(message, code)`.

## Côté navigateur
Ordre de chargement d'une page : `config.js` (adresses), `noyau.js`, `common.js` (affichage : barre, menu, fenêtres), puis le script de la page.

```js
await Noyau.action("outils", {});                          // action de la table ACTIONS
await Noyau.appeler("donnees", "/donnees/moi", {});        // adresse d'un serveur : "auth", "donnees" ou "chat"
await Noyau.envoyer("donnees", "/donnees/document", {});   // réponse brute (fichier)
Noyau.session.jeton();  Noyau.profil();  Noyau.auMoins(role, "chef_unite");
```

- **Une page passe par `Hub.call(…)`** (mêmes actions) : il ajoute la copie hors ligne et le retour à la connexion quand la session est finie.
- Le jeton est ajouté et la demande signée toute seule quand il le faut.
- **Panne ou session finie ?** Une erreur porte `reseau: true` si le réseau ou le serveur est en panne : la personne reste connectée. Seule `expiree: true` ramène à la connexion.
- Aucun autre fichier ne lit ni n'écrit `scouthub.token`, `scouthub.user` ou `scouthub.simule`.

**Exceptions voulues**
- `sso.js` se suffit à lui-même : il est chargé par des sites extérieurs et par des pages ouvertes depuis un fichier, sans `config.js`.
- `scouthub-client.js` (applications du même site) charge `noyau.js` au moment où il en a besoin.
- Si une vieille page en mémoire ne charge pas `noyau.js`, `common.js` le charge lui-même.
- `window.SCOUTHUB_API` (`config.js`) ne sert plus qu'à ScoutMap.

## Ajouter une adresse
1. Une ligne dans `routes` du bon fichier de `cloudflare/src/identite/`.
2. Une ligne dans `ACTIONS` de `noyau.js`.
3. Si elle touche des données sensibles : l'ajouter à `SIGNEES`, des deux côtés.

`node scripts/verifier-routes.mjs` refuse un oubli ou une différence (adresses, `SIGNEES`, rôles).

## Vérifications (automatiques à chaque envoi sur GitHub)
| Commande | Ce qu'elle garantit |
|---|---|
| `node scripts/verifier-syntaxe.mjs` | aucun fichier cassé |
| `node scripts/csp.mjs --verifier` | politique de sécurité des pages à jour |
| `node scripts/verifier-routes.mjs` | navigateur et serveur d'accord |
| `node cloudflare/tests/verifier.mjs` | plus de 1 100 réponses du serveur inchangées, 25 contrôles de sécurité |
| `node scripts/tester-noyau.mjs` | session, panne, déconnexion, simulation et signature dans le navigateur |

Un changement voulu d'une réponse : relire les écarts affichés, puis `node cloudflare/tests/verifier.mjs --accepter`.
