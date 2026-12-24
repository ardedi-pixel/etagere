// Fichier de sauvegarde : écriture, contrôle d'intégrité, lecture, fusion. Sans affichage ni stockage.
import { arrayBufferToDataUrl, dataUrlToImage } from './images.js';
import { sanitizeItem } from './model.js';

const APP = 'etagere-personnelle', FORMAT = 3;

// Empreinte CRC-32 : repère une fiche abîmée ou tronquée dans le fichier.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
function checksum(string) {
  let c = -1;
  for (const byte of new TextEncoder().encode(string)) c = TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  return ((c ^ -1) >>> 0).toString(16);
}

/** @param {(id: string) => Promise<{data: ArrayBuffer, type: string}|undefined>} getImage */
export async function buildBackup(items, getImage, label = '') {
  const now = new Date();
  // Écrit fiche par fiche : jamais toutes les images en mémoire.
  const parts = [`{"app":"${APP}","version":${FORMAT},"exportedAt":"${now.toISOString()}","count":${items.length},"items":[`];
  let first = true;
  for (const { image, imageBlob, ...rest } of items) {
    let stored = image?.data ? image : rest.img ? await getImage(rest.id) : null;
    if (!stored && imageBlob instanceof Blob) stored = { data: await imageBlob.arrayBuffer(), type: imageBlob.type }; // prototype
    const type = stored?.type || 'image/jpeg';
    const record = JSON.stringify({ ...rest, image: stored ? { type, data: arrayBufferToDataUrl(stored.data, type) } : null });
    // new Blob : le texte quitte la mémoire vive dès qu'il est écrit.
    parts.push(new Blob([`${first ? '' : ','}{"sum":"${checksum(record)}","item":${record}}`]));
    first = false;
  }
  parts.push(']}');
  const name = `etagere-${label ? `${label}-` : 'sauvegarde-'}${now.toISOString().slice(0, 10)}.json`;
  return { count: items.length, file: new File(parts, name, { type: 'application/json' }) };
}

// Compare une sauvegarde aux fiches présentes, sans rien écrire. La version la plus récente de chaque fiche l'emporte.
export function readBackup(json, existingItems) {
  let data;
  try { data = JSON.parse(json); } catch { throw new Error('Ce fichier est incomplet ou n’est pas une sauvegarde.'); }
  if (data?.app !== APP || !Array.isArray(data.items)) throw new Error('Ce fichier n’est pas une sauvegarde d’Étagère.');
  if (data.version > FORMAT) throw new Error('Cette sauvegarde vient d’une version plus récente. Mets d’abord l’app à jour.');
  const existing = new Map(existingItems.map(i => [i.id, i]));
  const result = { changes: [], added: 0, updated: 0, invalid: 0 };
  for (const entry of data.items) {
    try {
      const raw = data.version >= 3 ? entry.item : entry;
      if (data.version >= 3 && checksum(JSON.stringify(raw)) !== entry.sum) { result.invalid += 1; continue; }
      const item = sanitizeItem({ ...raw, img: 0 });
      if (!item) { result.invalid += 1; continue; }
      // v2 et v3 : image = { type, data: dataURL } ; v1 (prototype) : imageBlob = dataURL
      const dataUrl = [raw.image?.data, raw.imageBlob].find(v => typeof v === 'string');
      const image = dataUrl ? dataUrlToImage(dataUrl) : null;
      if (image) item.img = item.updatedAt;
      const current = existing.get(item.id);
      // Une fiche à la corbeille est reprise ; sinon, la plus récente gagne.
      if (current && !current.deletedAt && current.updatedAt >= item.updatedAt) continue;
      result[current && !current.deletedAt ? 'updated' : 'added'] += 1;
      result.changes.push({ item, image });
    } catch { result.invalid += 1; }
  }
  return result;
}
