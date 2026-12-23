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

**＋ → Importer des captures d’écran**, choisir une ou plusieurs images. Pour chaque capture, une fiche pré-remplie s’affiche :
titre proposé (et autres textes repérés à toucher), catégorie proposée avec les indices qui l’expliquent, auteur/réalisateur, prix pour un produit. L’image devient l’illustration : un cadrage sur l’affiche ou le produit est proposé quand un bloc d’image se détache nettement du fond ; **Recadrer** permet de l’ajuster, **Image entière** de l’annuler. *Enregistrer* passe à la capture suivante, *Ignorer cette capture* la saute.

**Liens** : aucun lien n’est jamais deviné. Le site visible sur la capture est signalé ; si une adresse complète est lisible, elle est seulement *proposée*. Pour le lien exact : sur la page de l’article, *Partager → Copier*, puis **Coller** dans la fiche (le lien est extrait même s’il est entouré de texte).

### Ce que fait réellement la « reconnaissance » (et ses limites)

C’est une **lecture de texte (OCR)** exécutée sur l’iPhone (Tesseract, français + anglais), suivie de règles simples :
- le titre est choisi parmi les lignes de texte selon leur **taille** (un titre est en gros caractères), leur position et la fiabilité de lecture ; les lignes d’interface (heure, « Ajouter au panier », « Saison 4 · 9 épisodes »…) sont écartées ;
- la catégorie est déduite de **mots-indices** (« saison », « un film de », « ISBN », éditeurs, « €  », « livraison », « tome », éditeurs de manga…).

Ce **n’est pas** une reconnaissance visuelle : l’application ne « voit » pas l’affiche. Elle échoue donc sur une affiche sans texte, un titre très stylisé, peu contrasté (ex. rouge sur fond rouge sombre) ou incliné. Le titre et la catégorie sont des **propositions à vérifier**.
Une vraie reconnaissance d’œuvre demanderait soit un service en ligne (incompatible avec ta demande de confidentialité), soit un modèle de vision de plusieurs centaines de Mo, trop lourd pour une app web sur iPhone.

**Astuce iPhone** quand l’OCR échoue : ouvre la capture dans Photos, appuie longuement sur le titre (*Texte en direct*) → *Copier*, puis **Coller** dans la fiche.

## 4. Sauvegarde et restauration

**Bouton « … » (en haut à droite) → Ma collection** :
- **Exporter la collection** : un fichier `.json` contenant toutes les fiches **et les images**. Sur iPhone, choisis *Enregistrer dans Fichiers* (par exemple iCloud Drive).
- **Restaurer une sauvegarde** : fusionne le fichier avec la collection actuelle, sans rien effacer (pour une même fiche, la version la plus récente gagne). Restaurer deux fois le même fichier ne crée pas de doublons. Les sauvegardes du prototype sont acceptées.
- Un **point** sur le bouton « … » signale qu’une sauvegarde serait utile (jamais faite avec 5 fiches ou plus, ou vieille de plus de 14 jours avec des modifications depuis).

**Fiche en cours** : si iOS ferme l’app pendant une saisie (par exemple le temps de copier un lien dans Safari), la fiche se rouvre au retour avec ce qui était saisi et les captures restantes. Valable 24 heures ; *Annuler* l’efface.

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

## 6. Contrôle qualité

```bash
node tests/gate.mjs          # avant de publier
node tests/gate.mjs --live   # après publication, sur l’adresse en ligne
```

Un seul échec et la version n’est pas terminée. Sont vérifiés : code valide, version identique partout, app complète hors ligne, aucune adresse externe, règles de lecture (`recognize.test.mjs`), données et sauvegardes (`data.test.mjs`), parcours complets sur iPhone simulé et 6 tailles d’écran (`e2e.mjs`, Playwright), et le moteur de Safari (`webkit.mjs`, si `apt-get install webkit2gtk-driver xvfb`). Avec `--live`, les fichiers en ligne doivent en plus être identiques à ceux du dossier.

Ce que ces contrôles ne couvrent pas : un vrai iPhone (clavier, partage de fichiers, fermeture par iOS).

`tests/make_fixtures.py` génère les captures de test ; `tests/ocr-harness.html` + `tests/ocr-run.mjs` affichent le détail de la lecture d’une capture.

## 7. Modifier l’application

Après une modification, augmente le numéro de version dans `VERSION` (`service-worker.js`) et `APP_VERSION` (`js/app.js`) et `version.json`, lance le contrôle qualité, puis republie. Un nouveau fichier de l’app doit être ajouté à la liste `SHELL` de `service-worker.js`.

L’app s’ouvre toujours depuis l’appareil : immédiate, même sans réseau. À l’ouverture et à chaque retour dans l’app, elle cherche une nouvelle version et la télécharge en arrière-plan. Quand elle est prête, une ligne « Nouvelle version disponible — Mettre à jour » apparaît en haut de la liste. Les fiches ne sont pas touchées.

## Structure

```
(racine)
  index.html, styles.css, manifest.webmanifest, service-worker.js
  js/app.js        interface
  js/model.js      règles des fiches : validation, recherche, tri (fonctions pures)
  js/backup.js     fichier de sauvegarde : écriture, lecture, fusion
  js/draft.js      fiche en cours, retrouvée si iOS ferme l’app
  js/db.js         stockage IndexedDB
  js/images.js     décodage, recadrage, compression
  js/ocr.js        lecture de texte locale (Tesseract)
  js/recognize.js  choix du titre, de la catégorie, du prix (fonctions pures)
  js/crop.js       cadrage proposé pour les captures (fonction pure)
  vendor/tesseract moteur OCR + données fra/eng (licence Apache 2.0)
  assets/          icônes, écrans de démarrage iPhone (assets/splash)
```
