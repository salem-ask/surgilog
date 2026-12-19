// Tests des règles du suivi : compétences, stages, inventaire filtré et bilan complet (données TEST).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importerFichierClasseur } from '../../js/xlsx/import.js';
import { construireVue, inventaireFiltre } from '../../js/calculs/calculs.js';
import {
  statutEvaluation, etatCompetences, evaluationsDeLaPeriode, progressionCompetences, STATUTS_EVALUATION,
} from '../../js/calculs/competences.js';
import { stagesDates, stageDe, statutStage, stagesDeLaPeriode, nomStage, datesStage, HORS_STAGE } from '../../js/calculs/stages.js';
import { contenuRapport } from '../../js/calculs/rapport.js';

const JOUR = '2026-12-19';
const VALIDE = "Validé par l'encadreur";

async function jeuTest() {
  const octets = readFileSync(new URL('../../outils/sheet/export-google-test.xlsx', import.meta.url));
  return (await importerFichierClasseur(octets, { maintenant: '2026-12-19T10:00:00.000Z' })).jeu;
}

const ev = (numero, competence, niveau, date, encadreur = null) => ({ id: `e${numero}`, numero, competence, niveau, date, encadreur, supprimeLe: null });
const stg = (numero, debut, fin, extra = {}) => ({ id: `s${numero}`, numero, debut, fin, etablissement: 'TEST Hôpital', service: `TEST Service ${numero}`, supprimeLe: null, ...extra });

test('compétences : statut de chaque évaluation, comme la colonne « Validation »', () => {
  assert.equal(statutEvaluation(ev(1, 'Sutures', VALIDE, '2026-12-03', 'TEST Dr Encadreur')), STATUTS_EVALUATION.validee);
  assert.equal(statutEvaluation(ev(2, 'Sutures', VALIDE, '2026-12-03')), STATUTS_EVALUATION.incomplete);
  assert.equal(statutEvaluation(ev(3, 'Sutures', 'Observé', '2026-12-03')), STATUTS_EVALUATION.auto);
  assert.equal(statutEvaluation(ev(4, 'Sutures', 'Observé', '2026-12-03', 'TEST Dr')), STATUTS_EVALUATION.encadreur);
  assert.equal(statutEvaluation(ev(5, 'Sutures', 'Observé', null, 'TEST Dr')), STATUTS_EVALUATION.aCompleter);
  assert.equal(statutEvaluation(ev(6, null, 'Observé', '2026-12-03')), STATUTS_EVALUATION.aCompleter);
  assert.equal(statutEvaluation(ev(7, 'Sutures', null, '2026-12-03')), STATUTS_EVALUATION.aCompleter);
  assert.equal(statutEvaluation(ev(8, null, null, null)), '');
});

test('compétences : niveau actuel = dernière évaluation complète, validation la plus ancienne', () => {
  const liste = [{ valeur: 'Sutures', categorie: 'Gestes de base' }, { valeur: 'Incision', categorie: 'Gestes de base' }, { valeur: 'Hémostase', categorie: 'Gestes de base' }];
  const evaluations = [
    ev(1, 'Sutures', 'Réalisé sous supervision', '2026-11-20', 'TEST Dr A'),
    ev(2, 'Sutures', VALIDE, '2026-12-03', 'TEST Dr A'),
    ev(3, 'Sutures', VALIDE, '2026-12-10', 'TEST Dr B'),
    ev(4, 'Incision', VALIDE, '2026-12-04'), // validation incomplète : ne compte pas
    ev(5, 'Incision', 'Observé', '2026-11-01'),
    ev(6, 'Hors liste TEST', 'Observé', '2026-12-01'),
    // Même date : la première saisie l'emporte, comme dans le classeur.
    ev(7, 'Hémostase', 'Observé', '2026-12-05'),
    ev(8, 'Hémostase', 'Connaissance théorique', '2026-12-05'),
    { ...ev(9, 'Hémostase', VALIDE, '2026-12-06', 'TEST Dr'), supprimeLe: '2026-12-07T00:00:00.000Z' },
  ];
  const etats = etatCompetences(liste, evaluations);
  assert.deepEqual(etats.map((c) => c.competence), ['Sutures', 'Incision', 'Hémostase', 'Hors liste TEST']);
  const [sutures, incision, hemostase, horsListe] = etats;
  assert.deepEqual([sutures.niveau, sutures.derniere, sutures.evaluePar, sutures.valideeLe], [VALIDE, '2026-12-10', 'TEST Dr B', '2026-12-03']);
  assert.deepEqual([incision.niveau, incision.derniere, incision.evaluePar, incision.valideeLe], ['Observé', '2026-11-01', STATUTS_EVALUATION.auto, null]);
  assert.deepEqual([hemostase.niveau, hemostase.derniere], ['Observé', '2026-12-05']);
  assert.equal(horsListe.horsListe, true);
  assert.equal(etatCompetences([{ valeur: 'Asepsie' }], []).at(0).niveau, 'Non abordé');
  assert.deepEqual(progressionCompetences(etats).map((p) => p.competences), [0, 0, 3, 0, 0, 1]);

  const periode = evaluationsDeLaPeriode(evaluations, '2026-12-01', '2026-12-31');
  assert.deepEqual(periode.map((e) => e.numero), [6, 2, 4, 7, 8, 3]);
  assert.ok(periode.every((e) => !('commentaires' in e)));
});

