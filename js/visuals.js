// Étagère — décor : couvertures illustrées générées, illustrations, relief 3D.
// Tout est dessiné localement (aucune image externe).

const esc = (v = '') => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = seed || 1;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Teintes de départ par univers, puis variation selon le titre.
const BASE_HUE = {
  film: 345, series: 265, wishlist: 28,
  philosophie: 205, 'science-fiction': 225, manga: 350, roman: 18,
  histoire: 38, 'developpement-personnel': 150, 'autre-livre': 180
};

export function palette(item) {
  const key = item.type === 'book' ? (item.category || 'autre-livre') : item.type;
  const h = hash(`${item.name}|${item.id || ''}`);
  const hue = ((BASE_HUE[key] ?? 200) + (h % 70) - 35 + 360) % 360;
  const hue2 = (hue + 35 + (h >> 8) % 50) % 360;
  return {
    hue, hue2, seed: h,
    a: `hsl(${hue} 78% 60%)`,
    b: `hsl(${hue2} 62% 24%)`,
    c: `hsl(${(hue + 180) % 360} 90% 72%)`,
    bg: `linear-gradient(155deg, hsl(${hue} 80% 62%) 0%, hsl(${(hue + hue2) / 2} 66% 40%) 48%, hsl(${hue2} 60% 16%) 100%)`
  };
}

