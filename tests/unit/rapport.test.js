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
  assert.deepEqual(base, { type: 'toute', annee: 2026, mois: 12, trimestre: 4, numero: 2, du: '2025-11-03', au: JOUR });
  assert.equal(choixParDefaut(JOUR, '2027-01-01').du, '2026-01-01');

  const lu = lireChoix(new URLSearchParams('periode=mois&annee=2025&mois=3'), base);
  assert.deepEqual(lu, { ...base, type: 'mois', annee: 2025, mois: 3 });
  assert.equal(parametresChoix(lu), 'periode=mois&annee=2025&mois=3');
  assert.deepEqual(lireChoix(new URLSearchParams(parametresChoix(lu)), base), lu);
  // Les valeurs impossibles sont ignorées.
  assert.deepEqual(lireChoix(new URLSearchParams('periode=semaine&mois=13&du=2026-02-30&numero=0'), base), base);
  assert.equal(parametresChoix({ ...base, type: 'dates', du: '2026-01-01', au: '2026-06-30' }), 'periode=dates&du=2026-01-01&au=2026-06-30');
  assert.equal(parametresChoix(base), 'periode=toute');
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

test('rapport : aucune donnée patient (ni diagnostic, ni texte libre)', async () => {
  const vue = await vueTest((jeu) => {
    jeu.interventions[0].diagnostic = 'TEST diagnostic à ne pas montrer';
    jeu.interventions[0].difficultes = 'TEST difficultés à ne pas montrer';
    jeu.interventions[0].resultat = 'TEST résultat à ne pas montrer';
    jeu.gestes[0].commentaires = 'TEST commentaire à ne pas montrer';
  });
  const texte = JSON.stringify(contenuRapport(vue, { type: 'toute' }, { jour: JOUR }));
  assert.doesNotMatch(texte, /à ne pas montrer|TEST appendicite|TEST hernie|TEST péritonite/);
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
