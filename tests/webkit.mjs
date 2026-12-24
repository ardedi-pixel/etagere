// Contrôle sur WebKit, le moteur de Safari (Linux uniquement).
// Prérequis : apt-get install webkit2gtk-driver xvfb. Lancé par tests/gate.mjs s'ils sont présents.
import assert from 'assert/strict';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE || 'http://localhost:8123/';
// Propres à chaque exécution : deux contrôles peuvent tourner en même temps.
const SLOT = process.pid % 5000, PORT = 40000 + SLOT, SCREEN = `:${100 + SLOT}`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const env = { ...process.env, DISPLAY: SCREEN, WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1', WEBKIT_DISABLE_COMPOSITING_MODE: '1', LIBGL_ALWAYS_SOFTWARE: '1' };
const procs = [spawn('Xvfb', [SCREEN, '-screen', '0', '500x1000x24'], { stdio: 'ignore' })];
await wait(500);
procs.push(spawn('WebKitWebDriver', [`--port=${PORT}`], { stdio: 'ignore', env }));

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { procs.forEach(p => p.kill()); process.exit(1); });

let session;
async function call(method, url, body) {
  const res = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(60000) });
  const { value } = await res.json();
  if (value?.error) throw new Error(`${value.error} : ${value.message}`);
  return value;
}
const s = (method, url, body) => call(method, `/session/${session}${url}`, body);
const js = (script, ...args) => s('POST', '/execute/sync', { script, args });
const jsAsync = (script, ...args) => s('POST', '/execute/async', { script: `const done = arguments[arguments.length - 1]; (async () => { ${script} })().then(done, e => done('ERREUR ' + e));`, args });
const el = async css => Object.values(await s('POST', '/element', { using: 'css selector', value: css }))[0];
const click = async css => s('POST', `/element/${await el(css)}/click`, {});
const type = async (css, text) => s('POST', `/element/${await el(css)}/value`, { text });
const until = async (script, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(`return Boolean(${script})`)) return; await wait(100); } throw new Error(`délai dépassé : ${script}`); };

let failed = 0;
async function test(name, fn) {
  const t = Date.now();
  try { await fn(); console.log(`✔ WebKit : ${name} (${Date.now() - t} ms)`); }
  catch (e) { failed += 1; console.log(`✘ WebKit : ${name}\n   ${e.message.slice(0, 500)}`); }
}

try {
  for (let i = 0; ; i++) { try { await call('GET', '/status'); break; } catch (e) { if (i > 40) throw e; await wait(100); } }
  session = (await call('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } } })).sessionId;
  await s('POST', '/timeouts', { script: 50000 });
  await s('POST', '/window/rect', { width: 390, height: 844 });
  await s('POST', '/url', { url: BASE });

  await test('ajout, puis données conservées après rechargement', async () => {
    await until(`document.querySelector('.tab')`);
    await click('.tab[data-value="watchlist"]');
    await click('.tab-add');
    await type('#itemName', 'Dune');
    await click('#saveButton');
    await until(`document.querySelectorAll('.card').length === 1`);
    await s('POST', '/refresh', {});
    await until(`document.querySelectorAll('.card').length === 1`);
  });
  await test('import d’une capture : lecture, cadrage, enregistrement avec image', async () => {
    await click('.tab-add');
    await type('#captureInput', path.join(here, 'fixtures/film.png'));
    await until(`document.querySelector('#analysis.done')`, 50000);
    assert.equal(await js(`return document.getElementById('itemName').value`), 'Interstellar');
    assert.ok(await js(`return !document.getElementById('cropBox').hidden`), 'cadrage proposé');
    await click('#saveButton');
    await until(`[...document.querySelectorAll('.cover img')].some(i => i.naturalWidth > 0)`);
    await s('POST', '/refresh', {});
    await until(`[...document.querySelectorAll('.cover img')].some(i => i.naturalWidth > 0)`);
  });
  await test('cocher, puis changement de liste', async () => {
    await click('.check-btn');
    await until(`document.querySelectorAll('.card').length === 1`);
  });
  await test('sauvegarde : contenu complet et relisible', async () => {
    await js(`window.__file = null; const o = URL.createObjectURL; URL.createObjectURL = b => { if (b instanceof File) window.__file = b; return o.call(URL, b); }; HTMLAnchorElement.prototype.click = () => {};`);
    await click('.tab[data-value="home"]');
    await click('[data-act="openSettings"]');
    await until(`document.querySelector('#settingsSheet').open`);
    await click('[data-act="exportData"]');
    await until(`window.__file || document.querySelector('.sheet-message').textContent`);
    const out = JSON.parse(await jsAsync(`return await window.__file.text()`));
    assert.equal(out.items.length, 2);
    assert.ok(out.items.some(i => i.item.image?.data.startsWith('data:image/jpeg;base64,')));
    await click('#settingsSheet [data-act="closeSheet"]');
  });
  await test('service worker actif, app entière disponible sur l’appareil', async () => {
    const r = await jsAsync(`await navigator.serviceWorker.ready; const n = (await caches.keys()).find(k => k.startsWith('etagere-shell')); const c = await caches.open(n); const r = await c.match('./js/app.js'); return [navigator.serviceWorker.controller != null, (await c.keys()).length, (await r.text()).length > 1000];`);
    assert.equal(r[0], true); assert.ok(r[1] >= 28, `${r[1]} fichiers`); assert.equal(r[2], true);
  });
  await test('fiche et réglages : ouverture, polices et couleurs chargées', async () => {
    await click('.tab[data-value="search"]'); await click('.row .card-main');
    await until(`document.querySelector('#detailSheet').open`); await wait(400);
    assert.ok(await js(`return document.fonts.check('20px Bricolage')`), 'police des titres');
    assert.ok(await js(`const r = document.querySelector('#detailSheet').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.width <= innerWidth`), 'fiche dans l’écran');
    if (process.env.SHOT) (await import('fs')).writeFileSync(process.env.SHOT.replace('.png', '-fiche.png'), Buffer.from(await s('GET', '/screenshot'), 'base64'));
    await click('#detailSheet [data-act="closeSheet"]');
  });
  await test('aucun débordement horizontal', async () => {
    assert.ok(await js(`return document.documentElement.scrollWidth <= innerWidth`));
  });
  if (process.env.SHOT) (await import('fs')).writeFileSync(process.env.SHOT, Buffer.from(await s('GET', '/screenshot'), 'base64'));
} catch (e) { failed += 1; console.log('✘ WebKit : démarrage', e.message); }
finally {
  if (session) await s('DELETE', '').catch(() => {});
  procs.reverse().forEach(p => p.kill());
}
console.log(failed ? `${failed} échec(s)` : 'tout est bon');
process.exit(failed ? 1 : 0);
