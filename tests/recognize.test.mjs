// Tests unitaires des heuristiques (sans navigateur) : node tests/recognize.test.mjs
import assert from 'assert/strict';
import { suggestCrop } from '../js/crop.js';
import { analyze, findIsbn, parsePrice, tidyTitle, priceToNumber } from '../js/recognize.js';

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
// Capture simulée 180×390 : fond uni + rectangles [x, y, l, h, (x, y) => couleur]
const shot = (bg, rects, W = 180, H = 390) => {
  const data = new Uint8ClampedArray(W * H * 4);
  const set = (x, y, c) => data.set([...c, 255], (y * W + x) * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, bg);
  for (const [rx, ry, w, h, f] of rects) for (let y = ry; y < ry + h; y++) for (let x = rx; x < rx + w; x++) set(x, y, f(x, y));
  return { data, width: W, height: H };
};
const photo = (x, y) => [60 + (x * 7 + y * 3) % 160, 40 + (x * 5) % 120, 90 + (y * 11) % 150];
const text = [20, 340, 100, 4, x => x % 3 ? [230, 230, 230] : [10, 10, 10]];

t('cadrage : affiche posée sur fond uni', () => {
  const c = suggestCrop(shot([10, 10, 10], [[40, 80, 100, 150, photo], [10, 260, 160, 22, () => [255, 255, 255]], text]));
  assert.ok(Math.abs(c.x * 180 - 41) < 1 && Math.abs(c.y * 390 - 81) < 1 && Math.abs(c.w * 180 - 98) < 1 && Math.abs(c.h * 390 - 148) < 1, JSON.stringify(c));
});
t('cadrage : aucune proposition dans le doute', () => {
  assert.equal(suggestCrop(shot([10, 10, 10], [text])), null, 'texte seul');
  assert.equal(suggestCrop(shot([10, 10, 10], [[10, 200, 160, 30, () => [255, 255, 255]]])), null, 'bouton');
  assert.equal(suggestCrop(shot([0, 0, 0], [[0, 0, 180, 390, photo]])), null, 'photo plein écran');
  assert.equal(suggestCrop(shot([10, 10, 10], [[40, 40, 100, 100, photo]], 180, 200)), null, 'pas une capture de téléphone');
});
t('genre d’un film, catégorie d’un article, fiabilité du titre', () => {
  const film = analyze(ocr([['Interstellar', 80, 300], ['Film de Christopher Nolan', 30, 420], ['2014 - 2h 49min - Science-fiction', 26, 480], ['Bande-annonce', 26, 540]]));
  assert.equal(film.type, 'film'); assert.equal(film.category, 'Science-fiction'); assert.ok(film.titleConfidence > 60);
  assert.equal(analyze(ocr([['Casque Bluetooth sans fil', 50, 300], ['89,00 €', 40, 420], ['Livraison gratuite', 26, 500]]), { space: 'wishlist' }).category, 'Technologie');
});
t('ISBN : seulement si la clé de contrôle est juste', () => {
  assert.equal(findIsbn('ISBN 978-2-07-036002-4'), '9782070360024');
  assert.equal(findIsbn('ISBN 978-2-07-036002-5'), ''); assert.equal(findIsbn('9782 07'), '');
});
console.log(`\n${n} tests unitaires réussis`);
