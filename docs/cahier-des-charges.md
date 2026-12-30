# Cahier des charges de l'intranet (anciennement ScoutHub)

Règles décidées par le responsable. Elles priment sur les autres documents en cas de contradiction. Mis à jour le 23/12/2026.

## 1. Simplicité et maintenance
- **Le moins de services externes possible.** Avant d'ajouter un service, une base ou un abonnement : vérifier qu'un fichier du dépôt GitHub ne suffit pas.
- **Site statique + services** : les pages sont de simples fichiers ; ce qui doit être secret ou contrôlé passe par nos services.
- **Où ranger quoi** :

| Contenu | Où | Pourquoi |
|---|---|---|
| Code, pages, images, documentation | GitHub | historique, gratuit, facile à reprendre |
| Connaissances de l'IA (lecture seule, publiques) | **fichier SQLite construit et publié par GitHub** | aucune base externe à maintenir |
| Applications, sections, textes affichés | feuille Google de l'intranet | modifiable sans développeur |
| Inscriptions, comptes, droits, journaux | base Cloudflare, chiffrée pour les inscriptions | **données de personnes : jamais dans GitHub** |

- **Une règle est écrite à un seul endroit** : session, droits, signature et accès à Google sont dans le noyau commun ([noyau.md](noyau.md)) ; aucun fichier ne les réécrit.
- Services externes utilisés aujourd'hui, et rien d'autre : GitHub, Cloudflare, Google (connexion, feuille, Drive, e-mails), Anthropic (IA).

## 2. La feuille Google décide de l'affichage
- Noms, images, liens, ordre, sections et visibilité des applications viennent de la feuille. Rien n'est codé en dur.
- Le programme s'adapte à la feuille. On ne modifie pas la feuille pour arranger le programme.

## 3. Deux assistants différents
- **Aide** : Claude G., du service informatique. Style humain et naturel, prend des initiatives. Il ne précise pas de lui-même qu'il est une IA ;
  si on le lui demande sincèrement, il dit la vérité.
- **ChatGDB** : assistant présenté ouvertement comme une IA.
- **Les deux consultent la même base de connaissances**, avec une carte qui leur dit ce qu'elle contient et où chercher.

## 4. Données sensibles
- Voir [protection-des-donnees.md](protection-des-donnees.md). Aucune donnée de personne n'est envoyée à l'IA depuis les pages Inscriptions et Administration.

## 5. Usage
- Conditions d'utilisation signées une seule fois ; lire la charte complète vaut pour toutes les étapes.
- Installation hors ligne : l'intranet et ses données autorisées ; les applications se téléchargent seulement si on le demande.
- Images servies directement à la bonne taille ; jamais de bouton vide ou laid pendant le chargement.
- Pages utilisables au téléphone et au clavier.
