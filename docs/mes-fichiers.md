# Mes fichiers
Chaque personne connectée a un espace à elle sur le serveur : ce qu'elle enregistre dans une application, et ce que ChatGDB crée en son nom.

## Pour la personne
- Menu de gauche > « Mes fichiers » : ouvrir, télécharger, renommer, supprimer. Le même bouton existe en haut de chaque application.
- Dans une application, Ctrl+S range le fichier dans « Mes fichiers » au lieu de le télécharger. After Effects et Lightroom : bouton « Enregistrer » de la barre du haut.
- Un export (image, vidéo, son) reste un téléchargement. Sans réseau, le fichier est téléchargé : rien n'est perdu.
- Limites : 20 Mo par fichier, 100 Mo et 500 fichiers par personne.
- Lightroom : « Enregistrer » garde la photo choisie, retouches comprises (JPEG, taille réelle). L'original ouvert depuis « Mes fichiers » n'est jamais remplacé. Sa photothèque et ses réglages, eux, restent dans le navigateur de l'appareil.
- Sa fenêtre Export exige un dossier : le premier « Enregistrer » le remplit (« Mes fichiers »). Avant cela, « Export » ne fait rien.
- Substance demande d'abord un modèle 3D ; ses projets sont en `.tcraft`.

## Pour qui programme
- Serveur : `cloudflare/src/fichiers.js`. Un Durable Object `Fichiers` par personne (liaison `FICHIERS`), nommé par l'e-mail de la SESSION, jamais par une valeur envoyée par la page. Tests : `cloudflare/tests/fichiers.mjs`.
- Navigateur : `fichiers.js` (seul endroit qui parle à `/fichiers/*`, table `APPS` des applications et de leurs formats), `application.html` (application dans son cadre, avec la barre), `mes-fichiers.html`.
- Les applications restent isolées : elles ne joignent aucun serveur. C'est la page autour qui enregistre. Ne pas ouvrir leur politique de sécurité.
- `Hub.lienOutil(url)` donne l'adresse à ouvrir (avec « Mes fichiers » pour une personne connectée, l'application seule pour un visiteur). La feuille garde ses liens « Word/ ».
- Conflits : `base` = date de la version ouverte. Si le fichier a changé ailleurs, le serveur garde les deux. ChatGDB ne remplace jamais une version modifiée par la personne.
- ChatGDB : `rangerFichiers` (`chatgdb.js`), actions `mes_fichiers` et `ouvrir` avec `fichier` (`appframe.js`). Auteur du document = nom de la personne (Word, Excel, PowerPoint, Illustrator).
- Compte supprimé : ses fichiers sont effacés la nuit suivante (`purgerFichiers`, table `fichiers_comptes`).
