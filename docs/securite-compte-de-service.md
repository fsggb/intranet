# Sécuriser le compte de service Google

Le compte de service (`intranet-general-serveur@intranet-general.iam.gserviceaccount.com`) lit le classeur de la fédération et, dès qu'il en reçoit le droit, **y écrit**. S'il était piraté, ce serait grave : les mesures ci-dessous limitent ce qu'il peut faire et ce qu'on peut faire de lui.

## Déjà en place
- La clé du compte de service n'est dans **aucun fichier du dépôt** : elle est dans le Secrets Store de Cloudflare (liaison `GMAIL_SA_KEY`), lisible uniquement par les Workers `auth`, `donnees` et `intranet`.
- Aucun appel au compte de service depuis un navigateur : seuls les Workers l'utilisent, après avoir vérifié la session de la personne.
- Toute écriture dans le classeur passe par une route réservée à l'administrateur, est limitée aux onglets et colonnes prévus (`RUBRIQUES`, Outils, Sections, Textes), et est inscrite au journal (annulable).
- Les données sensibles stockées dans la base D1 sont chiffrées (AES-GCM).

## À faire côté Google (par l'administrateur, 10 minutes)
1. **Partager le classeur en « Éditeur » avec le compte de service, et rien d'autre** : ne pas lui donner de rôle sur le projet Google Cloud (ni « Éditeur » ni « Propriétaire » du projet), ni l'accès à tout le Drive. Un compte de service n'a d'accès qu'à ce qu'on partage avec lui.
2. **Délégation à l'échelle du domaine** : le serveur s'en sert pour une seule chose, **envoyer les codes de connexion par e-mail** (droit `https://www.googleapis.com/auth/gmail.send`, au nom de la boîte d'expédition). **La laisser limitée à ce seul droit** : admin.google.com › Sécurité › Contrôle des données et des accès › Contrôles d'API › Délégation à l'échelle du domaine › identifiant client du compte de service : ne garder que `gmail.send`. Surtout **ne pas y ajouter** `drive` ni `spreadsheets` (le classeur est lu et écrit par partage direct, sans délégation) : avec ces droits, le compte de service pourrait agir au nom de n'importe quel membre. Ne pas retirer `gmail.send` : les codes de connexion par e-mail cesseraient de fonctionner.
3. Dans la console Google Cloud › IAM et administration › Comptes de service : une seule clé active ; **supprimer toute ancienne clé**. Régénérer la clé tous les 6 mois (ajouter la nouvelle dans Cloudflare, vérifier, supprimer l'ancienne).
4. Activer les alertes : Journaux d'audit Cloud (« Accès aux données » pour l'API Google Sheets) et une alerte e-mail sur la création de clé du compte de service.
5. Protéger les feuilles les plus sensibles : dans le classeur, « Protéger les feuilles et les plages » : seuls les administrateurs humains peuvent modifier « Administrateur », « Equipe nationale », « Groupes et unités ».

## À faire côté Cloudflare
- Activer l'authentification à deux facteurs sur le compte Cloudflare et sur le compte GitHub (ceux qui peuvent déployer du code peuvent lire le secret).
- Restreindre qui peut fusionner sur `main` du dépôt ScoutHub (protection de branche : revue obligatoire) : une personne qui déploie du code déploie aussi un code qui lit le secret.

## Si l'on soupçonne une fuite
1. Console Google Cloud : désactiver la clé du compte de service (effet immédiat : plus aucun accès au classeur).
2. Consulter le journal des modifications du classeur (Fichier › Historique des versions) et l'historique de l'administration pour annuler.
3. Créer une nouvelle clé, la mettre dans le Secrets Store, redéployer.
