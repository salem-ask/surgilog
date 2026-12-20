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
      ['#/competences', /Nouvelle évaluation/],
      ['#/competence?nom=Sutures', /Évaluer cette compétence/],
      ['#/evaluation', /Date de l’évaluation/],
      ['#/stages', /Nouveau stage/],
      ['#/stage', /Objectifs du stage/],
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

    // Compétences : une évaluation saisie par l'écran, puis le niveau actuel sur la page de la compétence.
    await page.getByRole('link', { name: 'Suivi', exact: true }).click();
    await page.getByRole('link', { name: /^Compétences/ }).click();
    await page.getByRole('link', { name: /Nouvelle évaluation/ }).click();
    await page.getByRole('combobox', { name: /Compétence/ }).fill('sutur');
    await page.getByRole('option', { name: /Sutures/ }).first().click();
    await page.getByRole('button', { name: 'Réalisé sous supervision', exact: true }).click();
    await page.getByText('Auto-évaluation (sans encadreur).').waitFor();
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText(/Évaluation enregistrée \(EVA-00001\)/).waitFor();
    await page.waitForURL(/#\/competence\?nom=Sutures$/);
    await page.getByRole('heading', { name: 'Sutures', level: 1 }).waitFor();
    await page.locator('.ligne-lien', { hasText: 'EVA-00001' }).getByText('Auto-évaluation').waitFor();
    assert.equal(await largeurDepassee(page), 0, 'la page de la compétence déborde sur le côté');

    // Stages : un stage saisi par l'écran ; l'intervention du jour y est rattachée.
    await page.goto(serveur.url + '#/stages');
    await page.getByRole('link', { name: /Nouveau stage/ }).click();
    await page.getByLabel('Service', { exact: true }).selectOption({ label: '＋ Ajouter à la liste…' });
    await page.getByRole('dialog').getByLabel('Nom').fill('TEST Service 1');
    await page.getByRole('dialog').getByRole('button', { name: 'Ajouter' }).click();
    await page.getByLabel('Début', { exact: true }).fill('2020-01-01');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText(/Stage enregistré \(STG-001\)/).waitFor();
    await page.waitForURL(/#\/stages$/);
    await page.getByText('En cours', { exact: true }).waitFor();
    assert.equal(await largeurDepassee(page), 0, 'les stages débordent sur le côté');
    await page.getByRole('link', { name: /1 intervention → voir dans le journal/ }).click();
    await page.waitForURL(/#\/journal$/);
    await page.locator('.operation', { hasText: 'Stage STG-001' }).first().waitFor();
    assert.match(await page.getByLabel('Stage', { exact: true }).locator('option:checked').textContent(), /^STG-001/);

    // Sur téléphone, la barre de navigation est en bas ; sur ordinateur, sur le côté.
    const nav = await page.locator('.navigation').boundingBox();
    const vue = page.viewportSize();
    if (appareil === 'telephone') assert.ok(nav.y + nav.height >= vue.height - 2, 'navigation en bas de l’écran');
    else assert.ok(nav.x === 0 && nav.width < 300 && nav.height > vue.height / 2, 'navigation sur le côté');

    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
}
