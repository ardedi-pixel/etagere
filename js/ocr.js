// Lecture de texte (OCR) 100 % locale avec Tesseract.js.
// Tous les fichiers (moteur, modèle de langue) sont servis par l'application
// elle-même : aucune image ni aucun texte ne quitte l'appareil.

import { drawToCanvas, OCR_MAX } from './images.js';
import { flattenTesseract } from './recognize.js';

const base = new URL('../vendor/tesseract/', import.meta.url).href;
let workerPromise = null;
let idleTimer = null;
let progressListener = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Tesseract) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src; s.onload = resolve;
    s.onerror = () => reject(new Error('Moteur de lecture introuvable dans l’application.'));
    document.head.appendChild(s);
  });
}

async function getWorker() {
  clearTimeout(idleTimer);
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadScript(base + 'tesseract.min.js');
      const worker = await window.Tesseract.createWorker(['fra', 'eng'], 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core',
        langPath: base + 'lang',
        workerBlobURL: false,
        gzip: true,
        cacheMethod: 'none',
        logger: m => progressListener?.(m)
      });
      // Segmentation automatique de la page (l'API utilise sinon « bloc unique »,
      // qui ignore les titres posés sur une image).
      await worker.setParameters({ tessedit_pageseg_mode: '3' });
      return worker;
    })().catch(error => { workerPromise = null; throw error; });
  }
  return workerPromise;
}

// Libère la mémoire (≈100 Mo) quand on n'en a plus besoin.
function scheduleRelease() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const p = workerPromise; workerPromise = null;
    try { (await p)?.terminate(); } catch {}
  }, 90_000);
}

/**
 * @param {HTMLImageElement} img
 * @param {(info:{status:string, progress:number}) => void} onProgress
 */
export async function readText(img, onProgress) {
  progressListener = m => onProgress?.({ status: m.status, progress: m.progress || 0 });
  try {
    const worker = await getWorker();
    // Tesseract lit mal les très grands caractères (titres d'affiches) :
    // une 2e lecture à petite échelle les rend « normaux ».
    const passes = [];
    let width = 0, height = 0;
    for (const maxSide of [OCR_MAX, OCR_SMALL]) {
      const canvas = drawToCanvas(img, null, maxSide);
      if (!width) { width = canvas.width; height = canvas.height; }
      const scale = width / canvas.width;
      if (passes.length && scale < 1.4) { canvas.width = canvas.height = 0; break; } // image déjà petite
      const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
      canvas.width = canvas.height = 0;
      passes.push(flattenTesseract(data).map(l => ({ ...l, bbox: scaleBox(l.bbox, scale), pass: passes.length })));
    }
    const lines = mergePasses(passes);
    return { lines, width, height, text: lines.map(l => l.text).join('\n') };
  } finally {
    progressListener = null;
    scheduleRelease();
  }
}

const OCR_SMALL = 800;
const scaleBox = (b, s) => ({ x0: b.x0 * s, y0: b.y0 * s, x1: b.x1 * s, y1: b.y1 * s });

function overlap(a, b) {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = ix * iy;
  const area = r => Math.max(1, (r.x1 - r.x0) * (r.y1 - r.y0));
  return inter / Math.min(area(a), area(b));
}

// Fusionne les lectures : une même zone lue deux fois garde la meilleure lecture.
export function mergePasses(passes) {
  const all = passes.flat().filter(l => l.text && l.text.trim());
  all.sort((a, b) => b.confidence - a.confidence);
  const kept = [];
  for (const line of all) {
    if (kept.some(k => overlap(k.bbox, line.bbox) > 0.5)) continue;
    kept.push(line);
  }
  return kept.sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
}

// Préchargement discret (fichiers déjà locaux) pour accélérer la 1re lecture.
export function warmUp() { getWorker().then(scheduleRelease).catch(() => {}); }