function motif(item, p) {
  const r = rng(p.seed);
  const W = 200, H = 300;
  const white = o => `fill="rgba(255,255,255,${o})"`;
  const dark = o => `fill="rgba(8,6,20,${o})"`;
  const kind = item.type === 'book' ? (item.category || 'autre-livre') : item.type;
  let s = '';
  switch (kind) {
    case 'film': {
      const cx = 60 + r() * 80;
      s += `<circle cx="${cx}" cy="105" r="62" ${white(.22)}/><circle cx="${cx}" cy="105" r="40" ${white(.22)}/>`;
      for (let i = 0; i < 5; i++) s += `<rect x="0" y="${118 + i * 9}" width="200" height="${3 + i}" ${dark(.35)}/>`;
      s += `<path d="M0 190 L${40 + r() * 30} 140 L${90 + r() * 20} 175 L${130 + r() * 30} 130 L200 185 V300 H0Z" ${dark(.45)}/>`;
      s += `<path d="M0 225 L60 185 L120 215 L200 175 V300 H0Z" ${dark(.55)}/>`;
      break;
    }
    case 'series': {
      for (let i = 0; i < 7; i++) {
        const y = -60 + i * 52;
        s += `<rect x="-50" y="${y}" width="320" height="${18 + r() * 18}" transform="rotate(-24 100 150)" ${i % 2 ? white(.12) : dark(.22)}/>`;
      }
      s += `<rect x="38" y="70" width="124" height="88" rx="12" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="4"/>`;
      s += `<path d="M90 96 L118 114 L90 132Z" ${white(.75)}/><rect x="78" y="166" width="44" height="5" rx="2.5" ${white(.5)}/>`;
      break;
    }
    case 'science-fiction': {
      for (let i = 0; i < 40; i++) s += `<circle cx="${r() * W}" cy="${r() * H * .7}" r="${r() * 1.6 + .3}" ${white(.4 + r() * .5)}/>`;
      const cx = 70 + r() * 60;
      s += `<circle cx="${cx}" cy="120" r="46" ${white(.28)}/><circle cx="${cx - 12}" cy="108" r="46" ${dark(.18)}/>`;
      s += `<ellipse cx="${cx}" cy="120" rx="82" ry="17" fill="none" stroke="rgba(255,255,255,.6)" stroke-width="3" transform="rotate(-16 ${cx} 120)"/>`;
      break;
    }
    case 'manga': {
      const cx = 100, cy = 120;
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2 + r() * .08, a2 = a + .035;
        s += `<path d="M${cx + Math.cos(a) * 30} ${cy + Math.sin(a) * 30} L${cx + Math.cos(a) * 260} ${cy + Math.sin(a) * 260} L${cx + Math.cos(a2) * 260} ${cy + Math.sin(a2) * 260}Z" ${i % 2 ? white(.18) : dark(.18)}/>`;
      }
      for (let y = 0; y < 6; y++) for (let x = 0; x < 9; x++) s += `<circle cx="${x * 24 + (y % 2) * 12}" cy="${240 + y * 12}" r="${2 + y * .7}" ${dark(.35)}/>`;
      break;
    }
    case 'philosophie': {
      s += `<circle cx="100" cy="110" r="64" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="2"/>`;
      s += `<circle cx="100" cy="110" r="44" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="2"/>`;
      s += `<rect x="58" y="60" width="84" height="10" rx="2" ${white(.55)}/>`;
      for (let i = 0; i < 4; i++) s += `<rect x="${64 + i * 20}" y="72" width="11" height="76" ${white(.4)}/>`;
      s += `<rect x="54" y="150" width="92" height="12" rx="2" ${white(.55)}/>`;
      break;
    }
    case 'roman': {
      s += `<circle cx="${130 + r() * 30}" cy="70" r="26" ${white(.55)}/>`;
      for (let i = 0; i < 6; i++) {
        const y = 140 + i * 20, a = 8 + r() * 10;
        s += `<path d="M-10 ${y} Q 50 ${y - a} 100 ${y} T 210 ${y} V300 H-10Z" ${dark(.13 + i * .03)}/>`;
      }
      break;
    }
    case 'histoire': {
      for (let i = 0; i < 4; i++) {
        const x = 12 + i * 46;
        s += `<path d="M${x} 210 V120 A21 21 0 0 1 ${x + 42} 120 V210Z" ${i % 2 ? white(.22) : white(.32)}/>`;
      }
      s += `<rect x="0" y="206" width="200" height="12" ${white(.45)}/><rect x="6" y="94" width="188" height="6" ${white(.4)}/>`;
      break;
    }
    case 'developpement-personnel': {
      s += `<circle cx="150" cy="70" r="24" ${white(.55)}/>`;
      s += `<path d="M0 250 L70 130 L105 180 L140 110 L200 210 V300 H0Z" ${dark(.35)}/>`;
      s += `<path d="M140 110 L140 74 L166 84 L140 94" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="3" stroke-linejoin="round"/>`;
      for (let i = 0; i < 5; i++) s += `<rect x="${20 + i * 22}" y="${260 - i * 14}" width="22" height="${40 + i * 14}" ${white(.12 + i * .05)}/>`;
      break;
    }
    case 'wishlist': {
      s += `<rect x="52" y="112" width="96" height="78" rx="6" ${white(.32)}/><rect x="44" y="94" width="112" height="24" rx="5" ${white(.5)}/>`;
      s += `<rect x="92" y="94" width="16" height="96" ${dark(.25)}/>`;
      s += `<path d="M100 94 C 80 60, 58 78, 78 94 M100 94 C 120 60, 142 78, 122 94" fill="none" stroke="rgba(255,255,255,.8)" stroke-width="5" stroke-linecap="round"/>`;
      for (let i = 0; i < 12; i++) s += `<path d="M${r() * W} ${r() * 80 + 10} l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3Z" ${white(.3 + r() * .5)} transform="scale(${.5 + r() * .5})"/>`;
      break;
    }
    default: {
      for (let i = 0; i < 9; i++) {
        const x = r() * W, y = r() * H * .75, rad = 10 + r() * 40;
        s += r() > .5 ? `<circle cx="${x}" cy="${y}" r="${rad}" ${r() > .5 ? white(.2) : dark(.2)}/>` : `<rect x="${x}" y="${y}" width="${rad}" height="${rad}" transform="rotate(${r() * 90} ${x} ${y})" ${r() > .5 ? white(.18) : dark(.2)}/>`;
      }
    }
  }
  return `<svg class="art-motif" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s}</svg>`;
}

