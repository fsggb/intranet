# Intranet installable et mode hors ligne

Page : Mon compte > Hors ligne. Fichiers : `hors-ligne.js` (données, téléchargements), `sw.js` (pages, images, applications), `compte-hors-ligne.js` (écran), `manifest.webmanifest`.

| Quoi | Où | Mise à jour |
|---|---|---|
| Pages et scripts du portail | cache `scouthub-portail-v1` | à chaque ouverture en ligne, au plus toutes les 6 h en arrière-plan, et au retour du réseau |
| Outils, documentation, rubriques, textes | base chiffrée `scouthub-hors-ligne` | idem |
| Inscriptions | même base, **seulement si la personne les télécharge** | idem ; années les plus récentes d'abord, 3 000 fiches environ par registre |
| Word, Excel… | cache `scouthub-app-<nom>@<version>`, liste `_fichiers.json` créée à la publication (`scripts/liste-fichiers.mjs`) | nouvelle version téléchargée en entier avant de remplacer l'ancienne, jamais sur le forfait mobile sans action |

Règles : rien pendant une simulation ; tout (sauf les applications, sans donnée personnelle) est effacé à la déconnexion ou si la session est refusée ; copie illisible après 14 jours sans
mise à jour ; droits retirés = copie supprimée à la connexion suivante ; documents scannés jamais copiés. Le chiffrement protège contre la copie des fichiers du
navigateur, pas contre quelqu'un qui utilise l'appareil déverrouillé avec la session ouverte.

En ligne seulement : ChatGDB, Boutique, outils Google Apps Script, envoi à l'Aide, toute modification. ScoutMap et SoLeadWorks ont leur propre mode hors ligne.
