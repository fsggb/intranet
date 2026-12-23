# Idées enregistrées (non développées)

- **ChatGDB agit dans l'interface** : dans le panneau latéral, l'IA clique avec une « souris fictive » comme dans les artefacts, et connaît le
  fonctionnement de l'interface pour guider les personnes pas à pas.
- **Annuaire Google** : récupérer dynamiquement tous les comptes @fsggb.fr par l'API d'administration Google (Admin SDK Directory). À étudier :
  intérêt réel, droits à donner au compte de service, exposition des données.
- **Profils** dans « Accès de la fédération » : équipe (administrateur, chefs de groupe, chefs d'unité, assistants) puis onglets Familles et Adhérents,
  sans doublons (adresse officielle, personnelle, ancienne) ; statistiques de connexion (qui accède à l'interface, quand).
- **Modèles de secours pour Claude** : voir `docs/laboratoire-modeles.md` (ChatGDB) — quels modèles gratuits (Workers AI) pourraient prendre le relais
  quand les crédits Claude sont épuisés.
- **Images du Drive sur GitHub Pages** : lien signé servi par le serveur.
- **Familles / adhérents** : comptes dérivés des feuilles Mineurs et Majeurs.

## Adresses lisibles pour les documents (étudié le 29/11/2026, non réalisé)
Idée : `…/documentation/<dossier>/<sous-dossier>/<document>` au lieu d'un lien Drive. Faisable : le Worker intranet sait déjà servir un fichier Drive (`/fichier/…`, signature et contrôle d'accès) ; il suffirait de résoudre le chemin à partir des colonnes Menu / Catégorie / Titre de la feuille (noms « nettoyés » en adresse). Coût Cloudflare : la bande passante est gratuite ; ce qui compte, ce sont les **requêtes** (offre gratuite : 100 000 par jour, 10 ms de calcul chacune) ; avec le cache du Worker, quelques centaines de lectures par jour pour la fédération restent très loin du plafond. Points d'attention : deux documents de même nom dans un même dossier, renommer un document casse l'ancien lien (garder l'identifiant Drive en secours), contrôle d'accès à chaque lecture. Utile surtout pour partager un lien stable ; à faire si le besoin apparaît.
