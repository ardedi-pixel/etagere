// Propose un recadrage pour une capture d'écran : cherche le grand bloc d'image
// (affiche, couverture, photo) posé sur un fond uni. Fonction pure, sur l'appareil.
// Ce n'est pas une reconnaissance : dans le doute, renvoie null (image entière).

const TOLERANCE = 9; // écart de couleur avec le fond

/** @param {{data:Uint8ClampedArray,width:number,height:number}} image */
export function suggestCrop({ data, width: W, height: H }) {
  if (H / W < 1.5) return null; // pas une capture de téléphone

  // Fond = couleur la plus fréquente.
  const counts = new Map();
  for (let i = 0; i < W * H; i++) {
    const k = (data[i * 4] >> 3) << 10 | (data[i * 4 + 1] >> 3) << 5 | data[i * 4 + 2] >> 3;
    const c = counts.get(k);
    if (c) c.n++; else counts.set(k, { n: 1, i });
  }
  let bg = null;
  for (const c of counts.values()) if (!bg || c.n > bg.n) bg = c;
  if (bg.n < W * H * 0.12) return null; // pas de fond uni
  const [r, g, b] = data.slice(bg.i * 4, bg.i * 4 + 3);

  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const d = Math.max(Math.abs(data[i * 4] - r), Math.abs(data[i * 4 + 1] - g), Math.abs(data[i * 4 + 2] - b));
    if (d > TOLERANCE) mask[i] = 1;
  }

  // Plus grand bloc d'un seul tenant, presque plein, de proportions plausibles.
  let best = null;
  const stack = [];
  for (let s = 0; s < W * H; s++) {
    if (mask[s] !== 1) continue;
    let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0;
    stack.push(s); mask[s] = 2;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i - x) / W;
      n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && mask[i - 1] === 1) { mask[i - 1] = 2; stack.push(i - 1); }
      if (x < W - 1 && mask[i + 1] === 1) { mask[i + 1] = 2; stack.push(i + 1); }
      if (y > 0 && mask[i - W] === 1) { mask[i - W] = 2; stack.push(i - W); }
      if (y < H - 1 && mask[i + W] === 1) { mask[i + W] = 2; stack.push(i + W); }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, area = w * h;
    const share = area / (W * H), ratio = w / h;
    if (w < W * 0.3 || share < 0.06 || share > 0.85 || ratio < 0.45 || ratio > 2 || n / area < 0.82) continue;
    if (!best || area > best.area) best = { area, x0, y0, w, h };
  }
  if (!best) return null;
  // Un pixel de marge en moins évite un liseré du fond.
  return { x: (best.x0 + 1) / W, y: (best.y0 + 1) / H, w: (best.w - 2) / W, h: (best.h - 2) / H };
}
