// Fichier de sauvegarde : écriture, lecture, fusion. Sans affichage ni stockage.
import { arrayBufferToDataUrl, dataUrlToImage } from './images.js';
import { sanitizeItem } from './model.js';

const APP = 'etagere-personnelle', FORMAT = 2;

export async function buildBackup(items) {
  const now = new Date();
  // Écrit fiche par fiche : pas de texte géant en mémoire.
  const parts = [`{"app":"${APP}","version":${FORMAT},"exportedAt":"${now.toISOString()}","count":${items.length},"items":[`];
  for (const [i, { image, imageBlob, legacyBlob, ...rest }] of items.entries()) {
    let data = image?.data, type = image?.type || 'image/jpeg';
    const blob = imageBlob || legacyBlob; // image du prototype pas encore convertie
    if (!data && blob instanceof Blob) { data = await blob.arrayBuffer(); type = blob.type || type; }
    parts.push((i ? ',' : '') + JSON.stringify({ ...rest, image: data ? { type, data: arrayBufferToDataUrl(data, type) } : null }));
  }
  parts.push(']}');
  return { count: items.length, file: new File(parts, `etagere-sauvegarde-${now.toISOString().slice(0, 10)}.json`, { type: 'application/json' }) };
}

// Compare une sauvegarde aux fiches présentes. La version la plus récente de chaque fiche l'emporte.
export function readBackup(json, existingItems) {
  let data;
  try { data = JSON.parse(json); } catch { throw new Error('Ce fichier n’est pas une sauvegarde lisible.'); }
  if (data?.app !== APP || !Array.isArray(data.items)) throw new Error('Ce fichier n’est pas une sauvegarde d’Étagère.');
  if (data.version > FORMAT) throw new Error('Cette sauvegarde vient d’une version plus récente. Mets d’abord l’app à jour.');
  const existing = new Map(existingItems.map(i => [i.id, i]));
  const result = { changes: [], added: 0, updated: 0, invalid: 0 };
  for (const raw of data.items) {
    try {
      // v2 : image = { type, data: dataURL } ; v1 (prototype) : imageBlob = dataURL
      const dataUrl = [raw.image?.data, raw.imageBlob].find(v => typeof v === 'string');
      const item = sanitizeItem({ ...raw, image: null });
      if (!item) { result.invalid += 1; continue; }
      item.image = dataUrl ? dataUrlToImage(dataUrl) : null;
      const current = existing.get(item.id);
      if (current && (current.updatedAt || 0) >= item.updatedAt) continue;
      result[current ? 'updated' : 'added'] += 1;
      result.changes.push(item);
    } catch { result.invalid += 1; }
  }
  return result;
}