/** Couverture illustrée pour une fiche sans image (affiche générée, pas une vraie jaquette). */
export function artCover(item, { withText = true } = {}) {
  const p = palette(item);
  return `<span class="art" style="background:${p.bg}">${motif(item, p)}<span class="art-shine"></span>${withText ? `<span class="placeholder-text"><span>${esc(item.name)}</span>${item.creator && item.type !== 'wishlist' ? `<small>${esc(item.creator)}</small>` : ''}</span>` : ''}</span>`;
}

// ---------------------------------------------------------------------------
// Illustrations 3D (projection oblique) pour les écrans vides
// ---------------------------------------------------------------------------
function box(x, y, w, h, d, color, { light = 14, shade = -18, ribbon = null, label = null } = {}) {
  const dx = d * .7, dy = -d * .5;
  const top = `M${x} ${y} l${dx} ${dy} h${w} l${-dx} ${-dy}Z`;
  const side = `M${x + w} ${y} l${dx} ${dy} v${h} l${-dx} ${-dy}Z`;
  let out = `<path d="${top}" fill="hsl(${color} ${70}% ${55 + light}%)"/>`
    + `<path d="${side}" fill="hsl(${color} ${60}% ${55 + shade}%)"/>`
    + `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="hsl(${color} 72% 55%)"/>`
    + `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#gloss)"/>`;
  if (ribbon) {
    out += `<rect x="${x + w / 2 - 4}" y="${y}" width="8" height="${h}" fill="${ribbon}"/>`
      + `<path d="M${x + w / 2 - 4} ${y} l${dx} ${dy} h8 l${-dx} ${-dy}Z" fill="${ribbon}" opacity=".85"/>`;
  }
  if (label) out += `<rect x="${x + 4}" y="${y + h * .18}" width="${w - 8}" height="3" rx="1.5" fill="rgba(255,255,255,.55)"/><rect x="${x + 4}" y="${y + h * .18 + 7}" width="${(w - 8) * .6}" height="3" rx="1.5" fill="rgba(255,255,255,.35)"/>`;
  return out;
}

const DEFS = `<defs>
  <linearGradient id="gloss" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
  <radialGradient id="floor" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
</defs>`;

export function illustration(kind) {
  let s = DEFS + `<ellipse cx="160" cy="206" rx="140" ry="16" fill="url(#floor)"/>`;
  if (kind === 'wishlist') {
    s += `<g class="float-a">${box(52, 120, 84, 74, 46, 340, { ribbon: '#ffe27a' })}<path d="M94 97 c-16 -26 -40 -10 -18 2 M110 97 c 16 -26 40 -10 18 2" fill="none" stroke="#ffe27a" stroke-width="5" stroke-linecap="round" transform="translate(-4 0)"/></g>`;
    s += `<g class="float-b">${box(160, 140, 62, 54, 36, 265, { ribbon: '#d9ef80' })}</g>`;
    s += `<g class="float-c">${box(222, 88, 50, 40, 30, 190, { ribbon: '#ff9fbf' })}</g>`;
    s += `<g class="float-b"><path d="M250 150 h44 l6 46 h-56Z" fill="hsl(28 85% 58%)"/><path d="M294 150 l14 -8 l4 46 l-12 8Z" fill="hsl(28 70% 40%)"/><path d="M260 150 v-10 a12 12 0 0 1 24 0 v10" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="3"/></g>`;
  } else {
    // étagère
    s += `<path d="M24 196 l22 -16 h256 l-22 16Z" fill="#3b3550"/><rect x="24" y="196" width="256" height="12" fill="#29243a"/><path d="M280 196 l22 -16 v12 l-22 16Z" fill="#1d1a2b"/>`;
    const heights = [92, 112, 84, 104, 90];
    const hues = [74, 265, 18, 160, 345];
    let x = 44;
    heights.forEach((h, i) => { const w = [22, 26, 20, 24, 18][i]; s += `<g>${box(x, 196 - h, w, h, 30, hues[i], { label: true })}</g>`; x += w + 2; });
    s += `<g transform="rotate(14 190 196)">${box(176, 112, 22, 84, 30, 205, { label: true })}</g>`;
    // écran + clap
    s += `<g class="float-a">${box(210, 98, 76, 52, 22, 250)}<rect x="215" y="103" width="66" height="42" rx="3" fill="#0f0d1c"/><path d="M242 113 l16 11 l-16 11Z" fill="#d9ef80"/></g>`;
    s += `<g class="float-c"><circle cx="70" cy="50" r="5" fill="#d9ef80"/><circle cx="262" cy="44" r="3.5" fill="#ff9fbf"/><circle cx="196" cy="30" r="2.5" fill="#8fd3ff"/></g>`;
  }
  return `<svg class="illus" viewBox="0 0 320 230" aria-hidden="true">${s}</svg>`;
}

