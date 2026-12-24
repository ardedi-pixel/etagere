// Chargé avant l'affichage pour éviter un éclair de la mauvaise couleur.
(() => {
  let theme = 'auto';
  try { theme = JSON.parse(localStorage.getItem('etagere.prefs') || '{}').theme || 'auto'; } catch {}
  if (theme !== 'auto') document.documentElement.dataset.theme = theme;
})();