test('stages : rattachement des interventions et statut, comme le classeur', () => {
  const tries = stagesDates([
    stg(2, '2026-03-01', '2026-06-30'),
    stg(1, '2026-01-01', '2026-02-28'),
    stg(3, '2026-05-01', null), // sans fin : toujours en cours
    stg(4, null, '2026-12-31'), // sans début : ignoré
    { ...stg(5, '2026-01-01', '2026-12-31'), supprimeLe: '2026-02-01T00:00:00.000Z' },
  ]);
  assert.deepEqual(tries.map((s) => s.numero), [1, 2, 3]);
  assert.equal(stageDe('2026-02-10', tries).numero, 1);
  assert.equal(stageDe('2026-04-15', tries).numero, 2);
  // Chevauchement : le stage commencé le plus récemment.
  assert.equal(stageDe('2026-05-15', tries).numero, 3);
  assert.equal(stageDe('2025-12-31', tries), null);
  assert.equal(stageDe(null, tries), null);
  // Le dernier stage commencé est fini : hors stage, même si un stage plus ancien couvrait la date.
  const fini = stagesDates([stg(1, '2026-01-01', '2026-12-31'), stg(2, '2026-03-01', '2026-03-31')]);
  assert.equal(stageDe('2026-04-10', fini), null);
  // À début égal, le dernier saisi.
  assert.equal(stageDe('2026-01-05', stagesDates([stg(1, '2026-01-01', '2026-01-31'), stg(2, '2026-01-01', '2026-01-31')])).numero, 2);

  assert.equal(statutStage(stg(1, '2026-01-01', '2026-02-28'), JOUR), 'Terminé');
  assert.equal(statutStage(stg(1, '2026-12-01', null), JOUR), 'En cours');
  assert.equal(statutStage(stg(1, '2026-12-19', '2026-12-19'), JOUR), 'En cours');
  assert.equal(statutStage(stg(1, '2027-01-01', '2027-06-30'), JOUR), 'À venir');
  assert.equal(statutStage(stg(1, '2026-06-01', '2026-05-01'), JOUR), 'Dates à vérifier');
  assert.equal(statutStage(stg(1, null, null), JOUR), '');
  assert.equal(nomStage(stg(7, '2026-01-01', null)), 'STG-007 · TEST Hôpital · TEST Service 7');
  assert.equal(datesStage(stg(7, '2026-01-01', '2026-02-28')), 'du 01/01/2026 au 28/02/2026');
  assert.equal(datesStage(stg(7, '2026-01-01', null)), 'depuis le 01/01/2026');
  assert.equal(HORS_STAGE, 'Hors stage');
});

