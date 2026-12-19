// Aides des tests d'écran : navigateur Chromium (Playwright préinstallé), serveur local,
// téléphone Android simulé (Pixel 7) ou ordinateur. Aucun test n'appelle internet :
// le navigateur passe par un proxy fermé (seul localhost est joignable) et toute requête
// vers un autre site est relevée comme erreur.

import { createRequire } from 'node:module';
import { cp, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demarrerServeur } from '../outils/serveur.js';

const require = createRequire(import.meta.url);
let playwright = null;
try { playwright = require('playwright'); } catch { playwright = null; }

/** Raison de sauter les tests si Playwright n'est pas installé (sinon false). */
export const sansPlaywright = playwright ? false : 'Playwright n’est pas installé ici : tests d’écran ignorés.';

const RACINE = fileURLToPath(new URL('../../', import.meta.url));
export const PREFIXE = '/surgilog/';

export const APPAREILS = {
  telephone: () => ({ ...playwright.devices['Pixel 7'] }),
  ordinateur: () => ({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }),
};

export function lancerNavigateur() {
  return playwright.chromium.launch({
    args: ['--lang=fr-FR'],
    env: { ...process.env, LANG: 'fr_FR.UTF-8', LANGUAGE: 'fr' },
    // Proxy fermé : rien ne peut sortir vers internet ; localhost reste joignable.
    proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1' },
  });
}

/** Sert le dépôt (ou une copie) sous /surgilog/, comme GitHub Pages. */
export function servir(racine = RACINE) {
  return demarrerServeur(0, { racine, prefixe: PREFIXE });
}

/** Copie de l'app dans un dossier temporaire (pour simuler la publication d'une nouvelle version). */
export async function copierApp() {
  const dossier = await mkdtemp(join(tmpdir(), 'surgilog-e2e-'));
  for (const f of ['index.html', 'sw.js', 'manifest.webmanifest', '.nojekyll', 'css', 'js', 'icones', 'outils/sheet/surgilog-modele.xlsx']) {
    await cp(join(RACINE, f), join(dossier, f), { recursive: true });
  }
  return {
    dossier,
    async modifier(fichier, transformer) {
      const chemin = join(dossier, fichier);
      await writeFile(chemin, transformer(await readFile(chemin, 'utf8')));
    },
    effacer: () => rm(dossier, { recursive: true, force: true }),
  };
}

/** Contexte de navigation (téléphone ou ordinateur) qui relève les erreurs et les requêtes extérieures. */
export async function ouvrirContexte(navigateur, appareil = 'telephone') {
  const contexte = await navigateur.newContext({
    ...APPAREILS[appareil](), locale: 'fr-FR', timezoneId: 'Europe/Paris', serviceWorkers: 'allow', acceptDownloads: true,
  });
  const erreurs = [];
  contexte.on('request', (r) => {
    const { hostname, protocol } = new URL(r.url());
    if (!['localhost', '127.0.0.1'].includes(hostname) && !['data:', 'blob:'].includes(protocol)) erreurs.push(`requête extérieure : ${r.url()}`);
  });
  const surveiller = (page) => {
    page.on('console', (m) => { if (m.type() === 'error') erreurs.push(`console : ${m.text()}`); });
    page.on('pageerror', (e) => erreurs.push(`erreur : ${e.message}`));
  };
  contexte.on('page', surveiller);
  return { contexte, erreurs };
}

/** Attend que le service worker contrôle la page (l'app est alors disponible sans connexion). */
export async function attendreHorsConnexion(page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
  });
}

/** Saisit une opération d'une intervention par l'écran « Nouvelle opération » (sans l'enregistrer). */
export async function remplirOperation(page, { intervention = 'Appendicectomie', recherche = 'appendic', niveau = 'Observation' } = {}) {
  await page.goto(page.url().split('#')[0] + '#/nouvelle');
  await page.getByRole('button', { name: 'Aujourd’hui' }).click();
  await page.getByRole('combobox', { name: /Nom de l’intervention/ }).fill(recherche);
  await page.getByRole('option', { name: new RegExp(intervention) }).first().click();
  await page.getByRole('button', { name: niveau, exact: true }).click();
}

/** Saisit et enregistre une opération ; renvoie le texte du message de confirmation. */
export async function saisirOperation(page, options) {
  await remplirOperation(page, options);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  const toast = page.locator('.toasts').getByText(/Opération enregistrée/);
  await toast.waitFor();
  return toast.textContent();
}

/** La page ne déborde pas sur le côté (pas de défilement horizontal). */
export function largeurDepassee(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
