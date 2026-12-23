// Parcours principal sur téléphone (Pixel 7) et sur ordinateur : saisir une opération,
// la retrouver dans le journal après rechargement, ouvrir chaque écran sans erreur,
// puis les carnets (évaluation, stage, fiche, note), les règles d'or et le traitement d'une intervention,
// le détail des interventions dans le rapport et l'export CSV du journal.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
      ['#/notes', /Nouvelle note/],
      ['#/note', /Questions à approfondir/],
      ['#/fiches', /Nouvelle fiche/],
      ['#/fiche', /Étapes opératoires/],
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

    // Depuis l'intervention : sa fiche (FIC-001), puis une note (NOT-00001), et retour à l'opération.
    await page.locator('a.operation', { has: page.locator('.operation-titre', { hasText: 'Appendicectomie' }) }).first().click();
    await page.waitForURL(/#\/operation\//);
    const adresseOperation = page.url();
    await page.getByRole('link', { name: '＋ Créer la fiche' }).click();
    await page.waitForURL(/#\/fiche\?intervention=Appendicectomie/);
    await page.getByText('Spécialité :').first().waitFor();
    await page.getByLabel('Définition', { exact: true }).fill('TEST définition');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText(/Fiche enregistrée \(FIC-001\)/).waitFor();
    await page.waitForURL(adresseOperation);
    await page.getByRole('link', { name: 'Fiche FIC-001 (1/14)' }).waitFor();
    await page.getByRole('link', { name: '＋ Ajouter une note' }).click();
    await page.waitForURL(/#\/note\?intervention=/);
    await page.getByText(/INT-000001 · .* · Appendicectomie/).first().waitFor();
    await page.getByLabel('Sujet', { exact: true }).fill('TEST note de parcours');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText(/Note enregistrée \(NOT-00001\)/).waitFor();
    await page.waitForURL(adresseOperation);
    await page.getByRole('link', { name: '1 note', exact: true }).click();
    await page.waitForURL(/#\/notes\?intervention=/);
    await page.locator('.ligne-lien', { hasText: 'TEST note de parcours' }).getByText('À réviser').waitFor();
    assert.equal(await largeurDepassee(page), 0, 'les notes débordent sur le côté');

    // Règles d'or : écrites dans la fiche depuis l'opération, puis rappelées sous le nom de l'intervention.
    await page.goto(adresseOperation);
    await page.getByRole('link', { name: '＋ Ajouter une règle d’or' }).click();
    await page.waitForURL(/#\/fiche\/[^?]+\?.*regles=1/);
    const regles = page.getByRole('textbox', { name: /Règles d’or/ });
    await page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA');
    await regles.fill('TEST toujours faire le TR après');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText('Fiche enregistrée.', { exact: true }).waitFor();
    await page.waitForURL(adresseOperation);
    await page.locator('.regles-or').getByText('TEST toujours faire le TR après').waitFor();
    assert.equal(await page.getByRole('link', { name: '＋ Ajouter une règle d’or' }).count(), 0);

    // Traitement particulier : facultatif et replié ; enregistré avec l'opération, signalé dans le journal.
    await page.locator('summary', { hasText: 'Traitement particulier' }).click();
    await page.getByLabel('Traitement peropératoire', { exact: true }).fill('TEST céfazoline 2 g');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText('Modifications enregistrées.').waitFor();
    await page.waitForURL(/#\/journal$/);
    await page.locator('.operation', { hasText: 'Appendicectomie' }).getByText('Traitement peropératoire').first().waitFor();

    // Nouvelle opération : choisir l'intervention fait apparaître ses règles d'or (un rappel, rien à valider).
    await page.goto(serveur.url + '#/nouvelle');
    await page.getByRole('combobox', { name: /Nom de l’intervention/ }).fill('appendic');
    await page.getByRole('option', { name: /Appendicectomie/ }).first().click();
    await page.locator('.regles-or').getByText('TEST toujours faire le TR après').waitFor();
    assert.equal(await largeurDepassee(page), 0, 'la saisie avec les règles d’or déborde sur le côté');

    // Rapport : le détail des interventions reprend leurs textes ; la case le retire.
    await page.goto(serveur.url + '#/rapport');
    const detail = page.locator('.rapport-section', { hasText: 'Détail des interventions' });
    await detail.getByText('TEST céfazoline 2 g').waitFor();
    assert.equal(await largeurDepassee(page), 0, 'le rapport déborde sur le côté');
    await page.getByLabel('Inclure le détail des interventions').uncheck();
    await page.waitForURL(/detail=non/);
    await page.getByText(/Ce bilan ne contient aucune donnée patient/).waitFor();
    assert.equal(await detail.count(), 0);

    // Export CSV du journal : avertissement, puis fichier lisible par Excel (BOM, « ; »).
    await page.goto(serveur.url + '#/journal');
    await page.getByRole('button', { name: 'Exporter en CSV' }).click();
    await page.getByRole('dialog').getByText(/données médicales anonymisées/).waitFor();
    const [telechargement] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('dialog').getByRole('button', { name: 'Télécharger' }).click(),
    ]);
    assert.match(telechargement.suggestedFilename(), /^surgilog-journal-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = readFileSync(await telechargement.path(), 'utf8');
    assert.ok(csv.startsWith('\uFEFFN°;Date;Intervention;'), 'en-tête du CSV');
    assert.match(csv, /\r\nINT-000001;\d{2}\/\d{2}\/\d{4};Appendicectomie;/);
    assert.match(csv, /;TEST céfazoline 2 g;/);

    // Sur téléphone, la barre de navigation est en bas ; sur ordinateur, sur le côté.
    const nav = await page.locator('.navigation').boundingBox();
    const vue = page.viewportSize();
    if (appareil === 'telephone') assert.ok(nav.y + nav.height >= vue.height - 2, 'navigation en bas de l’écran');
    else assert.ok(nav.x === 0 && nav.width < 300 && nav.height > vue.height / 2, 'navigation sur le côté');

    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
}
