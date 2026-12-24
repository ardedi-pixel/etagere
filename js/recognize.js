// Analyse du texte lu par l'OCR sur une capture d'écran.
// Fonctions pures, sans accès au DOM : testables hors navigateur.
//
// Ce module ne « voit » pas l'image : il ne travaille que sur les lignes de
// texte détectées (contenu, taille, position, confiance). Il en déduit un
// titre probable, une catégorie probable et quelques informations annexes.

export const BOOK_CATEGORIES = [
  { value: 'philosophie', label: 'Philosophie' },
  { value: 'science-fiction', label: 'Science-fiction' },
  { value: 'manga', label: 'Manga' },
  { value: 'roman', label: 'Roman' },
  { value: 'histoire', label: 'Histoire' },
  { value: 'developpement-personnel', label: 'Développement personnel' },
  { value: 'autre-livre', label: 'Autre' }
];

export const fold = (s = '') => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Indices de catégorie : [motif sur texte « plié » (sans accents, minuscules), poids, libellé affiché]
const TYPE_RULES = {
  series: [
    [/\bsaisons?\s*\d|\bseason\s*\d|\bsaisons?\b/, 4, 'saison'],
    [/\bepisodes?\b|\bep\.?\s*\d/, 3, 'épisode'],
    [/\bs\d{1,2}\s?[:.-]?\s?e\d{1,2}\b/, 4, 'S·E'],
    [/\bmini-?series?\b|\bseries?\s+(tv|televisee|originale|netflix|hbo)/, 4, 'série'],
    [/\bseries?\b/, 2, 'série'],
    [/\bcreee?s? par\b|\bcreated by\b|\bshowrunner/, 3, 'créée par'],
    [/\btv series\b|\btv show\b/, 4, 'TV series']
  ],
  film: [
    [/\bun film de\b|\ba film by\b|\bfilm de\b/, 5, 'un film de'],
    [/\brealise par\b|\brealisateur|\bdirected by\b|\bdirector\b/, 4, 'réalisé par'],
    [/\bau cinema\b|\bin theaters\b|\bin cinemas\b|\ben salles?\b|\bsortie (le|en salle)/, 4, 'au cinéma'],
    [/\bfilm\b|\bmovie\b|\blong-metrage\b/, 2, 'film'],
    [/\b[1-3]\s?h\s?\d{1,2}\s?(min)?\b|\b\d{2,3}\s?min\b/, 2, 'durée'],
    [/\bbande-annonce\b|\btrailer\b/, 2, 'bande-annonce'],
    [/\ballocine\b|\bimdb\b|\bletterboxd\b|\bsenscritique\b/, 1, 'site de cinéma'],
    [/\bbox office\b|\boscars?\b|\bcannes\b|\bfestival\b/, 2, 'festival']
  ],
  book: [
    [/\bisbn\b/, 6, 'ISBN'],
    [/\broman\b|\bnovel\b/, 3, 'roman'],
    [/\beditions?\b|\bediteur\b|\bpublisher\b/, 3, 'éditions'],
    [/\bgallimard\b|\bfolio\b|\bpocket\b|\blivre de poche\b|\bj'?ai lu\b|\bflammarion\b|\bseuil\b|\balbin michel\b|\bactes sud\b|\bgrasset\b|\brobert laffont\b|\bpoints\b|\bpenguin\b|\bvintage books\b|\bfayard\b|\bplon\b|\bpuf\b|\bvrin\b|\bbelfond\b|\bmilady\b|\bbragelonne\b|\bbabelio\b|\bgoodreads\b|\bkindle\b/, 3, 'éditeur'],
    [/\btome\s*\d|\bvol\.?\s*\d|\bvolume\s*\d/, 3, 'tome'],
    [/\bbroche\b|\bpoche\b|\breliee?\b|\bpaperback\b|\bhardcover\b|\bebook\b|\bformat kindle\b/, 3, 'format livre'],
    [/\b\d{2,4}\s?pages\b/, 3, 'pages'],
    [/\bauteure?s?\b|\bauthor\b|\btraduit\b|\btraduction\b|\bpreface\b/, 3, 'auteur'],
    [/\blivres?\b|\bbook\b|\blecture\b|\bbestseller\b|\bbest-seller\b/, 2, 'livre'],
    [/\bmanga\b|\bshonen\b|\bseinen\b|\bshojo\b|\bkana\b|\bglenat\b|\bpika\b|\bki-oon\b|\bkurokawa\b|\bkaze\b|\btonkam\b/, 4, 'manga']
  ],
  wishlist: [
    [/\d[\d\s.]*[.,]\d{2}\s?(€|eur\b)|€\s?\d/, 4, 'prix'],
    [/\bajouter au panier\b|\badd to cart\b|\bacheter maintenant\b|\bbuy now\b|\bajouter au sac\b/, 6, 'panier'],
    [/\blivraison\b|\bdelivery\b|\bshipping\b|\bexpedie\b/, 3, 'livraison'],
    [/\ben stock\b|\bin stock\b|\brupture\b|\bdisponible\b/, 3, 'stock'],
    [/\btaille\b|\bcouleur\b|\bcoloris\b|\bpointure\b|\bsize\b|\bcolor\b/, 2, 'taille / couleur'],
    [/\bamazon\b|\bzalando\b|\bvinted\b|\bfnac\b|\bdarty\b|\bboulanger\b|\bdecathlon\b|\bikea\b|\betsy\b|\bebay\b|\bcdiscount\b|\bzara\b|\bh&m\b|\bsephora\b|\bapple store\b|\bbol\.com\b|\bcoolblue\b|\bmediamarkt\b/, 3, 'boutique'],
    [/\bprix\b|\bpromo\b|\bsoldes\b|\b-\d{1,2}\s?%/, 2, 'promo'],
    [/\btva\b|\bttc\b|\bpaiement\b|\b\d+x sans frais\b/, 2, 'paiement']
  ]
};

const BOOK_RULES = {
  manga: [[/\bmanga\b|\bshonen\b|\bseinen\b|\bshojo\b|\bjosei\b|\bkana\b|\bglenat\b|\bpika\b|\bki-oon\b|\bkurokawa\b|\bkaze\b|\btonkam\b|\bmangaka\b|\bone piece\b|\bnaruto\b|\bberserk\b/, 5]],
  'science-fiction': [[/\bscience-?fiction\b|\bsf\b|\bsci-?fi\b|\bspace opera\b|\bdystopie\b|\bcyberpunk\b|\basimov\b|\bherbert\b|\bphilip k\.? dick\b|\bdamasio\b|\bliu cixin\b|\ble belial\b|\bfolio sf\b|\bimaginaire\b|\bgalaxie\b|\bplanete\b|\brobots?\b|\bfondation\b|\bdune\b/, 4]],
  philosophie: [[/\bphilosoph|\bessais?\b|\bethique\b|\bmetaphysique\b|\bnietzsche\b|\bplaton\b|\baristote\b|\bkant\b|\bspinoza\b|\bdescartes\b|\bsartre\b|\bcamus\b|\bmontaigne\b|\bpascal\b|\bseneque\b|\bmarc aurele\b|\bepictete\b|\bschopenhauer\b|\bhegel\b|\bheidegger\b|\bfoucault\b|\bvrin\b|\bpuf\b|\bgf flammarion\b/, 4]],
  histoire: [[/\bhistoire\b|\bhistorique\b|\bhistorien|\bsiecle\b|\bguerres?\b|\bempires?\b|\brevolution\b|\bmoyen age\b|\bantiquite\b|\bnapoleon\b|\bperrin\b|\btallandier\b/, 4]],
  'developpement-personnel': [[/\bdeveloppement personnel\b|\bhabitudes?\b|\bconfiance en soi\b|\breussir\b|\bmindset\b|\bproductivite\b|\bbien-etre\b|\bbonheur\b|\bmotivation\b|\bmeditation\b|\bmethode\b|\bself-help\b|\bleadership\b|\bstoicisme au quotidien\b/, 4]],
  roman: [[/\broman\b|\bnovel\b|\bthriller\b|\bpolar\b|\bromance\b|\bprix goncourt\b|\bgoncourt\b|\brenaudot\b|\bfemina\b/, 3]]
};

// Genre d'un film ou d'une série, rayon d'un article : premier motif trouvé.
const SCREEN_RULES = [
  ['Science-fiction', /\bscience-?fiction\b|\bsci-?fi\b/], ['Animation', /\banimation\b|\banime\b/], ['Documentaire', /\bdocumentaire\b|\bdocumentary\b/],
  ['Horreur', /\bhorreur\b|\bhorror\b|\bepouvante\b/], ['Policier', /\bpolicier\b|\bcrime\b/], ['Thriller', /\bthriller\b|\bsuspense\b/],
  ['Fantastique', /\bfantastique\b|\bfantasy\b/], ['Comédie', /\bcomedie\b|\bcomedy\b/], ['Romance', /\bromance\b|\bromantique\b/],
  ['Action', /\baction\b|\baventure\b/], ['Drame', /\bdrame\b|\bdrama\b/]
];
const PRODUCT_RULES = [
  ['Technologie', /\bcasque\b|\becouteurs?\b|\bbluetooth\b|\busb\b|\bclavier\b|\bsouris\b|\becran\b|\bordinateur\b|\bsmartphone\b|\biphone\b|\bipad\b|\bchargeur\b|\bcamera\b|\bssd\b|\benceinte\b/],
  ['Vêtements', /\bpointure\b|\bcoton\b|\bt-?shirt\b|\bpull\b|\bveste\b|\bpantalon\b|\bjean\b|\brobe\b|\bchemise\b|\bmanteau\b|\bbaskets?\b|\bsneakers?\b|\bchaussures?\b/],
  ['Sport', /\brunning\b|\bfitness\b|\bmusculation\b|\bvelo\b|\byoga\b|\brandonnee\b|\bhalteres?\b|\bdecathlon\b/],
  ['Maison', /\blampe\b|\bcanape\b|\btable\b|\bchaise\b|\bcoussin\b|\bcuisine\b|\blinge\b|\btapis\b|\betagere\b|\bikea\b/],
  ['Beauté', /\bparfum\b|\bcreme\b|\bserum\b|\bmaquillage\b|\bsephora\b/],
  ['Jeux', /\bplaystation\b|\bnintendo\b|\bxbox\b|\blego\b|\bjeu (video|de societe)\b|\bpuzzle\b/]
];
const firstMatch = (rules, folded) => rules.find(([, re]) => re.test(folded))?.[0];

// ISBN-13 lisible sur la capture, clé de contrôle vérifiée : identifie une édition sans ambiguïté.
export function findIsbn(text = '') {
  for (const [m] of String(text).matchAll(/97[89](?:[ -]?\d){10}/g)) {
    const d = m.replace(/\D/g, '');
    if ([...d].reduce((sum, c, i) => sum + c * (i % 2 ? 3 : 1), 0) % 10 === 0) return d;
  }
  return '';
}

// Lignes typiques d'interface ou de barre d'état à ne jamais proposer comme titre.
const UI_NOISE = /^(ajouter au panier|ajouter|acheter( maintenant)?|livraison.*|partager|rechercher.*|accueil|menu|connexion|se connecter|voir (plus|tout|les).*|en stock|avis.*|\d+ avis|evaluations?.*|retour|suivant|precedent|regarder|lecture|play|telecharger|ma liste|favoris|commentaires?|accepter.*|cookies.*|sponsorise|publicite|annuler|ok|fermer|plus d'infos|infos|details|description|resume|synopsis|bande-annonce|similaires|episodes|saison \d+|reprendre|acheter.*|louer.*|abonnement.*|essai gratuit.*|tout afficher|filtrer|trier.*|panier|compte|wishlist|liste d'envies|image \d+ sur \d+|\d+ ?\/ ?\d+)$/;

const STATUS_BAR = /^(\d{1,2}[:h.]\d{2}\b.*|.*\b(4g|5g|lte|wi-?fi)\b.*|\d{1,3}\s?%|[<>‹›«»]?\s?retour)$/;

const PRICE_RE = /(\d{1,3}(?:[ \u00a0\u202f.]\d{3})*(?:[.,]\d{1,2})?)\s?(€|eur\b)|€\s?(\d{1,3}(?:[ \u00a0\u202f.]\d{3})*(?:[.,]\d{1,2})?)/i;
const DOMAIN_RE = /\b((?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|fr|be|ch|ca|net|org|eu|de|es|it|nl|co\.uk|uk|io|shop|store|jp))(\/[^\s]*)?/i;

const SMALL_WORDS = new Set(['de', 'des', 'du', 'la', 'le', 'les', 'et', 'ou', 'un', 'une', 'à', 'a', 'au', 'aux', 'en', 'dans', 'sur', 'pour', 'par', 'of', 'the', 'an', 'and', 'in', 'on', 'to', 'for', 'with']);

export function cleanLine(text = '') {
  return String(text)
    .replace(/[\u201c\u201d«»"]/g, '')
    .replace(/[|_~^`*•·¦]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:;,.!'’)(\]\[{}]+/, '')
    .replace(/[\s\-–—:;,(\[{]+$/, '')
    .trim();
}

function letterRatio(text) {
  const letters = (text.match(/\p{L}/gu) || []).length;
  return text.length ? letters / text.replace(/\s/g, '').length : 0;
}

const isAllCaps = text => /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);

// « LE SEIGNEUR DES ANNEAUX » → « Le Seigneur des Anneaux »
export function tidyTitle(text) {
  const t = cleanLine(text);
  if (!isAllCaps(t) || t.replace(/[^\p{L}]/gu, '').length < 4) return t;
  return t.toLocaleLowerCase('fr').split(' ').map((word, i) => {
    if (i > 0 && SMALL_WORDS.has(word)) return word;
    if (/^[ldjmnst]['’]/.test(word) && word.length > 2) {
      const first = i === 0 ? word.charAt(0).toLocaleUpperCase('fr') : word.charAt(0);
      return first + word.charAt(1) + word.charAt(2).toLocaleUpperCase('fr') + word.slice(3);
    }
    return word.charAt(0).toLocaleUpperCase('fr') + word.slice(1);
  }).join(' ');
}

export function tidyName(text) {
  const t = cleanLine(text);
  if (!isAllCaps(t)) return t;
  return t.toLocaleLowerCase('fr').replace(/(^|[\s-])(\p{L})/gu, (m, sep, ch) => sep + ch.toLocaleUpperCase('fr'));
}

export function parsePrice(text = '') {
  const m = String(text).match(PRICE_RE);
  if (!m) return '';
  let raw = (m[1] || m[3] || '').replace(/[ \u00a0\u202f]/g, '');
  // « 1.299,00 » ou « 1 299,00 » → 1299,00
  if (/[.,]\d{1,2}$/.test(raw)) {
    const dec = raw.slice(-3).replace('.', ',');
    raw = raw.slice(0, -3).replace(/[.,]/g, '') + dec;
  } else raw = raw.replace(/[.,]/g, '');
  const value = Number(raw.replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0 || value > 100000) return '';
  return value.toFixed(2).replace('.', ',') + ' €';
}

export function priceToNumber(price = '') {
  const n = Number(String(price).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function scoreRules(text, rules) {
  let score = 0; const reasons = [];
  for (const [re, weight, label] of rules) {
    if (re.test(text)) { score += weight; if (label && !reasons.includes(label)) reasons.push(label); }
  }
  return { score, reasons };
}

// Normalise la sortie Tesseract (blocks → paragraphs → lines) en liste plate.
export function flattenTesseract(data) {
  const lines = [];
  let p = 0;
  for (const block of data?.blocks || []) {
    for (const para of block.paragraphs || []) {
      p += 1;
      for (const line of para.lines || []) {
        lines.push({ text: line.text || '', confidence: line.confidence ?? 0, bbox: line.bbox, paragraph: p });
      }
    }
  }
  return lines;
}

/**
 * @param {{lines: Array<{text:string, confidence:number, bbox:{x0,y0,x1,y1}, paragraph?:number}>, width:number, height:number}} ocr
 * @param {{space?: 'watchlist'|'wishlist'}} options
 */
export function analyze(ocr, { space = 'watchlist' } = {}) {
  const width = ocr.width || 1, height = ocr.height || 1;
  const rawLines = (ocr.lines || []).map((l, index) => ({
    index,
    text: cleanLine(l.text),
    confidence: Number(l.confidence) || 0,
    bbox: l.bbox || { x0: 0, y0: 0, x1: 0, y1: 0 },
    paragraph: l.paragraph ?? index,
    h: Math.max(1, (l.bbox?.y1 ?? 0) - (l.bbox?.y0 ?? 0))
  })).filter(l => l.text.length > 0);

  const fullText = rawLines.map(l => l.text).join('\n');
  const folded = fold(fullText);

  // --- Catégorie ---------------------------------------------------------
  const typeScores = {};
  for (const [type, rules] of Object.entries(TYPE_RULES)) typeScores[type] = scoreRules(folded, rules);
  // Un livre vendu en ligne a un prix : ne pas basculer en wishlist pour autant si on est dans la watchlist.
  const prior = space === 'wishlist' ? { wishlist: 3 } : { film: 1, series: 0, book: 0, wishlist: -2 };
  let bestType = space === 'wishlist' ? 'wishlist' : 'film';
  let bestScore = -Infinity;
  for (const type of ['film', 'series', 'book', 'wishlist']) {
    const s = typeScores[type].score + (prior[type] || 0);
    if (s > bestScore) { bestScore = s; bestType = type; }
  }
  const evidence = typeScores[bestType].score;
  if (evidence < 2) bestType = space === 'wishlist' ? 'wishlist' : bestType === 'wishlist' ? 'film' : bestType;
  let category = bestType;
  let categoryReasons = typeScores[bestType]?.reasons || [];
  if (bestType === 'book') {
    let best = 'autre-livre', bestBook = 0;
    for (const [cat, rules] of Object.entries(BOOK_RULES)) {
      const s = scoreRules(folded, rules).score;
      if (s > bestBook) { bestBook = s; best = cat; }
    }
    category = best;
  } else category = firstMatch(bestType === 'wishlist' ? PRODUCT_RULES : SCREEN_RULES, folded) || bestType;
  const confidence = evidence >= 6 ? 'forte' : evidence >= 3 ? 'moyenne' : 'faible';

  // --- Prix, lien visible, créateur -------------------------------------
  let price = '', priceLine = -1, priceH = 0;
  for (const l of rawLines) {
    const p = parsePrice(l.text);
    if (p && l.h > priceH) { price = p; priceLine = l.index; priceH = l.h; }
  }
  let domain = '', visibleUrl = '';
  for (const l of rawLines) {
    const m = l.text.match(DOMAIN_RE);
    if (m && !/@/.test(l.text)) {
      domain = m[1].replace(/^https?:\/\//i, '').replace(/^www\./i, '').toLowerCase();
      if (m[2] && m[2].length > 4) visibleUrl = `https://${m[1].replace(/^https?:\/\//i, '')}${m[2]}`;
      break;
    }
  }
  let creator = '';
  const creatorLineIdx = new Set();
  for (const l of rawLines) {
    const m = l.text.match(/^(un film de|a film by|film de|réalisé par|realise par|directed by|créée? par|creee? par|created by|written by|écrit par|ecrit par|par|de|by)\s+(.{3,60})$/i);
    if (!m) continue;
    const who = m[2];
    // « de », « par », « by » seuls : seulement s'ils sont suivis d'un nom de personne (« De la nuit » n'en est pas un).
    const bare = /^(par|de|by)$/i.test(m[1]);
    const looksLikeName = /^\p{Lu}[\p{L}'’.-]*(\s+\p{Lu}[\p{L}'’.-]*){1,3}$/u.test(who) && !SMALL_WORDS.has(fold(who.split(' ')[0]));
    if ((!bare || looksLikeName) && /\p{L}{2,}/u.test(who) && !/\d{3,}/.test(who)) {
      creator = tidyName(who.replace(/^(les|le|la)\s+/i, m => m.toLowerCase())); creatorLineIdx.add(l.index); break;
    }
  }

  // --- Titre -------------------------------------------------------------
  const medianH = median(rawLines.map(l => l.h)) || 1;
  const maxH = Math.max(1, ...rawLines.map(l => l.h));
  const isProduct = bestType === 'wishlist';
  const candidates = [];

  const lineScore = l => {
    const f = fold(l.text);
    if (l.text.length < 2 || letterRatio(l.text) < 0.6) return null;
    if (UI_NOISE.test(f) || STATUS_BAR.test(f)) return null;
    if (PRICE_RE.test(l.text) || DOMAIN_RE.test(l.text)) return null;
    if (creatorLineIdx.has(l.index)) return null;
    if (/^(isbn|ean|ref|réf|sku)\b/i.test(l.text)) return null;
    if (l.text.split(' ').length > 18) return null;
    // Bruit typique d'une photo sans texte : faible confiance, pas de vrai mot.
    if (l.confidence < 55) return null;
    const words = l.text.split(' ');
    if (!words.some(w => (w.match(/\p{L}/gu) || []).length >= 3)) return null;
    // (les petits mots usuels « de », « la »… ne comptent pas comme du bruit)
    if (words.length >= 3 && words.filter(w => w.length <= 2 && !SMALL_WORDS.has(fold(w))).length / words.length > 0.5) return null;
    let s = 0;
    l.meta = false;
    // Ligne d'informations (« Saison 4 · 9 épisodes », « 2h 49min ») plutôt que titre.
    if (/\bsaisons?\s*\d|\bepisodes?\b|\b\d\s?h\s?\d{1,2}\s?min|\b\d{2,3}\s?min\b|\bpages\b|\btome\s*\d|\bvol\.?\s*\d/.test(f)) { s -= 14; l.meta = true; }
    if (/\b(19|20)\d{2}\b/.test(f) && l.text.length < 40) s -= 6;
    const rel = l.h / medianH;
    s += isProduct ? Math.min(rel, 2.5) * 6 : Math.min(rel, 6) * 10;
    if (l.h >= maxH * 0.9) s += isProduct ? 3 : 8;
    s += Math.max(-10, (l.confidence - 60) / 6);
    const len = l.text.length;
    if (isProduct) s += len >= 12 && len <= 120 ? 8 : len < 5 ? -8 : 0;
    else s += len >= 3 && len <= 45 ? 5 : len > 60 ? -8 : len < 3 ? -6 : 0;
    if (/^\p{Lu}/u.test(l.text)) s += 2;
    const y = l.bbox.y0 / height;
    if (y < 0.05) s -= 12; // barre d'état / URL
    if (isProduct && priceLine >= 0 && l.index < priceLine && priceLine - l.index <= 4) s += 6;
    if (/^\d+$/.test(l.text)) s -= 20;
    // Mots isolés très courts (logos, boutons) : moins probables.
    if (len <= 3) s -= 6;
    return s;
  };

  for (const l of rawLines) {
    const s = lineScore(l);
    if (s !== null) candidates.push({ text: l.text, score: s, lines: [l.index], h: l.h, meta: l.meta });
  }
  // Titres sur plusieurs lignes : lignes voisines de même taille.
  for (let i = 0; i < rawLines.length - 1; i++) {
    const a = rawLines[i], b = rawLines[i + 1];
    const sa = lineScore(a), sb = lineScore(b);
    if (sa === null || sb === null) continue;
    const similar = Math.abs(a.h - b.h) / Math.max(a.h, b.h) < 0.3;
    const gap = b.bbox.y0 - a.bbox.y1;
    const close = gap >= -a.h * 0.3 && gap < Math.max(a.h, b.h) * 0.9;
    const aligned = Math.abs((a.bbox.x0 + a.bbox.x1) / 2 - (b.bbox.x0 + b.bbox.x1) / 2) < width * 0.25 || Math.abs(a.bbox.x0 - b.bbox.x0) < width * 0.06;
    if (similar && close && aligned && (a.text + b.text).length <= (isProduct ? 140 : 60)) {
      const merged = `${a.text} ${b.text}`;
      // Fusion très probable quand la 1re ligne finit par un petit mot (« Le Seigneur des » / « Anneaux »).
      const lastWord = fold(a.text.split(' ').pop());
      const firstWord = fold(b.text.split(' ')[0]);
      const bonus = SMALL_WORDS.has(lastWord) || SMALL_WORDS.has(firstWord) ? 8 : isProduct ? 3 : 1;
      candidates.push({ text: merged, score: Math.max(sa, sb) + bonus, lines: [a.index, b.index], h: Math.max(a.h, b.h), meta: a.meta || b.meta });
    }
  }
  candidates.sort((x, y) => y.score - x.score);
  const seen = new Set();
  const titleCandidates = [];
  let title = '', titleConfidence = 0;
  for (const c of candidates) {
    const t = isProduct ? cleanLine(c.text) : tidyTitle(c.text);
    const key = fold(t);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    titleCandidates.push(t.slice(0, 140));
    if (!title && !c.meta) { title = t.slice(0, 140); titleConfidence = Math.min(...c.lines.map(i => rawLines.find(l => l.index === i).confidence)); }
    if (titleCandidates.length >= 8) break;
  }

  // Auteur probable sur une couverture : ligne « Prénom Nom » qui n'est pas le titre.
  if (!creator && bestType === 'book') {
    const titleKey = fold(title);
    const nameLine = rawLines.find(l => {
      const t = cleanLine(l.text);
      const words = t.split(' ');
      return words.length >= 2 && words.length <= 4 && fold(t) !== titleKey && !titleKey.includes(fold(t)) &&
        words.every(w => /^\p{Lu}[\p{L}'’.-]*$/u.test(w)) && l.confidence >= 55 &&
        !Object.values(TYPE_RULES.book).some(([re]) => re.test(fold(t)));
    });
    if (nameLine) creator = tidyName(nameLine.text);
  }

  return {
    title,
    titleConfidence, // fiabilité de lecture du titre, 0 à 100
    titleCandidates,
    isbn: findIsbn(fullText),
    type: bestType,
    category,
    categoryReasons,
    confidence,
    creator,
    price: isProduct ? price : '',
    domain,
    visibleUrl,
    textFound: rawLines.length > 0,
    fullText
  };
}
