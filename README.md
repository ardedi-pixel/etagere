# Étagère

Watchlist (films, séries, livres) et wishlist personnelles. Application web installable sur iPhone, sans compte ni serveur : tout est enregistré **sur l'appareil**.

**Adresse : https://ardedi-pixel.github.io/etagere/**

## Installer et mettre à jour

1. Ouvrir l'adresse dans **Safari**, *Partager → Sur l'écran d'accueil → Ajouter*.
2. Utiliser ensuite uniquement l'icône : l'app installée a son propre stockage, séparé de Safari.

Une nouvelle version se télécharge en arrière-plan ; « Mettre à jour » apparaît quand elle est prête. Les fiches restent en place.

> Supprimer l'icône efface aussi les données. Exporter une sauvegarde avant.

## Utiliser

- **Accueil** : en cours, à découvrir, au hasard, wishlist, ajouts récents, collections, bilan. *Personnaliser l'accueil* masque et réordonne les sections.
- **Watchlist / Wishlist** : statuts, filtres, tris, grille ou liste.
- **Recherche** : toute la collection, sans accents ni majuscules.
- **Gestes** : appui long sur une fiche = menu. En liste, glisser à droite = terminé ou acheté, à gauche = supprimer (annulable, puis 30 jours de corbeille).
- **Fiche** : statut, progression (saison et épisodes, pages et chapitre), note, impressions, collections, dates. Pour un article : priorité, relevés de prix, caractéristiques, lien d'achat.
- **Comparer** : appui long sur un article, *Comparer avec…*, jusqu'à quatre. Le tableau n'affiche que ce qui est renseigné dans les fiches.
- **Journal** : calendrier des dates de début, de fin et d'achat.

## Captures d'écran : ce que fait réellement l'app

L'app **lit le texte** de la capture sur l'appareil (OCR Tesseract, français et anglais), puis applique des règles : le titre est choisi selon la taille, la position et la netteté des lignes ; le type et le genre d'après des mots-indices ; l'ISBN est vérifié par sa clé de contrôle. **Elle ne reconnaît pas les images** : une affiche sans texte lisible reste à compléter à la main.

Avec plusieurs captures, seules les lectures incertaines et les doublons demandent une vérification.

Un lien d'achat n'est jamais deviné. Une adresse lisible sur la capture est seulement proposée.

## Recherche d'affiches en ligne (désactivée par défaut)

Une fois autorisée, elle envoie **le titre, l'auteur ou l'ISBN** à un catalogue public et gratuit : Wikipédia (films), TVmaze (séries), Open Library (livres). Aucune image ni autre donnée n'est envoyée. Ces adresses sont les seules que la règle de sécurité de la page (CSP) laisse passer ; tout est dans `js/lookup.js`. Pas de recherche en ligne pour les articles.

## Données

- **Exporter** (Réglages) : un fichier `.json` avec fiches et images, pour toute la collection, un type ou une collection.
- **Restaurer** : fusion sans effacement, la version la plus récente de chaque fiche l'emporte. Chaque fiche porte une empreinte ; une fiche abîmée est ignorée et signalée. Les sauvegardes des versions précédentes sont acceptées.
- **Changement de structure** : copie complète et vérifiée dans une base séparée (`etagere-securite`) avant toute modification, exportable depuis les réglages pendant 60 jours. Sans place pour la copie, rien n'est modifié.

## Limites connues

- Pas de widget iPhone : iOS le réserve aux apps natives. L'accueil de l'app en tient lieu.
- Pas de suivi automatique des prix : il faudrait un serveur. Les prix se notent à la main.
- Pas de synchronisation entre appareils : passer par un export et une restauration.

## Développer

```bash
python3 -m http.server 8123     # servir le dossier
node tests/gate.mjs             # tous les contrôles, avant publication
node tests/gate.mjs --live      # mêmes contrôles sur l'adresse publiée
```

Ni dépendance ni compilation. Pour publier : changer le numéro de version (`service-worker.js`, `js/app.js`, `version.json`), passer le contrôle, pousser sur `main`.

| Fichier | Rôle |
| --- | --- |
| `js/app.js` | démarrage, navigation, mises à jour |
| `js/db.js`, `js/store.js` | base locale et migrations ; état partagé et images affichées |
| `js/model.js`, `js/backup.js` | règles des fiches ; format de sauvegarde |
| `js/home.js`, `library.js`, `detail.js`, `form.js`, `journal.js`, `compare.js`, `settings.js` | écrans |
| `js/imports.js`, `ocr.js`, `recognize.js`, `crop.js`, `draft.js` | captures : file, lecture, analyse, cadrage, brouillon |
| `js/lookup.js`, `covers.js` | catalogues en ligne, choix d'une affiche |

Polices et moteurs inclus : Bricolage Grotesque (OFL), Tesseract.js (Apache 2.0).
