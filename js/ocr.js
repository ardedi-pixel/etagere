// Lecture de texte (OCR) 100 % locale avec Tesseract.js.
// Tous les fichiers (moteur, modèle de langue) sont servis par l'application
// elle-même : aucune image ni aucun texte ne quitte l'appareil.

import { drawToCanvas, OCR_MAX } from './images.js';
import { flattenTesseract } from './recognize.js';

const base = new URL('../vendor/tesseract/', import.meta.url).href;
let workerPromise = null;
let idleTimer = null;
let progressListener = null;
let reading = 0;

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
  if (reading) return;
  idleTimer = setTimeout(async () => {
    const p = workerPromise; workerPromise = null;
    try { (await p)?.terminate(); } catch {}
  }, 90_000);
}

// iOS peut couper le moteur en arrière-plan sans prévenir : la lecture ne finirait jamais.
// Sans aucun signe de vie, on repart d'un moteur neuf, une seule fois.
// (Compté en secondes d'activité : le temps passé en arrière-plan n'est pas retenu.)
const SILENCE = { reading: 30, loading: 45 };
class Stalled extends Error {}
function watched(work, onProgress) {
  return new Promise((resolve, reject) => {
    let idle = 0, limit = SILENCE.loading;
    const timer = setInterval(() => {
      if (++idle < limit) return;
      const dead = workerPromise; workerPromise = null;
      dead?.then(w => w.terminate()).catch(() => {});
      finish(reject)(new Stalled('le moteur ne répond pas'));
    }, 1000);
    const finish = fn => value => { clearInterval(timer); fn(value); };
    progressListener = m => {
      idle = 0; limit = m.status === 'recognizing text' ? SILENCE.reading : SILENCE.loading;
      onProgress?.({ status: m.status, progress: m.progress || 0 });
    };
    work().then(finish(resolve), finish(reject));
  });
}

/**
 * @param {HTMLImageElement} img
 * @param {(info:{status:string, progress:number}) => void} onProgress
 */
export async function readText(img, onProgress) {
  reading += 1;
  try {
    try { return await watched(() => readPasses(img), onProgress); }
    catch (error) {
      if (!(error instanceof Stalled)) throw error;
      return await watched(() => readPasses(img), onProgress);
    }
  } finally {
    reading -= 1;
    progressListener = null;
    scheduleRelease();
  }
}

async function readPasses(img) {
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
    passes.push(await readCanvas(worker, canvas, scale, passes.length));
  }
  // Aucun grand texte lu avec certitude : titre sans doute peu contrasté (rouge sur rouge sombre…).
  // Une dernière lecture, contraste renforcé.
  const sure = passes.flat().filter(l => l.confidence >= 70 && l.text.trim().length > 2).map(l => l.bbox.y1 - l.bbox.y0);
  if (Math.max(0, ...sure) < height * .025) {
    const canvas = drawToCanvas(img, null, OCR_SMALL);
    boostContrast(canvas);
    passes.push(await readCanvas(worker, canvas, width / canvas.width, passes.length));
  }
  const lines = mergePasses(passes);
  return { lines, width, height, text: lines.map(l => l.text).join('\n') };
}

async function readCanvas(worker, canvas, scale, pass) {
  const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
  canvas.width = canvas.height = 0;
  return flattenTesseract(data).map(l => ({ ...l, bbox: scaleBox(l.bbox, scale), pass }));
}

// Gris = composante la plus claire du pixel, étirée bande par bande : fait ressortir un titre de la couleur du fond.
function boostContrast(canvas) {
  const ctx = canvas.getContext('2d'), { width, height } = canvas, BAND = 80;
  for (let top = 0; top < height; top += BAND) {
    const image = ctx.getImageData(0, top, width, Math.min(BAND, height - top)), d = image.data, counts = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) counts[d[i] = Math.max(d[i], d[i + 1], d[i + 2])] += 1;
    const cut = d.length / 4 * .02;
    let low = 0, high = 255;
    for (let n = 0; low < 255 && (n += counts[low]) < cut; low++);
    for (let n = 0; high > 0 && (n += counts[high]) < cut; high--);
    const range = Math.max(24, high - low);
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - Math.min(255, Math.max(0, (d[i] - low) * 255 / range));
    ctx.putImageData(image, 0, top);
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
