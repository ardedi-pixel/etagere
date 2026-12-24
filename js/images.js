// Traitement d'image local : décodage, recadrage, compression.
// Les images sont stockées en ArrayBuffer (format le plus sûr dans IndexedDB sur iOS).

export const ILLUSTRATION_MAX = 1000; // px, plus grand côté
export const OCR_MAX = 1800;

export function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 0); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible (format non pris en charge ?)')); };
    img.src = url;
  });
}

const fullCrop = { x: 0, y: 0, w: 1, h: 1 };

export function drawToCanvas(img, crop = fullCrop, maxSide = ILLUSTRATION_MAX, background = null) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const c = normalizeCrop(crop);
  const sx = Math.round(c.x * iw), sy = Math.round(c.y * ih);
  const sw = Math.max(1, Math.round(c.w * iw)), sh = Math.max(1, Math.round(c.h * ih));
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d');
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function normalizeCrop(crop) {
  if (!crop) return { ...fullCrop };
  const x = clamp(crop.x, 0, 1), y = clamp(crop.y, 0, 1);
  return { x, y, w: clamp(crop.w, 0.02, 1 - x), h: clamp(crop.h, 0.02, 1 - y) };
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('Compression de l’image impossible')), type, quality);
  });
}

// Image d'illustration compressée, prête à être enregistrée.
export async function makeIllustration(img, crop) {
  const canvas = drawToCanvas(img, crop, ILLUSTRATION_MAX, '#ffffff');
  const blob = await canvasToBlob(canvas, 'image/jpeg', 0.84);
  const data = await blob.arrayBuffer();
  const { width: w, height: h } = canvas;
  canvas.width = canvas.height = 0; // libère la mémoire (iOS)
  return { data, type: 'image/jpeg', w, h };
}

export const imageToBlob = image => (image?.data ? new Blob([image.data], { type: image.type || 'image/jpeg' }) : null);

export function arrayBufferToDataUrl(buffer, type = 'image/jpeg') {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return `data:${type};base64,${btoa(binary)}`;
}

export function dataUrlToImage(dataUrl) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl || '');
  if (!m || !m[2]) return null;
  const type = m[1] || 'image/jpeg';
  if (!type.startsWith('image/')) return null;
  const binary = atob(m[3]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { data: bytes.buffer, type };
}
