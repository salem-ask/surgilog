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
      ['#/finances', /Aucune ligne pour l’instant/],
      ['#/finance', /Montant approximatif/],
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

    // Finances : argent reçu noté depuis l'intervention (date, encadreur et intervention repris), puis retour.
    await page.goto(adresseOperation);
    await page.getByRole('link', { name: '＋ Argent reçu' }).click();
    await page.waitForURL(/#\/finance\?/);
    await page.getByText(/Intervention : INT-000001/).first().waitFor();
    assert.equal(await page.getByRole('button', { name: /J’ai reçu/ }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('textbox', { name: 'Montant' }).fill('20');
    await page.getByRole('button', { name: 'USD', exact: true }).click();
    assert.equal(await largeurDepassee(page), 0, 'la saisie d’argent déborde sur le côté');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText(/Enregistré \(FIN-00001\) : 20 USD · j’ai reçu/).waitFor();
    await page.waitForURL(adresseOperation);
    await page.getByRole('link', { name: '1 ligne d’argent', exact: true }).waitFor();

    // Une dépense estimée sur un mois, depuis l'écran Finances : marquée « ≈ », comptée à part du reçu.
    await page.goto(serveur.url + '#/finances');
    await page.getByRole('link', { name: '＋ J’ai dépensé' }).click();
    await page.getByRole('textbox', { name: 'Montant' }).fill('3 500');
    await page.getByRole('button', { name: 'CDF', exact: true }).click();
    await page.getByText('Montant approximatif').click();
    await page.getByRole('button', { name: 'Un mois', exact: true }).click();
    await page.getByLabel('Catégorie').selectOption('Transport');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText(/Enregistré \(FIN-00002\)/).waitFor();
    await page.waitForURL(/#\/finances$/);
    const bilan = page.locator('section', { hasText: 'Bilan financier' });
    await bilan.locator('.tuile', { hasText: 'dépensé' }).getByText(/≈\s3\s500\sCDF/).waitFor();
    await bilan.locator('.tuile', { hasText: 'reçu' }).first().getByText('20 USD').waitFor();
    assert.equal(await largeurDepassee(page), 0, 'l’écran Finances déborde sur le côté');

    // Export CSV des finances : même avertissement, fichier lisible par Excel.
    await page.getByRole('button', { name: 'Exporter en CSV' }).click();
    await page.getByRole('dialog').getByText(/Données personnelles/).waitFor();
    const [csvFinances] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('dialog').getByRole('button', { name: 'Télécharger' }).click(),
    ]);
    assert.match(csvFinances.suggestedFilename(), /^surgilog-finances-\d{4}-\d{2}-\d{2}\.csv$/);
    const texteFinances = readFileSync(await csvFinances.path(), 'utf8');
    assert.ok(texteFinances.startsWith('\uFEFFN°;Date;'), 'en-tête du CSV des finances');
    assert.match(texteFinances, /\r\nFIN-00001;\d{2}\/\d{2}\/\d{4};;Jour;Reçu;20;USD;;Après une intervention;/);
    assert.match(texteFinances, /;Mois;Dépense;3500;CDF;Oui;Transport;/);

    // Version 1.6 : une 2e intervention le même jour, puis une dépense reliée aux deux d'un coup
    // (« Toutes celles du jour ») ; elle compte une seule fois, et sous chacune des deux interventions.
    await page.goto(serveur.url + '#/nouvelle');
    const changerIntervention = page.getByRole('button', { name: /^Changer nom de l’intervention/ });
    if (await changerIntervention.count()) await changerIntervention.first().click();
    await page.getByRole('button', { name: 'Aujourd’hui' }).click();
    await page.getByRole('combobox', { name: /Nom de l’intervention/ }).fill('cholécyst');
    await page.getByRole('option', { name: /^Cholécystectomie/ }).first().click();
    await page.getByRole('button', { name: 'Observation', exact: true }).click();
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText(/Opération enregistrée.*INT-000002/).waitFor();
    await page.goto(serveur.url + '#/finances');
    await page.getByRole('link', { name: '＋ J’ai dépensé' }).click();
    await page.getByRole('textbox', { name: 'Montant' }).fill('6000');
    await page.getByRole('button', { name: 'CDF', exact: true }).click();
    await page.getByRole('button', { name: '＋ Toutes celles du jour (2)' }).click();
    const liees = page.locator('.liens-choisis > li');
    assert.equal(await liees.count(), 2);
    await page.getByText(/Partagée entre 2 interventions : le montant est compté une seule fois/).waitFor();
    assert.equal(await page.getByRole('button', { name: /Toutes celles du jour/ }).count(), 0);
    // Retirer puis remettre une intervention.
    await page.getByRole('button', { name: /^Retirer INT-000002/ }).click();
    assert.equal(await liees.count(), 1);
    await page.getByRole('button', { name: '＋ Toutes celles du jour (2)' }).click();
    assert.equal(await liees.count(), 2);
    assert.equal(await largeurDepassee(page), 0, 'la saisie avec deux interventions déborde sur le côté');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText(/Enregistré \(FIN-00003\) : 6\s000 CDF/).waitFor();
    await page.waitForURL(/#\/finances$/);
    await page.locator('.ligne-lien', { hasText: 'FIN-00003' }).getByText(/Partagée entre 2 interventions/).waitFor();
    // Comptée une seule fois : ≈ 3 500 (estimée) + 6 000 = ≈ 9 500 CDF dépensés ce mois-ci.
    await page.locator('section', { hasText: 'Bilan financier' }).locator('.tuile', { hasText: 'dépensé' }).getByText(/≈\s9\s500\sCDF/).waitFor();
    // Sous la 1re intervention : 2 lignes d'argent (le reçu et la dépense partagée).
    await page.goto(adresseOperation);
    await page.getByRole('link', { name: '2 lignes d’argent', exact: true }).click();
    await page.waitForURL(/#\/finances\?intervention=/);
    await page.getByText(/Une ligne partagée avec d’autres interventions compte ici en entier/).waitFor();

    // Version 1.7 : la commune d'un hôpital (Réglages → Listes), affichée à côté de son nom.
    await page.goto(serveur.url + '#/reglages/liste/etablissements');
    await page.getByRole('button', { name: '＋ Ajouter' }).click();
    await page.getByRole('dialog').getByLabel('Nom').fill('TEST Hôpital A');
    await page.getByRole('dialog').getByLabel(/Commune/).fill('TEST Commune 1');
    await page.getByRole('dialog').getByRole('button', { name: 'Ajouter' }).click();
    await page.locator('.element-liste', { hasText: 'TEST Hôpital A' }).getByText('TEST Commune 1').waitFor();
    // L'opération de l'appendicectomie a lieu dans cet hôpital.
    await page.goto(adresseOperation);
    await page.getByLabel(/^Établissement/).selectOption('TEST Hôpital A');
    assert.equal(await page.getByLabel(/^Établissement/).locator('option:checked').innerText(), 'TEST Hôpital A (TEST Commune 1)');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText('Modifications enregistrées.').waitFor();
    await page.locator('.operation', { hasText: 'Appendicectomie' }).getByText(/TEST Hôpital A \(TEST Commune 1\)/).first().waitFor();
    // Une dépense du jour : son centre est trouvé tout seul d'après le journal ; on peut le changer.
    await page.goto(serveur.url + '#/finances');
    await page.getByRole('link', { name: '＋ J’ai dépensé' }).click();
    await page.getByRole('textbox', { name: 'Montant' }).fill('1000');
    await page.getByRole('button', { name: 'CDF', exact: true }).click();
    await page.locator('.ligne-centre', { hasText: 'd’après ton journal' }).getByText(/TEST Hôpital A \(TEST Commune 1\)/).waitFor();
    await page.getByRole('button', { name: 'Changer le centre' }).click();
    await page.locator('.choisi-centre', { hasText: 'TEST Hôpital A' }).waitFor();
    await page.getByRole('button', { name: /Le trouver d’après mon journal/ }).click();
    await page.locator('.ligne-centre', { hasText: 'd’après ton journal' }).waitFor();
    assert.equal(await largeurDepassee(page), 0, 'le bloc du centre déborde sur le côté');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('.toasts').getByText(/Enregistré \(FIN-00004\)/).waitFor();
    await page.waitForURL(/#\/finances$/);
    await page.locator('.ligne-lien', { hasText: 'FIN-00004' }).getByText(/Centre : TEST Hôpital A \(TEST Commune 1\)/).waitFor();
    await page.locator('section', { has: page.getByRole('heading', { name: 'Par centre' }) }).getByText('TEST Hôpital A (TEST Commune 1)').waitFor();
    await page.locator('section', { has: page.getByRole('heading', { name: 'Par commune' }) }).getByText('TEST Commune 1').waitFor();

    // Le bilan de formation, lui, ne dit rien des finances ; il a sa répartition par commune.
    await page.goto(serveur.url + '#/rapport');
    await page.locator('.rapport').waitFor();
    assert.doesNotMatch(await page.locator('.rapport').innerText(), /USD|CDF|FIN-/);
    await page.locator('.rapport').getByRole('heading', { name: /Par commune/ }).waitFor();

    // Sur téléphone, la barre de navigation est en bas ; sur ordinateur, sur le côté.
    const nav = await page.locator('.navigation').boundingBox();
    const vue = page.viewportSize();
    if (appareil === 'telephone') assert.ok(nav.y + nav.height >= vue.height - 2, 'navigation en bas de l’écran');
    else assert.ok(nav.x === 0 && nav.width < 300 && nav.height > vue.height / 2, 'navigation sur le côté');

    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
}
