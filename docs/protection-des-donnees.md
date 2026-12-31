# Protection des données sensibles (inscriptions, documents, comptes)

État au 23/12/2026. Remplace la partie « jeton de 15 minutes » de l'audit du 27/11/2026, qui n'avait jamais été mise en service.

## Principe
Le portail reste un **site statique**. Il ne contient aucune donnée : il les demande aux services (`auth`, `donnees`), qui décident seuls.
Tout ce qui est dans GitHub est considéré comme **public**. Aucune donnée de personne, aucun secret n'y va jamais.

## Ce qui protège, de l'extérieur vers les données
1. **Connexion** : Google ou code par e-mail. 20 demandes de code et 60 essais par heure et par connexion Internet.
2. **Clé d'appareil** : à la connexion, le navigateur fabrique une clé qui ne peut pas en sortir. Chaque demande sensible est signée (heure, adresse,
   contenu). Une session copiée ailleurs ne permet donc ni de lire les inscriptions, ni d'administrer, ni de partager un accès.
3. **Portée** : le service `donnees` calcule ce que la personne peut voir (tout, son groupe, son unité, sa fiche). La page ne décide de rien.
4. **Base chiffrée** : les fiches sont chiffrées (AES-256-GCM). La clé est un secret Cloudflare, séparé de la base.
5. **Plafonds** : 6 000 fiches par heure pour un chef, 20 000 pour un administrateur.
6. **Journal** : qui a consulté quoi, quand, combien (jamais le contenu). Gardé un an. Visible dans Administration > Données.
7. **Alertes** par e-mail au service informatique : 3 000 fiches en une heure, 10 refus en une heure, copie complète de la base.
8. **Pages** : seuls nos scripts s'exécutent, et une page ne parle qu'à nos services (`scripts/csp.mjs`).
9. **IA** : ChatGDB ne peut ni lire ni ouvrir les pages Inscriptions, Administration, Compte, Aide et Partage. Ses calculs tournent dans un cadre isolé.
10. **Applications de bureautique** faites ailleurs : elles ne peuvent joindre aucun serveur (`scripts/isoler-applications.mjs`).

11. **Mes fichiers** : une base séparée par personne, choisie d'après sa session. Aucune adresse ne permet de lire les fichiers d'un autre, même pour un administrateur de l'intranet.
    Le responsable du compte Cloudflare y a accès techniquement, comme à toute la base. Effacés la nuit qui suit la suppression du compte.
12. **Écriture dans le classeur** : tout texte saisi dans l'intranet y arrive comme du texte, jamais comme une formule (`noyau/feuilles.js`). Corrigé le 31/12/2026 :
    un chef pouvait écrire une formule comme nom d'assistant et lire ainsi un autre onglet. Ne jamais appeler Google Sheets en écriture ailleurs que par ce fichier.
13. **Contrôle des fuites** : `cloudflare/tests/acces-chef.mjs` appelle toutes les adresses avec chaque profil et des demandes piégées, et cherche des données d'un autre groupe dans les réponses.

## En cas de doute
- La personne : Mon compte > « Déconnecter mes autres appareils ».
- L'administrateur : Administration > la personne > « Fermer ses sessions », puis lire « Qui a consulté les inscriptions ».

## Mise en service de la signature obligatoire
Variable `PREUVE_OBLIGATOIRE` = `"1"` dans `cloudflare/auth/wrangler.jsonc`, `cloudflare/donnees/wrangler.jsonc` et `cloudflare/wrangler.jsonc`.
Pour revenir en arrière en cas de panne : la remettre à `"0"`. Une signature fausse est refusée dans tous les cas.
Les sessions ouvertes avant le 27/12/2026 peuvent lier leur appareil plus tard ; les suivantes ont 15 minutes après la connexion.

## Risques qui restent
- **Même adresse pour toutes les applications.** Un programme malveillant glissé dans une application servie sous la même adresse pourrait agir
  avec la session de la personne pendant qu'elle est ouverte. Le remède complet : servir les applications tierces depuis une autre adresse.
- **Appareil infecté ou laissé ouvert** : aucune protection côté serveur n'y peut rien. D'où le journal, les plafonds et les alertes.
- **Export et captures d'écran** par une personne autorisée : visibles dans le journal, pas empêchables.
