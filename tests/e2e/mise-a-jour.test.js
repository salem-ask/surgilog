// Mise à jour : une nouvelle version publiée (avec une migration de la base) est proposée par le
// bandeau « Nouvelle version disponible – Mettre à jour ». Après la mise à jour, rien n'est perdu :
// opérations enregistrées, saisie en cours, et l'autre onglet ouvert est prévenu.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  sansPlaywright, lancerNavigateur, servir, copierApp, ouvrirContexte, attendreHorsConnexion,
  saisirOperation, remplirOperation,
} from './aides.js';
import { VERSION } from '../../js/version.js';
import { VERSION_BASE } from '../../js/donnees/migrations.js';

const NOUVELLE = '9.9.9';
let navigateur;
let copie;
let serveur;

before(async () => {
  if (sansPlaywright) return;
  navigateur = await lancerNavigateur();
  copie = await copierApp();
  serveur = await servir(copie.dossier);
});

after(async () => {
  await navigateur?.close();
  await serveur?.fermer();
  await copie?.effacer();
});

const lireBase = (page) => page.evaluate(() => new Promise((ok, ko) => {
  const req = indexedDB.open('surgilog');
  req.onerror = () => ko(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const lecture = db.transaction('meta').objectStore('meta').get('essai-migration');
    lecture.onsuccess = () => { ok({ version: db.version, essai: lecture.result || null }); db.close(); };
  };
}));

test('nouvelle version : bandeau, mise à jour, migration, rien de perdu', { skip: sansPlaywright, timeout: 120_000 }, async () => {
  const { contexte, erreurs } = await ouvrirContexte(navigateur, 'telephone');
  const page = await contexte.newPage();
  await page.goto(serveur.url);
  await attendreHorsConnexion(page);
  assert.match(await saisirOperation(page), /INT-000001/);
  assert.deepEqual(await lireBase(page), { version: VERSION_BASE, essai: null });

  // Un deuxième onglet reste ouvert sur l'ancienne version.
  const autre = await contexte.newPage();
  await autre.goto(serveur.url + '#/journal');
  await autre.locator('.operation-titre', { hasText: 'Appendicectomie' }).first().waitFor();

  // Une saisie en cours, pas encore enregistrée.
  await remplirOperation(page, { intervention: 'Cholécystectomie', recherche: 'cholé', niveau: 'Assistance' });

  // Publication d'une nouvelle version, avec une migration de plus dans la base.
  await copie.modifier('sw.js', (t) => t.replace(`const VERSION = '${VERSION}';`, `const VERSION = '${NOUVELLE}';`));
  await copie.modifier('js/version.js', (t) => t.replace(`'${VERSION}'`, `'${NOUVELLE}'`));
  await copie.modifier('js/donnees/migrations.js', (t) => t.replace('export const VERSION_BASE', `MIGRATIONS.push({
  numero: ${VERSION_BASE + 1},
  description: 'TEST : migration d’essai.',
  appliquer(db, tx) { tx.objectStore('meta').put({ cle: 'essai-migration', fait: true }); },
});

export const VERSION_BASE`));

  // L'app vérifie s'il existe une nouvelle version (ici sans attendre l'heure).
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  const bandeau = page.locator('#bandeau-maj');
  await bandeau.getByText('Nouvelle version disponible').waitFor();
  await autre.locator('#bandeau-maj').getByText('Nouvelle version disponible').waitFor();
  // Tant que la personne n'a pas appuyé, l'ancienne version reste en place.
  await autre.goto(serveur.url + '#/reglages');
  await autre.getByText(VERSION, { exact: true }).waitFor();

  await Promise.all([
    page.waitForEvent('load'),
    bandeau.getByRole('button', { name: 'Mettre à jour' }).click(),
  ]);

  // Nouvelle version : la saisie en cours est retrouvée.
  await page.getByText('Cholécystectomie').first().waitFor();
  assert.equal(await page.getByRole('button', { name: 'Assistance', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.goto(serveur.url + '#/reglages');
  await page.getByText(NOUVELLE, { exact: true }).waitFor();
  assert.equal(await page.locator('#bandeau-maj').isHidden(), true);

  // Migration appliquée, opération toujours là, anciens fichiers effacés.
  assert.deepEqual(await lireBase(page), { version: VERSION_BASE + 1, essai: { cle: 'essai-migration', fait: true } });
  await page.goto(serveur.url + '#/journal');
  await page.locator('.operation-titre', { hasText: 'Appendicectomie' }).first().waitFor();
  assert.deepEqual(await page.evaluate(() => caches.keys()), [`surgilog-${NOUVELLE}`]);

  // L'autre onglet est prévenu, puis passe à la nouvelle version en rechargeant.
  await autre.getByText(/ouverte dans un autre onglet|a été mis à jour/).first().waitFor();
  await autre.reload();
  await autre.goto(serveur.url + '#/reglages');
  await autre.getByText(NOUVELLE, { exact: true }).waitFor();

  assert.deepEqual(erreurs, []);
  await contexte.close();
});
