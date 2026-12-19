// Application installable : version, liste des fichiers gardés hors connexion, manifest, chemins relatifs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';
import { VERSION } from '../../js/version.js';

const RACINE = fileURLToPath(new URL('../../', import.meta.url));
const lire = (chemin) => readFile(join(RACINE, chemin), 'utf8');
const existe = (chemin) => stat(join(RACINE, chemin)).then((s) => s.isFile(), () => false);

async function fichiersDe(dossier) {
  const liste = [];
  for (const e of await readdir(join(RACINE, dossier), { withFileTypes: true })) {
    const chemin = join(dossier, e.name);
    if (e.isDirectory()) liste.push(...await fichiersDe(chemin));
    else liste.push(relative(RACINE, join(RACINE, chemin)).split(sep).join('/'));
  }
  return liste;
}

async function lireServiceWorker() {
  const texte = await lire('sw.js');
  const version = texte.match(/const VERSION = '([^']+)';/);
  const bloc = texte.match(/const FICHIERS = \[([\s\S]*?)\];/);
  assert.ok(version && bloc, 'sw.js doit définir VERSION et FICHIERS');
  const sansCommentaires = bloc[1].replace(/\/\/.*$/gm, '');
  return { version: version[1], fichiers: [...sansCommentaires.matchAll(/'([^']+)'/g)].map((m) => m[1]) };
}

/** Largeur et hauteur d'une image PNG (en-tête IHDR). */
async function taillePng(chemin) {
  const octets = await readFile(join(RACINE, chemin));
  assert.equal(octets.toString('latin1', 1, 4), 'PNG', `${chemin} n'est pas une image PNG`);
  return `${octets.readUInt32BE(16)}x${octets.readUInt32BE(20)}`;
}

const estRelatif = (adresse) => !/^([a-z]+:|\/)/i.test(adresse);

test('la version du service worker est celle de l’app', async () => {
  const { version } = await lireServiceWorker();
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal(version, VERSION, 'augmenter VERSION dans sw.js ET dans js/version.js');
});

test('tous les fichiers de l’app sont gardés pour fonctionner sans connexion', async () => {
  const { fichiers } = await lireServiceWorker();
  assert.equal(new Set(fichiers).size, fichiers.length, 'fichier en double dans FICHIERS');
  for (const f of fichiers) {
    assert.ok(estRelatif(f), `chemin non relatif dans sw.js : ${f}`);
    if (f !== './') assert.ok(await existe(f), `fichier introuvable : ${f}`);
  }
  const attendus = [
    'index.html', 'manifest.webmanifest', 'outils/sheet/surgilog-modele.xlsx',
    ...await fichiersDe('js'), ...await fichiersDe('css'),
  ];
  // Icônes utilisées par la page et le manifest.
  const page = await lire('index.html');
  for (const m of page.matchAll(/(?:href|src)="([^"#]+)"/g)) attendus.push(m[1]);
  const manifest = JSON.parse(await lire('manifest.webmanifest'));
  for (const i of [...manifest.icons, ...manifest.shortcuts.flatMap((s) => s.icons || [])]) attendus.push(i.src);
  for (const f of attendus) assert.ok(fichiers.includes(f), `à ajouter à FICHIERS dans sw.js : ${f}`);
});

test('le manifest permet l’installation sur l’écran d’accueil', async () => {
  const m = JSON.parse(await lire('manifest.webmanifest'));
  assert.equal(m.short_name, 'SURGILOG');
  assert.equal(m.lang, 'fr');
  assert.equal(m.display, 'standalone');
  for (const cle of ['id', 'start_url', 'scope']) assert.equal(m[cle], './', `${cle} doit être relatif (./)`);
  for (const s of m.shortcuts) assert.ok(estRelatif(s.url), `raccourci non relatif : ${s.url}`);
  const tailles = new Set();
  for (const i of m.icons) {
    assert.ok(estRelatif(i.src), `icône non relative : ${i.src}`);
    assert.ok(await existe(i.src), `icône introuvable : ${i.src}`);
    if (i.type === 'image/png') {
      assert.equal(await taillePng(i.src), i.sizes, `taille annoncée fausse pour ${i.src}`);
      tailles.add(`${i.sizes} ${i.purpose}`);
    }
  }
  for (const t of ['192x192 any', '512x512 any', '512x512 maskable']) assert.ok(tailles.has(t), `icône manquante : ${t}`);
  assert.equal(await taillePng('icones/icone-apple-180.png'), '180x180');
});

test('la page n’utilise que des chemins relatifs et rien d’extérieur', async () => {
  const page = await lire('index.html');
  for (const m of page.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (m[1].startsWith('#')) continue;
    assert.ok(estRelatif(m[1]), `chemin non relatif dans index.html : ${m[1]}`);
  }
  const csp = page.match(/Content-Security-Policy" content="([^"]+)"/);
  assert.ok(csp, 'politique de sécurité absente');
  assert.match(csp[1], /default-src 'none'/);
  assert.match(csp[1], /connect-src 'self'/);
  assert.doesNotMatch(csp[1], /https?:|\*/, 'aucun site extérieur autorisé');
  const css = await lire('css/app.css');
  assert.doesNotMatch(css, /url\(\s*['"]?(https?:|\/\/)/, 'pas de ressource extérieure dans le CSS');
  assert.doesNotMatch(css, /@import/, 'pas de @import dans le CSS');
  const installation = await lire('js/installation.js');
  assert.match(installation, /register\('sw\.js'/, 'le service worker est enregistré avec un chemin relatif');
  assert.ok(await existe('.nojekyll'), '.nojekyll : GitHub Pages sert les fichiers tels quels');
});
