// Contrôle qualité : tout doit passer avant de publier, puis après publication.
//   node tests/gate.mjs          le dossier de travail (à lancer avant chaque publication)
//   node tests/gate.mjs --live   l'adresse publiée (à lancer après)
// Un seul échec = code de sortie 1 = la version n'est pas terminée.
import fs from 'fs';
import http from 'http';
import path from 'path';
import { execFileSync, spawn } from 'child_process';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = 'https://ardedi-pixel.github.io/etagere/';
const live = process.argv.includes('--live');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const results = [];
const report = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? `\n${detail}` : ''}`); };
const check = async (name, fn) => { try { const d = await fn(); report(name, !d, d); } catch (e) { report(name, false, e.message); } };

const run = (name, file, env = {}) => new Promise(resolve => {
  let out = '';
  const p = spawn(process.execPath, [path.join('tests', file)], { cwd: root, env: { ...process.env, NODE_PATH: process.env.NODE_PATH || execFileSync('npm', ['root', '-g']).toString().trim(), ...env } });
  const timer = setTimeout(() => p.kill(), 170_000);
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => { clearTimeout(timer); const last = out.trim().split('\n').pop(); report(`${name}${code ? '' : ` (${last})`}`, code === 0, code ? out.split('\n').filter(l => !l.startsWith('✔')).join('\n') : ''); resolve(); });
});

const js = fs.readdirSync(path.join(root, 'js')).map(f => `js/${f}`);
const shell = [...read('service-worker.js').matchAll(/'\.\/([^']+\.\w+)'/g)].map(m => m[1]);

await check('code valide', () => { for (const f of [...js, 'service-worker.js']) execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'pipe' }); });
await check('numéro de version identique partout', () => {
  const [a, b] = [/VERSION = '([^']+)/.exec(read('service-worker.js'))[1], /APP_VERSION = '([^']+)/.exec(read('js/app.js'))[1]];
  return a === b && JSON.parse(read('version.json')).v === a ? '' : `service-worker ${a}, app ${b}, version.json ${read('version.json')}`;
});
await check('tous les fichiers de l’app disponibles hors ligne', () => ['index.html', 'styles.css', ...js].filter(f => !shell.includes(f)).concat(shell.filter(f => !fs.existsSync(path.join(root, f)))).join(', '));
// Seules sorties possibles : ces catalogues, uniquement depuis js/lookup.js (texte recherché, après accord de l'utilisateur).
const CATALOGUES = ['api.tvmaze.com', 'static.tvmaze.com', 'openlibrary.org', 'covers.openlibrary.org', 'archive.org', '*.us.archive.org', 'fr.wikipedia.org', 'en.wikipedia.org', 'upload.wikimedia.org'];
await check('confidentialité : aucune adresse externe hors catalogues autorisés', () => {
  const csp = read('index.html').match(/Content-Security-Policy" content="([^"]+)/)?.[1] || '';
  const rules = Object.fromEntries(csp.split(';').map(r => r.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  const hosts = (rules['connect-src'] || []).filter(v => v.startsWith('http')).map(v => v.replace('https://', '')).sort();
  if (!rules['default-src']?.includes("'self'") || hosts.join() !== [...CATALOGUES].sort().join()) return `protection modifiée : ${csp}`;
  if (Object.entries(rules).some(([k, v]) => k !== 'connect-src' && v.some(x => /http|\*/.test(x)))) return `protection affaiblie : ${csp}`;
  const post = ['js/lookup.js'].filter(f => /method|body|FormData|putAll|getImage|items\(/.test(read(f)));
  if (post.length) return 'js/lookup.js ne doit envoyer que le texte recherché';
  return ['index.html', 'styles.css', 'service-worker.js', ...js].flatMap(f => [...read(f).replace(/connect-src [^;]+/, '').matchAll(/https?:\/\/[a-z0-9$][\w.${}-]+\.\w+/gi)].map(m => m[0])
    .filter(u => !['http://www.w3.org', 'https://site.com'].includes(u) && !(f === 'js/lookup.js' && [...CATALOGUES, '${lang}.wikipedia.org'].includes(u.replace('https://', '')))).map(u => `${f} : ${u}`)).join('\n');
});

let base = LIVE, server;
if (live) {
  await check('fichiers en ligne identiques à ceux testés', async () => {
    const diff = await Promise.all(shell.map(async f => { const r = await fetch(`${LIVE}${f}?t=${Date.now()}`); return r.ok && Buffer.from(await r.arrayBuffer()).equals(fs.readFileSync(path.join(root, f))) ? '' : f; }));
    return diff.filter(Boolean).join(', ');
  });
} else {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
  server = http.createServer((req, res) => {
    const file = path.join(root, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/\/$/, '/index.html'));
    fs.readFile(file, (err, body) => { res.writeHead(err ? 404 : 200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(body); });
  }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://localhost:${server.address().port}/`;
}

const webkit = ['/usr/bin/WebKitWebDriver', '/usr/bin/Xvfb'].every(f => fs.existsSync(f));
await Promise.all([
  run('lecture des captures', 'recognize.test.mjs'),
  run('données et sauvegardes', 'data.test.mjs'),
  run('parcours complets, iPhone simulé (Chromium)', 'e2e.mjs', { BASE: base }),
  webkit && run('moteur de Safari (WebKit)', 'webkit.mjs', { BASE: base })
]);
if (!webkit) console.log('– moteur de Safari non testé : apt-get install webkit2gtk-driver xvfb');
server?.close();

const failed = results.filter(ok => !ok).length;
console.log(failed ? `\nREFUSÉ : ${failed} contrôle(s) en échec` : `\nACCEPTÉ : ${results.length} contrôles${live ? ' en ligne' : ''}${webkit ? '' : ' (sans WebKit)'}`);
process.exit(failed ? 1 : 0);
