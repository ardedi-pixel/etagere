# Étagère — watchlist & wishlist personnelles

Application web installable (PWA) pour iPhone : films, séries, livres à découvrir, et articles à acheter.
Tout est enregistré **sur l’appareil**, sans compte ni serveur de données.

**Adresse : https://ardedi-pixel.github.io/etagere/**

- La racine du dépôt est l’application, publiée telle quelle par GitHub Pages.
- `tests/` : tests automatiques (non utilisés par l’app).

---

## 1. Lancer l’application sur un ordinateur

```bash
python3 -m http.server 8000
```

Puis ouvrir <http://localhost:8000>. (Ouvrir `index.html` directement en double-cliquant ne fonctionne pas : le navigateur bloque les modules et le stockage pour les fichiers locaux.)

## 2. Installer sur l’iPhone

Safari n’autorise l’installation complète (fonctionnement hors ligne compris) que depuis une adresse **HTTPS**. Il faut donc publier le dossier `app/` sur un hébergement de fichiers statiques. Cet hébergement ne reçoit **aucune donnée** : il sert seulement les fichiers de l’application. Tes fiches et tes images restent dans l’iPhone, et l’application bloque techniquement toute connexion vers un autre site (règle de sécurité CSP).

**Option simple : GitHub Pages (gratuit)**
1. Crée un dépôt sur github.com (par exemple `etagere`) et dépose-y le **contenu** du dossier `app/` (`index.html` doit être à la racine du dépôt).
2. Dans le dépôt : *Settings → Pages → Branch : main, dossier / (root) → Save*.
3. Au bout d’une minute, l’adresse `https://<ton-pseudo>.github.io/etagere/` est en ligne.
   *Le code de l’application sera public, pas tes données.*

**Autres options** : Cloudflare Pages ou Netlify (glisser-déposer du dossier `app/`).

**Sur l’iPhone :**
1. Ouvre l’adresse HTTPS dans **Safari**.
2. Touche **Partager** (carré avec une flèche) → **Sur l’écran d’accueil** → **Ajouter**.
3. Ouvre Étagère **depuis l’icône** et ajoute tes fiches là.

> ⚠️ Sur iPhone, l’app installée a **son propre stockage, séparé de Safari**. Une fiche ajoutée dans Safari n’apparaît pas dans l’app installée, et inversement. Installe d’abord, puis utilise uniquement l’icône.
> ⚠️ **Supprimer l’icône efface aussi les données.** Exporte une sauvegarde avant.

Au premier lancement, l’application (≈ 16 Mo, dont 15 Mo pour le moteur de lecture de texte) est téléchargée une fois puis fonctionne hors ligne.

## 3. Utilisation

- **Barre du bas** : *Watchlist* · **＋** · *Wishlist*.
- **Watchlist** : filtres *Tout / Films / Séries / Livres*, puis sous-catégories des livres (philosophie, science-fiction, manga, roman, histoire, développement personnel, autre). Statut *À découvrir / Terminés / Tout*. La pastille ✓ sur une carte coche « vu / lu » (annulable).
- **Wishlist** : nom, image, prix, lien direct (bouton ↗ sur la carte). Statut *À acheter / Achetés*, total des prix.
- **Recherche** sans tenir compte des accents ni des majuscules (titre, auteur, note, site).
- **Tri** : récents, anciens, A→Z, Z→A, prix.
- Toucher une carte ouvre sa fiche : modifier, changer d’image, recadrer, supprimer (annulable quelques secondes).
- Un **doublon** probable est signalé avant l’enregistrement.

### Ajout par captures d’écran

**＋ → Depuis des captures d’écran**, choisir une ou plusieurs images. Pour chaque capture, une fiche pré-remplie s’affiche :
titre proposé (et autres textes repérés à toucher), catégorie proposée avec les indices qui l’expliquent, auteur/réalisateur, prix pour un produit. L’image devient l’illustration ; **Recadrer** permet de ne garder que l’affiche, la couverture ou le produit. *Enregistrer · suivante* ou *Ignorer*.

**Liens** : aucun lien n’est jamais deviné. Le site visible sur la capture est signalé ; si une adresse complète est lisible, elle est seulement *proposée*. Pour le lien exact : sur la page de l’article, *Partager → Copier*, puis **Coller** dans la fiche (le lien est extrait même s’il est entouré de texte).

### Ce que fait réellement la « reconnaissance » (et ses limites)

C’est une **lecture de texte (OCR)** exécutée sur l’iPhone (Tesseract, français + anglais), suivie de règles simples :
- le titre est choisi parmi les lignes de texte selon leur **taille** (un titre est en gros caractères), leur position et la fiabilité de lecture ; les lignes d’interface (heure, « Ajouter au panier », « Saison 4 · 9 épisodes »…) sont écartées ;
- la catégorie est déduite de **mots-indices** (« saison », « un film de », « ISBN », éditeurs, « €  », « livraison », « tome », éditeurs de manga…).

Ce **n’est pas** une reconnaissance visuelle : l’application ne « voit » pas l’affiche. Elle échoue donc sur une affiche sans texte, un titre très stylisé, peu contrasté (ex. rouge sur fond rouge sombre) ou incliné. Le titre et la catégorie sont des **propositions à vérifier**.
Une vraie reconnaissance d’œuvre demanderait soit un service en ligne (incompatible avec ta demande de confidentialité), soit un modèle de vision de plusieurs centaines de Mo, trop lourd pour une app web sur iPhone.

