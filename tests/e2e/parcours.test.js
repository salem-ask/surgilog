// Parcours principal sur téléphone (Pixel 7) et sur ordinateur : saisir une opération,
// la retrouver dans le journal après rechargement, ouvrir chaque écran sans erreur.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sansPlaywright, lancerNavigateur, servir, ouvrirContexte, saisirOperation, largeurDepassee } from './aides.js';
import { VERSION } from '../../js/version.js';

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

for (const appareil of ['telephone', 'ordinateur']) {
  test(`parcours principal (${appareil})`, { skip: sansPlaywright, timeout: 60_000 }, async () => {
    const { contexte, erreurs } = await ouvrirContexte(navigateur, appareil);
    const page = await contexte.newPage();
    await page.goto(serveur.url);
    await page.getByRole('link', { name: /Nouvelle opération/ }).first().waitFor();
    assert.equal(await page.title(), 'SURGILOG');

    const message = await saisirOperation(page);
    assert.match(message, /INT-000001/);
    await page.waitForURL(/#\/$/);

    // Les données restent après un rechargement (IndexedDB).
    await page.reload();
    await page.goto(serveur.url + '#/journal');
    await page.locator('.operation-titre', { hasText: 'Appendicectomie' }).first().waitFor();
    assert.equal(await largeurDepassee(page), 0, 'le journal ne doit pas déborder sur le côté');

    // Chaque écran s'ouvre sans erreur et tient dans la largeur.
    const ecrans = [
      ['#/', /Nouvelle opération/],
      ['#/corriger', /corriger/i],
      ['#/suivi', /Inventaire et objectifs/],
      ['#/inventaire', /Chaque intervention compte une fois/],
      ['#/rapport', /Bilans et rapport PDF/],
      ['#/reglages', /Version de l’app/],
      ['#/reglages/listes', /Établissements/],
      ['#/reglages/sauvegarde', /Télécharger la sauvegarde/],
      ['#/reglages/classeur', /Télécharger le classeur/],
    ];
    for (const [adresse, texte] of ecrans) {
      await page.goto(serveur.url + adresse);
      await page.getByText(texte).first().waitFor();
      assert.equal(await largeurDepassee(page), 0, `${adresse} déborde sur le côté`);
    }
    await page.goto(serveur.url + '#/reglages');
    await page.getByText(VERSION, { exact: true }).waitFor();

    // Suivi → Inventaire → l'intervention ouvre le journal filtré sur elle.
    await page.getByRole('link', { name: 'Suivi', exact: true }).click();
    await page.getByRole('link', { name: /Inventaire et objectifs/ }).click();
    await page.getByRole('link', { name: /^Appendicectomie : 1 fois/ }).click();
    await page.waitForURL(/#\/journal$/);
    await page.locator('.operation-titre', { hasText: 'Appendicectomie' }).first().waitFor();
    assert.equal(await page.locator('summary', { hasText: 'Filtres' }).textContent(), 'Filtres · 1 actif');
    assert.equal(await page.getByLabel('Intervention').inputValue(), 'Appendicectomie');

    // Sur téléphone, la barre de navigation est en bas ; sur ordinateur, sur le côté.
    const nav = await page.locator('.navigation').boundingBox();
    const vue = page.viewportSize();
    if (appareil === 'telephone') assert.ok(nav.y + nav.height >= vue.height - 2, 'navigation en bas de l’écran');
    else assert.ok(nav.x === 0 && nav.width < 300 && nav.height > vue.height / 2, 'navigation sur le côté');

    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
}
