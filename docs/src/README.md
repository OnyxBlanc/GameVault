# Sources du front

`docs/index.html` est **généré** : ne le modifie pas à la main.

- `src/index.src.html` : l'enveloppe (head, scripts) et la liste des partiels
- `src/layout/` : en-tête et pied de page
- `src/pages/` : une page (section) par fichier
- `src/dialogs/` : une fenêtre (dialog) par fichier
- `assets/css/`, `assets/js/`, `assets/img/` : styles, scripts, images

Après une modification : `python3 scripts/build-html.py`, puis commit de `docs/index.html`.
Le déploiement (`scripts/build-dist.sh`) le régénère aussi.
