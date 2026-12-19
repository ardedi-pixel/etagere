// Tests unitaires des heuristiques (sans navigateur) : node tests/recognize.test.mjs
import assert from 'assert/strict';
import { analyze, parsePrice, tidyTitle, priceToNumber } from '../js/recognize.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✔', name); };
// Construit des lignes OCR : [texte, hauteur, y, confiance]
const ocr = (rows, width = 1000, height = 2000) => ({ width, height, lines: rows.map(([text, h, y, c = 92]) => ({ text, confidence: c, bbox: { x0: 100, y0: y, x1: 900, y1: y + h } })) });

t('prix', () => {
  assert.equal(parsePrice('349,99 €'), '349,99 €');
  assert.equal(parsePrice('€12.5'), '12,50 €');
  assert.equal(parsePrice('1 299,00 €'), '1299,00 €');
  assert.equal(parsePrice('Prix : 1.299,00 EUR'), '1299,00 €');
  assert.equal(parsePrice('Saison 4'), '');
  assert.equal(priceToNumber('1299,00 €'), 1299);
});

t('titres en capitales', () => {
  assert.equal(tidyTitle('LE SEIGNEUR DES ANNEAUX'), 'Le Seigneur des Anneaux');
  assert.equal(tidyTitle("L'ÉTRANGER"), "L'Étranger");
  assert.equal(tidyTitle('Dune'), 'Dune');
});

t('série : titre principal, pas la ligne « Saison »', () => {
  const r = analyze(ocr([['9:41 5G 87%', 25, 20], ['THE BEAR', 90, 600], ['Saison 3 · 10 épisodes', 30, 800], ['Créée par Christopher Storer', 28, 860]]));
  assert.equal(r.type, 'series'); assert.equal(r.title, 'The Bear'); assert.equal(r.creator, 'Christopher Storer');
});

t('livre de SF reconnu par éditeur et mots-clés', () => {
  const r = analyze(ocr([['URSULA K. LE GUIN', 30, 200], ['LA MAIN GAUCHE', 80, 500], ['DE LA NUIT', 80, 590], ['Le Livre de Poche · Science-fiction', 26, 1800]]));
  assert.equal(r.type, 'book'); assert.equal(r.category, 'science-fiction');
  assert.equal(r.title, 'La Main Gauche de la Nuit');
});

t('produit : nom long, prix, domaine — jamais de lien inventé', () => {
  const r = analyze(ocr([['zalando.fr', 24, 60], ['Veste en laine Homme - Bleu marine', 34, 900], ['129,95 €', 50, 960], ['Ajouter au panier', 30, 1200], ['Livraison gratuite', 24, 1260]]), { space: 'wishlist' });
  assert.equal(r.type, 'wishlist'); assert.equal(r.price, '129,95 €'); assert.equal(r.domain, 'zalando.fr');
  assert.equal(r.title, 'Veste en laine Homme - Bleu marine'); assert.equal(r.visibleUrl, '');
});

t('adresse complète lisible : proposée, pas imposée', () => {
  const r = analyze(ocr([['https://www.fnac.com/a12345/livre-dune', 24, 60], ['Dune', 60, 500]]), { space: 'wishlist' });
  assert.equal(r.visibleUrl, 'https://www.fnac.com/a12345/livre-dune');
});

t('livre avec prix dans la watchlist : reste un livre', () => {
  const r = analyze(ocr([['La Peste', 70, 300], ['Albert Camus', 30, 400], ['Folio · Poche · 8,90 €', 26, 500]]));
  assert.equal(r.type, 'book'); assert.equal(r.creator, 'Albert Camus');
});

t('bruit sans texte : aucune proposition', () => {
  const r = analyze(ocr([['rr rr', 200, 300, 30], ['Fr a', 300, 900, 51], ['6008', 100, 1500, 49]]));
  assert.equal(r.title, ''); assert.deepEqual(r.titleCandidates, []);
});

t('aucun indice : catégorie par défaut et confiance faible', () => {
  const r = analyze(ocr([['Parasite', 80, 500]]));
  assert.equal(r.type, 'film'); assert.equal(r.confidence, 'faible'); assert.equal(r.title, 'Parasite');
});
console.log(`\n${n} tests unitaires réussis`);
