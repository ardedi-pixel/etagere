# Étagère

App personnelle (watchlist et wishlist), sans serveur ni étape de compilation. Publiée par GitHub Pages depuis `main`.

- Une modification n'est terminée que si `node tests/gate.mjs` passe avant de publier, puis `node tests/gate.mjs --live` après.
- Un bug corrigé ou une fonction ajoutée vient avec son test.
- Aucune image ni donnée ne quitte l'appareil. Seule exception, désactivée tant que l'utilisateur ne l'a pas autorisée dans l'app : `js/lookup.js` envoie un titre, un auteur ou un ISBN aux catalogues listés dans la CSP. Ne pas élargir cette liste ni ce qui est envoyé sans son accord.
- Ne jamais inventer un lien d'achat.
- Interface sobre : pas d'effets décoratifs, pas de bandeaux ni de fenêtres superflues.
- Les fiches existantes doivent survivre à toute mise à jour. Changement de structure de la base : copie vérifiée d'abord (`js/db.js`).
- Couleurs, tailles et arrondis : variables de `styles.css`, à vérifier en clair et en sombre. Le laiton est réservé à la priorité et à la note.
