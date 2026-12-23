// Tests du contenu du rapport PDF (données fictives TEST).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importerFichierClasseur } from '../../js/xlsx/import.js';
import { construireVue } from '../../js/calculs/calculs.js';
import { contenuRapport, choixParDefaut, lireChoix, parametresChoix, MOIS_MAX_DETAIL } from '../../js/calculs/rapport.js';

const JOUR = '2026-12-19';

async function vueTest(modifier = () => {}) {
  const octets = readFileSync(new URL('../../outils/sheet/export-google-test.xlsx', import.meta.url));
  const r = await importerFichierClasseur(octets, { maintenant: '2026-12-19T10:00:00.000Z' });
  modifier(r.jeu);
  return construireVue(r.jeu);
}

test('rapport : choix de période par défaut, lu et écrit dans l’adresse', () => {
  const base = choixParDefaut(JOUR, '2025-11-03');
  assert.deepEqual(base, { type: 'toute', annee: 2026, mois: 12, trimestre: 4, numero: 2, du: '2025-11-03', au: JOUR, detail: true });
  assert.equal(choixParDefaut(JOUR, '2027-01-01').du, '2026-01-01');

  const lu = lireChoix(new URLSearchParams('periode=mois&annee=2025&mois=3'), base);
  assert.deepEqual(lu, { ...base, type: 'mois', annee: 2025, mois: 3 });
  assert.equal(parametresChoix(lu), 'periode=mois&annee=2025&mois=3');
  assert.deepEqual(lireChoix(new URLSearchParams(parametresChoix(lu)), base), lu);
  // Les valeurs impossibles sont ignorées.
  assert.deepEqual(lireChoix(new URLSearchParams('periode=semaine&mois=13&du=2026-02-30&numero=0'), base), base);
  assert.equal(parametresChoix({ ...base, type: 'dates', du: '2026-01-01', au: '2026-06-30' }), 'periode=dates&du=2026-01-01&au=2026-06-30');
  assert.equal(parametresChoix(base), 'periode=toute');
  // Le détail des interventions est inclus d'office ; « detail=non » le retire.
  const sansDetail = lireChoix(new URLSearchParams('periode=toute&detail=non'), base);
  assert.equal(sansDetail.detail, false);
  assert.equal(parametresChoix(sansDetail), 'periode=toute&detail=non');
  assert.equal(lireChoix(new URLSearchParams('periode=toute&detail=oui'), sansDetail).detail, true);
});

test('rapport : toute la formation, mois par mois, inventaire et objectifs', async () => {
  const vue = await vueTest();
  const c = contenuRapport(vue, { type: 'toute' }, { jour: JOUR });
  assert.equal(c.periode.libelle, 'Toute la formation');
  assert.equal(c.periode.debut, '2026-01-01');
  assert.equal(c.periode.fin, '2027-03-01');
  assert.equal(c.stats.interventions, 8);
  assert.equal(c.stats.realisees, 3);
  assert.equal(c.parAnnee, false);
  assert.equal(c.evolution.length, 15);
  assert.equal(c.evolution.reduce((t, e) => t + e.interventions, 0), 8);
  const hernie = c.inventaire.find((g) => g.nom === 'Cure de hernie inguinale');
  assert.equal(hernie.objectif, 20);
  assert.equal(hernie.realisees, 2);
  assert.deepEqual(c.objectifs, { total: 1, atteints: 0 });
  // Inventaire par spécialité (« Non classée » à la fin), puis du plus fréquent au moins fréquent.
  const specialites = c.inventaire.map((g) => g.specialite);
  assert.deepEqual(specialites, [...specialites].sort((a, b) => a.localeCompare(b, 'fr')));
});

test('rapport : textes des interventions seulement dans le détail, jamais les autres textes libres', async () => {
  const vue = await vueTest((jeu) => {
    jeu.interventions[0].diagnostic = 'TEST diagnostic du détail';
    jeu.interventions[0].difficultes = 'TEST difficultés du détail';
    jeu.interventions[0].resultat = 'TEST résultat du détail';
    jeu.interventions[0].traitementPer = 'TEST traitement per du détail';
    jeu.interventions[0].traitementPost = 'TEST traitement post du détail';
    jeu.gestes[0].commentaires = 'TEST commentaire à ne pas montrer';
    jeu.fiches[0].reglesOr = 'TEST règle d’or à ne pas montrer';
  });
  // Sans le détail (case décochée) : aucun texte libre.
  const sans = contenuRapport(vue, { type: 'toute', detail: false }, { jour: JOUR });
  assert.equal(sans.detail, null);
  assert.doesNotMatch(JSON.stringify(sans), /du détail|à ne pas montrer|TEST appendicite|TEST hernie|TEST péritonite/);

  // Avec le détail (choix par défaut) : les textes des interventions, rien d'autre.
  const avec = contenuRapport(vue, { type: 'toute' }, { jour: JOUR });
  assert.equal(avec.detail.length, avec.stats.interventions);
  assert.doesNotMatch(JSON.stringify(avec), /à ne pas montrer/);
  const dates = avec.detail.map((d) => d.date);
  assert.deepEqual(dates, [...dates].sort(), 'de la plus ancienne à la plus récente');
  const premiere = avec.detail.find((d) => d.numero === 1);
  assert.deepEqual(premiere.textes, [
    ['Diagnostic ou indication', 'TEST diagnostic du détail'],
    ['Difficultés rencontrées', 'TEST difficultés du détail'],
    ['Résultat et observations', 'TEST résultat du détail'],
    ['Traitement peropératoire', 'TEST traitement per du détail'],
    ['Traitement postopératoire', 'TEST traitement post du détail'],
  ]);
  // Seules les cases remplies : une intervention sans texte n'a aucune ligne de texte.
  const hernie = avec.detail.find((d) => d.numero === 2);
  assert.deepEqual(hernie.textes, [['Diagnostic ou indication', 'TEST hernie inguinale droite']]);
  assert.deepEqual(hernie.gestes, ['Incision cutanée', 'Dissection (×2)', 'Suture cutanée (points séparés)']);
});

test('rapport : longue période année par année, objectif pas encore commencé, période incomplète', async () => {
  const vue = await vueTest((jeu) => {
    const thyro = jeu.listes.find((e) => e.liste === 'interventions' && e.valeur === 'Thyroïdectomie');
    thyro.objectif = 5;
  });
  const c = contenuRapport(vue, { type: 'dates', du: '2020-01-01', au: '2027-12-31' }, { jour: JOUR });
  assert.ok(c.stats.parMois.length > MOIS_MAX_DETAIL);
  assert.equal(c.parAnnee, true);
  assert.deepEqual(c.evolution.map((e) => e.cle), ['2020', '2021', '2022', '2023', '2024', '2025', '2026', '2027']);
  assert.equal(c.evolution.reduce((t, e) => t + e.interventions, 0), c.stats.interventions);
  const thyro = c.inventaire.find((g) => g.nom === 'Thyroïdectomie');
  assert.deepEqual([thyro.total, thyro.realisees, thyro.objectif, thyro.progression], [0, 0, 5, 0]);
  assert.deepEqual(c.objectifs, { total: 2, atteints: 0 });

  const mois = contenuRapport(vue, { type: 'mois', annee: 2026, mois: 12 }, { jour: JOUR });
  assert.equal(mois.periode.libelle, 'Décembre 2026');
  assert.equal(mois.stats.interventions, 6);
  assert.equal(contenuRapport(vue, { type: 'dates', du: '2026-12-31', au: '2026-01-01' }, { jour: JOUR }), null);
});