// ---------------------------------------------------------------------------
// Inclinaison 3D des cartes (souris : suit le pointeur ; tactile : au toucher)
// ---------------------------------------------------------------------------
export function enableTilt(root, selector) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let active = null;
  const set = (el, e) => {
    const r = el.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    el.style.setProperty('--ry', `${(px - .5) * 22}deg`);
    el.style.setProperty('--rx', `${(.5 - py) * 18}deg`);
    el.style.setProperty('--gx', `${px * 100}%`);
    el.style.setProperty('--gy', `${py * 100}%`);
    el.classList.add('tilting');
  };
  const reset = el => {
    if (!el) return;
    el.style.removeProperty('--ry'); el.style.removeProperty('--rx');
    el.style.removeProperty('--gx'); el.style.removeProperty('--gy');
    el.classList.remove('tilting');
  };
  root.addEventListener('pointermove', e => {
    if (reduce.matches || e.pointerType === 'touch') return;
    const el = e.target.closest(selector);
    if (active && active !== el) reset(active);
    active = el;
    if (el) set(el, e);
  });
  root.addEventListener('pointerleave', () => { reset(active); active = null; });
  root.addEventListener('pointerdown', e => {
    if (reduce.matches || e.pointerType !== 'touch') return;
    const el = e.target.closest(selector);
    if (el) { active = el; set(el, e); }
  });
  const end = e => { if (e.pointerType === 'touch') { reset(active); active = null; } };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
}

// ---------------------------------------------------------------------------
// Carrousel 3D (coverflow)
// ---------------------------------------------------------------------------
export function coverflow(scroller, { onCenter } = {}) {
  let frame = 0, centered = null;
  const update = () => {
    frame = 0;
    const items = scroller.children;
    if (!items.length) return;
    const box = scroller.getBoundingClientRect();
    const mid = box.left + box.width / 2;
    let best = null, bestD = Infinity;
    for (const el of items) {
      const r = el.getBoundingClientRect();
      const d = (r.left + r.width / 2 - mid) / r.width;
      const a = Math.min(Math.abs(d), 3);
      const sign = Math.sign(d);
      const rot = -sign * Math.min(a * 48, 58);
      const z = -a * 120;
      const shift = -sign * Math.max(0, a - 1) * r.width * .28;
      el.style.transform = `perspective(900px) translateX(${shift}px) translateZ(${z}px) rotateY(${rot}deg)`;
      el.style.zIndex = String(100 - Math.round(a * 10));
      el.style.opacity = String(Math.max(0, 1 - Math.max(0, a - 1.6) * .7));
      el.classList.toggle('is-center', a < .5);
      if (a < bestD) { bestD = a; best = el; }
    }
    if (best && best !== centered) { centered = best; onCenter?.(best); }
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
  scroller.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  scroller.addEventListener('click', e => {
    const el = e.target.closest('.flow-item');
    if (el && !el.classList.contains('is-center')) {
      e.preventDefault(); e.stopPropagation();
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, true);
  return { refresh() { centered = null; update(); } };
}