test('inventaire filtré : filtres du classeur et objectifs pas encore commencés', async () => {
  const jeu = await jeuTest();
  jeu.listes.find((e) => e.liste === 'interventions' && e.valeur === 'Thyroïdectomie').objectif = 5;
  const vue = construireVue(jeu);

  const tout = inventaireFiltre(vue, {});
  assert.equal(tout.interventions, 8);
  assert.equal(tout.realisees, 3);
  assert.equal(tout.parNiveau.reduce((t, n) => t + n, 0) + tout.sansNiveau, 8);
  const thyro = tout.groupes.find((g) => g.nom === 'Thyroïdectomie');
  assert.deepEqual([thyro.total, thyro.realisees, thyro.objectif], [0, 0, 5]);
  assert.deepEqual(tout.objectifs, { total: 2, atteints: 0 });

  const sansObjectifs = inventaireFiltre(vue, {}, { avecObjectifs: false });
  assert.equal(sansObjectifs.groupes.find((g) => g.nom === 'Thyroïdectomie'), undefined);

  const decembre = inventaireFiltre(vue, { annee: '2026', mois: '12' });
  assert.equal(decembre.interventions, 6);
  const gyneco = inventaireFiltre(vue, { specialite: 'Gynécologie et obstétrique' });
  assert.ok(gyneco.groupes.length > 0);
  assert.ok(gyneco.groupes.every((g) => g.specialite === 'Gynécologie et obstétrique'));
  assert.equal(gyneco.groupes.find((g) => g.nom === 'Thyroïdectomie'), undefined);
  const hernie = inventaireFiltre(vue, { intervention: 'Cure de hernie inguinale' });
  assert.deepEqual(hernie.groupes.map((g) => g.nom), ['Cure de hernie inguinale']);
  assert.equal(inventaireFiltre(vue, { etablissement: 'TEST inconnu' }).interventions, 0);
});

test('vue : chaque intervention est rattachée à son stage', async () => {
  const vue = construireVue(await jeuTest());
  const parDate = Object.fromEntries(vue.lignes.map((l) => [l.date, l.stage ? l.stage.numero : HORS_STAGE]));
  // Stage STG-001 du 01/11/2026 au 31/12/2026.
  assert.equal(parDate['2026-12-02'], 1);
  assert.equal(parDate['2026-11-03'], 1);
  assert.equal(parDate['2027-03-01'], HORS_STAGE);
  const { stages, horsStage } = stagesDeLaPeriode(vue.stages, vue.lignes, '2026-01-01', '2027-12-31', JOUR);
  assert.equal(stages.length, 1);
  assert.equal(stages[0].statut, 'En cours');
  assert.equal(stages[0].interventions + horsStage, vue.lignes.filter((l) => l.nom).length);
});

test('bilan complet : compétences, notes, stages, sans texte libre', async () => {
  const jeu = await jeuTest();
  jeu.evaluations[0].commentaires = 'TEST commentaire d’évaluation à ne pas montrer';
  jeu.notes[0].appris = 'TEST contenu de note à ne pas montrer';
  jeu.notes[0].questions = 'TEST question à ne pas montrer';
  jeu.stages[0].objectifs = 'TEST objectifs de stage à ne pas montrer';
  jeu.stages[0].bilan = 'TEST bilan de stage à ne pas montrer';
  jeu.fiches[0].rubriques = jeu.fiches[0].rubriques.map(() => 'TEST rubrique à ne pas montrer');
  const vue = construireVue(jeu);

  const decembre = contenuRapport(vue, { type: 'mois', annee: 2026, mois: 12 }, { jour: JOUR });
  assert.deepEqual(decembre.evaluations.map((e) => [e.competence, e.statut]), [
    ['Hémostase', STATUTS_EVALUATION.auto],
    ['Sutures', STATUTS_EVALUATION.validee],
    ['Incision', STATUTS_EVALUATION.incomplete],
  ]);
  assert.deepEqual(decembre.competences, { evaluations: 3, validees: 1 });
  assert.equal(decembre.notes, 1);
  assert.equal(decembre.fiches, 1);
  assert.equal(decembre.stages.length, 1);
  assert.equal(decembre.vide, false);

  const texte = JSON.stringify(contenuRapport(vue, { type: 'toute' }, { jour: JOUR }));
  assert.doesNotMatch(texte, /à ne pas montrer|TEST anatomie du canal inguinal/);

  // Une période sans intervention mais avec une évaluation n'est pas vide.
  jeu.evaluations.push({ ...jeu.evaluations[0], id: 'e-test', numero: 99, date: '2025-06-10' });
  const juin = contenuRapport(construireVue(jeu), { type: 'mois', annee: 2025, mois: 6 }, { jour: JOUR });
  assert.equal(juin.stats.interventions, 0);
  assert.equal(juin.vide, false);
  assert.equal(contenuRapport(construireVue(jeu), { type: 'mois', annee: 2025, mois: 7 }, { jour: JOUR }).vide, true);
});
