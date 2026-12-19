// Fabrique les icônes PNG de l'application à partir des dessins SVG de icones/.
// À relancer seulement si un dessin change : node outils/icones.js
// Utilise le Chromium de Playwright (préinstallé dans l'environnement de travail, pas une dépendance de l'app).

import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const dossier = fileURLToPath(new URL('../icones/', import.meta.url));

// [dessin, fichier PNG, taille en pixels]
const ICONES = [
  ['icone.svg', 'icone-192.png', 192],
  ['icone.svg', 'icone-512.png', 512],
  ['icone-masquable.svg', 'icone-masquable-512.png', 512],
  ['icone-masquable.svg', 'icone-apple-180.png', 180],
];

const navigateur = await chromium.launch();
try {
  const page = await navigateur.newPage();
  for (const [svg, png, taille] of ICONES) {
    const dessin = await readFile(dossier + svg, 'utf8');
    await page.setViewportSize({ width: taille, height: taille });
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent">${dessin.replace('<svg ', `<svg width="${taille}" height="${taille}" `)}</body></html>`);
    await page.screenshot({ path: dossier + png, omitBackground: true, clip: { x: 0, y: 0, width: taille, height: taille } });
    console.log(`${png} (${taille} × ${taille})`);
  }
} finally {
  await navigateur.close();
}