**Astuce iPhone** quand l’OCR échoue : ouvre la capture dans Photos, appuie longuement sur le titre (*Texte en direct*) → *Copier*, puis **Coller** dans la fiche.

## 4. Sauvegarde et restauration

**Icône base de données (en haut à droite) → Mes données** :
- **Exporter toute la collection** : un fichier `.json` contenant toutes les fiches **et les images**. Sur iPhone, choisis *Enregistrer dans Fichiers* (par exemple iCloud Drive).
- **Restaurer une sauvegarde** : fusionne le fichier avec la collection actuelle, sans rien effacer (pour une même fiche, la version la plus récente gagne). Restaurer deux fois le même fichier ne crée pas de doublons. Les sauvegardes de l’ancien prototype sont acceptées.
- Un **rappel** apparaît si tu n’as jamais sauvegardé ou si ta dernière sauvegarde date de plus de 7 jours avec des modifications depuis.
- La page indique l’espace utilisé et si le navigateur garantit la conservation des données.

## 5. Ce qui a changé par rapport au prototype

**Fiabilité des données**
- Une écriture n’est confirmée qu’une fois la transaction réellement validée (le prototype confirmait trop tôt).
- Images recadrées et compressées (quelques dizaines à ~200 Ko, au lieu de captures brutes jusqu’à 12 Mo) et stockées dans un format sûr pour Safari ; migration automatique des fiches du prototype.
- Restauration atomique (tout ou rien), validation de chaque fiche, fusion par date de modification.
- Export via la feuille de partage iOS (le téléchargement direct est peu fiable dans une app installée).
- Demande de stockage persistant ; rappel de sauvegarde ; suppression annulable.

**Confidentialité**
- Le moteur OCR et ses données de langue sont inclus dans l’app : plus aucun téléchargement depuis un CDN, lecture possible hors ligne.
- Politique de sécurité (CSP) interdisant toute connexion externe.

**Reconnaissance**
- Plusieurs captures à la fois, file de vérification, lecture en arrière-plan.
- Lecture à deux échelles et segmentation automatique : les gros titres d’affiches, ignorés auparavant, sont lus.
- Catégorie proposée avec ses indices, auteur/réalisateur, prix, site repéré.

**Interface (iPhone)**
- Deux espaces séparés dans une barre d’onglets, filtres clairs, fiche en panneau du bas.
- Textes agrandis (le prototype descendait à 7–8 px), champs à 16 px (plus de zoom automatique d’iOS), zones tactiles ≥ 44 px, encoche et barre d’accueil prises en compte.
- Bug corrigé : le champ de recherche faisait déborder l’écran sur les petits iPhone.

## 6. Tests

```bash
# à la racine du projet
python3 -m http.server 8123 &
node tests/recognize.test.mjs                       # heuristiques (sans navigateur)
NODE_PATH=$(npm root -g) node tests/e2e.mjs        # bout en bout (Playwright + Chromium)
```

La suite de bout en bout (23 tests) couvre : ajout, validation, doublons, cochage, modification, sous-catégories, import de 4 captures (lecture, propositions, recadrage), wishlist avec prix et lien collé, recherche, tri, suppression/annulation, export, restauration (y compris format du prototype), migration des anciennes données, fonctionnement hors ligne, 6 tailles d’écran (320 px à 1280 px), bandeau de mise à jour, absence d’erreur et de violation CSP. Les captures d’écran sont écrites dans `tests/output/`.

`tests/make_fixtures.py` génère les captures de test ; `tests/ocr-harness.html` + `tests/ocr-run.mjs` affichent le détail de la lecture d’une capture.

## 7. Modifier l’application

Après toute modification, augmente le numéro de version au même endroit dans **trois fichiers** : `version.json`, `APP_VERSION` dans `js/app.js` et `VERSION` dans `service-worker.js`. Puis republie.

À chaque ouverture de l’app (et à chaque retour dedans, et toutes les 30 min), elle compare sa version à `version.json` en ligne. S’il y a du nouveau, un bandeau « Nouvelle version disponible ! — Mettre à jour » apparaît : un toucher recharge l’app à jour, sans réinstallation et sans toucher aux fiches. Si une fiche est en cours de saisie, l’app demande confirmation avant. L’app charge toujours ses fichiers depuis le réseau quand il est disponible (cache seulement hors ligne) ; le moteur de lecture, lourd et immuable, reste en cache.

## Structure

```
(racine)
  index.html, styles.css, manifest.webmanifest, service-worker.js
  js/app.js        interface et logique
  js/db.js         stockage IndexedDB
  js/images.js     décodage, recadrage, compression
  js/ocr.js        lecture de texte locale (Tesseract)
  js/recognize.js  choix du titre, de la catégorie, du prix (fonctions pures)
  js/visuals.js    couvertures illustrées générées, illustrations, effets 3D
  version.json     numéro de la version publiée (détection des mises à jour)
  vendor/tesseract moteur OCR + données fra/eng (licence Apache 2.0)
  assets/          icônes, écrans de démarrage iPhone (assets/splash)
```
