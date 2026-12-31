#!/bin/sh
# Couleurs communes du portail (thème clair et thème sombre) : voir docs/charte-graphique.md.
# À relancer après avoir ajouté une couleur dans une feuille de style. « --verifier » : contrôle seulement (fait aussi par GitHub).
cd "$(dirname "$0")/.." || exit 1
node charte/convertir.mjs "$@" --barre ".topbar,.fil,.auth-aside" couleurs.css styles.css hub.css registre.css rubrique.css
