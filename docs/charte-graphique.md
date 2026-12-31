# Charte graphique des applications de la fédération

Une seule apparence partout : intranet, ChatGDB, ScoutMap, SoLeadWorks (la boutique suivra). Référence du thème sombre : le Carnet de chants.

## Couleurs
Une seule source : `charte/couleurs.json`. Ne jamais recopier une valeur dans une application.

| Rôle | Nom | Clair | Sombre |
|---|---|---|---|
| Fond de page | `--bg` | `#f3f4f9` | `#1b1e24` |
| Cartes, fenêtres | `--panel` | `#ffffff` | `#262a33` |
| Texte | `--ink` | `#12142b` | `#e6e8ec` |
| Texte secondaire | `--muted` | `#5d6178` | `#9aa1ad` |
| Traits | `--line` | `#e2e4ee` | `#3a3f4b` |
| Bouton principal (fond) | `--navy` | `#000761` | `#2f5fae` |
| Titres, liens (texte) | `--accent` | `#000761` | `#8ab8ff` |
| Or de la croix | `--gold` | `#c6a24e` | `#c6a24e` |
| Barre du haut | | `#000761` | `#14171d` |

Vert, orange et rouge (`--ok`, `--warn`, `--danger`) : seulement pour un état (réussi, attention, erreur).

## Thème
- Trois choix : Clair (par défaut), Sombre, Automatique. `theme.js`, chargé dans `<head>` avant les styles, pose `data-theme` sur la page.
- Le choix est partagé par les applications d'une même adresse (`localStorage`, clé `fsggb.theme`).
- Ce qui s'imprime, et les cartes, restent clairs. Une impression est toujours claire.
- Jamais de `prefers-color-scheme` dans une feuille de style : c'est `theme.js` qui décide.

## Brancher une application
1. Copier `theme.js`, le charger dans `<head>`.
2. `node charte/convertir.mjs [--barre "…"] [--papier "…"] couleurs.css style.css` : les couleurs en dur deviennent des variables, `couleurs.css` contient les deux thèmes. Le thème clair ne change pas.
3. Charger `couleurs.css` avant les autres styles. Garder la commande dans `scripts/charte.sh`, avec `--verifier` pour le contrôle.

Texte marine sur fond doré : écrire le fond et la couleur dans la même règle, le convertisseur garde alors les deux.

## Écrans
- **Accueil d'une application** (SoLeadWorks, ScoutMap) : bouton « nouveau », travaux enregistrés, astuces en courtes vidéos muettes de 6 à 9 s, le texte à côté de la vidéo.
- Peu de boutons, une seule barre d'outils, mêmes gestes partout.
- Attente : la grande animation (croix, Terre, Lune) seulement au démarrage ; ensuite une petite constellation à côté de l'étape en cours (`docs/noyau.md` du dépôt ChatGDB).
- Contraste : 4,5 au moins pour le texte courant.
