// Sans connexion : après un premier passage avec internet, l'app s'ouvre, enregistre,
// exporte le classeur et le journal (CSV), ouvre les notes et les fiches, note une dépense et affiche le rapport sans réseau. Elle remplit les conditions
// d'installation sur l'écran d'accueil (manifest, icônes, service worker).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  sansPlaywright, lancerNavigateur, servir, ouvrirContexte, attendreHorsConnexion, saisirOperation,
} from './aides.js';

let navigateur;
let serveur;

before(async () => {
  if (sansPlaywright) return;
  navigateur = await lancerNavigateur();
  serveur = await servir();
});

after(async () => {
  await navigateur?.close();
  await serveur?.fermer();
});

test('l’app peut être installée sur l’écran d’accueil', { skip: sansPlaywright, timeout: 60_000 }, async () => {
  const { contexte, erreurs } = await ouvrirContexte(navigateur, 'telephone');
  const page = await contexte.newPage();
  await page.goto(serveur.url);
  await attendreHorsConnexion(page);
  const cdp = await contexte.newCDPSession(page);
  const manifeste = await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifeste.errors, [], 'manifest sans erreur');
  assert.equal(manifeste.url, serveur.url + 'manifest.webmanifest');
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors, [], 'conditions d’installation remplies');
  assert.deepEqual(erreurs, []);
  await contexte.close();
});

for (const appareil of ['telephone', 'ordinateur']) {
  test(`fonctionne sans connexion (${appareil})`, { skip: sansPlaywright, timeout: 90_000 }, async () => {
    const { contexte, erreurs } = await ouvrirContexte(navigateur, appareil);
    const page = await contexte.newPage();
    await page.goto(serveur.url);
    await attendreHorsConnexion(page);

    await contexte.setOffline(true);
    // L'app se rouvre sans réseau, même avec une adresse d'écran.
    await page.goto(serveur.url + '#/journal');
    await page.getByText(/Aucune opération|Journal/).first().waitFor();
    await page.reload();
    await page.getByRole('link', { name: /Nouvelle opération/ }).first().waitFor({ state: 'attached' });

    // Saisie et enregistrement.
    const message = await saisirOperation(page, { intervention: 'Cholécystectomie', recherche: 'cholé' });
    assert.match(message, /INT-000001/);
    await page.goto(serveur.url + '#/journal');
    await page.locator('.operation-titre', { hasText: 'Cholécystectomie' }).first().waitFor();

    // Réglages : l'app se dit prête sans connexion.
    await page.goto(serveur.url + '#/reglages');
    const ligne = page.locator('li', { hasText: 'Fonctionne sans connexion' });
    assert.match(await ligne.textContent(), /Oui/);

    // Export du classeur : le modèle vient de la copie gardée sur l'appareil.
    await page.goto(serveur.url + '#/reglages/classeur');
    const [telechargement] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Télécharger le classeur/ }).click(),
    ]);
    assert.match(telechargement.suggestedFilename(), /^surgilog-classeur-\d{4}-\d{2}-\d{2}\.xlsx$/);
    await page.getByText('Classeur téléchargé').waitFor();

    // Sauvegarde JSON et rapport PDF.
    await page.goto(serveur.url + '#/reglages/sauvegarde');
    const [sauvegarde] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Télécharger la sauvegarde' }).click(),
    ]);
    assert.match(sauvegarde.suggestedFilename(), /^surgilog-sauvegarde-\d{4}-\d{2}-\d{2}\.json$/);
    await page.goto(serveur.url + '#/rapport');
    await page.locator('.rapport').getByText('Cholécystectomie').first().waitFor();

    // Export CSV du journal, écrans Notes et Fiches.
    await page.goto(serveur.url + '#/journal');
    await page.getByRole('button', { name: 'Exporter en CSV' }).click();
    const [csv] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('dialog').getByRole('button', { name: 'Télécharger' }).click(),
    ]);
    assert.match(csv.suggestedFilename(), /^surgilog-journal-\d{4}-\d{2}-\d{2}\.csv$/);
    await page.goto(serveur.url + '#/notes');
    await page.getByRole('link', { name: /Nouvelle note/ }).waitFor();
    await page.goto(serveur.url + '#/fiche');
    await page.getByText('Étapes opératoires').waitFor();
    await page.goto(serveur.url + '#/finances');
    await page.getByRole('link', { name: '＋ J’ai dépensé' }).click();
    await page.getByRole('textbox', { name: 'Montant' }).fill('2000');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.waitForURL(/#\/finances$/);
    await page.locator('.ligne-lien', { hasText: 'FIN-00001' }).waitFor();

    await contexte.setOffline(false);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
}
