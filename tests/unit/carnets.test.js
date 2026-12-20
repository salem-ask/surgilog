// Tests de la saisie des évaluations et des stages (données fictives TEST).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normaliserEvaluation, verifierEvaluation, preparerEvaluation, brouillonDepuisEvaluation,
  normaliserStage, verifierStage, preparerStage, brouillonDepuisStage, preparerSuppressionSimple, TEXTE_MAX,
} from '../../js/donnees/carnets.js';
import { construireVue, passeFiltres } from '../../js/calculs/calculs.js';
import { etatCompetences } from '../../js/calculs/competences.js';
import { jeuVide } from '../../js/donnees/enregistrements.js';

const JOUR = '2026-12-19';
const MAINTENANT = '2026-12-19T10:00:00.000Z';
const VALIDE = "Validé par l'encadreur";

function etatVide() {
  const jeu = jeuVide(MAINTENANT);
  return { ...jeu, compteurs: { ...jeu.compteurs, EVA: 4, STG: 1 } };
}

test('évaluation : champs obligatoires, niveau connu, date valide', () => {
  const etat = etatVide();
  const vide = verifierEvaluation(normaliserEvaluation({}), etat, JOUR);
  assert.deepEqual(vide.erreurs, ['Choisis la compétence.', 'Choisis le niveau.', 'La date est obligatoire.']);

  const inconnu = verifierEvaluation(normaliserEvaluation({ competence: 'Sutures', niveau: 'Expert', date: '2026-12-01' }), etat, JOUR);
  assert.deepEqual(inconnu.erreurs, ['Niveau inconnu.']);

  const date = verifierEvaluation(normaliserEvaluation({ competence: 'Sutures', niveau: 'Observé', date: '2026-02-30' }), etat, JOUR);
  assert.deepEqual(date.erreurs, ["La date n'est pas valide."]);

  const long = verifierEvaluation(normaliserEvaluation({
    competence: 'Sutures', niveau: 'Observé', date: '2026-12-01', commentaires: 'x'.repeat(TEXTE_MAX + 1),
  }), etat, JOUR);
  assert.equal(long.erreurs.length, 1);
  assert.match(long.erreurs[0], /trop long/);

  const ok = verifierEvaluation(normaliserEvaluation({ competence: '  Sutures ', niveau: 'Observé', date: '2026-12-01' }), etat, JOUR);
  assert.deepEqual(ok, { erreurs: [], avertissements: [] });
});

test('évaluation : avertissements (date future, validation sans encadreur) et capacité du classeur', () => {
  const etat = etatVide();
  const v = verifierEvaluation(normaliserEvaluation({ competence: 'Sutures', niveau: VALIDE, date: '2026-12-25' }), etat, JOUR);
  assert.deepEqual(v.erreurs, []);
  assert.equal(v.avertissements.length, 2);
  assert.match(v.avertissements[0], /futur/);
  assert.match(v.avertissements[1], /incomplète/);

  const avecEncadreur = verifierEvaluation(normaliserEvaluation({ competence: 'Sutures', niveau: VALIDE, date: '2026-12-01', encadreur: 'TEST Dr A' }), etat, JOUR);
  assert.deepEqual(avecEncadreur.avertissements, []);

  const plein = { ...etat, compteurs: { ...etat.compteurs, EVA: 2000 } };
  const refus = verifierEvaluation(normaliserEvaluation({ competence: 'Sutures', niveau: 'Observé', date: '2026-12-01' }), plein, JOUR);
  assert.match(refus.erreurs[0], /2000 évaluations/);
  // Une modification ne demande pas de nouveau numéro : elle reste possible.
  const modif = verifierEvaluation(normaliserEvaluation({ id: 'x', competence: 'Sutures', niveau: 'Observé', date: '2026-12-01' }), plein, JOUR);
  assert.deepEqual(modif.erreurs, []);
});

test('évaluation : nouveau numéro, modification sans nouveau numéro, suppression douce', () => {
  const etat = etatVide();
  const b = normaliserEvaluation({ competence: 'Sutures', niveau: 'Observé', date: '2026-12-01', commentaires: '  TEST  ' });
  const res = preparerEvaluation(b, etat, MAINTENANT);
  assert.equal(res.compteurs.EVA, 5);
  assert.equal(res.evaluation.numero, 5);
  assert.equal(res.evaluation.commentaires, 'TEST');
  assert.equal(res.evaluations.length, 1);
  assert.equal(res.evaluation.supprimeLe, null);
  assert.equal(etat.compteurs.EVA, 4, 'les compteurs de l’état ne sont pas modifiés');

  etat.evaluations = [res.evaluation];
  const brouillon = brouillonDepuisEvaluation(res.evaluation.id, etat);
  assert.equal(brouillon.numero, 5);

  // Rien de changé : rien à écrire.
  const pareil = preparerEvaluation(normaliserEvaluation(brouillon), etat, '2026-12-20T10:00:00.000Z');
  assert.equal(pareil.evaluations.length, 0);
  assert.equal(pareil.compteurs.EVA, 4);

  const modif = preparerEvaluation(normaliserEvaluation({ ...brouillon, niveau: VALIDE, encadreur: 'TEST Dr A' }), etat, '2026-12-20T10:00:00.000Z');
  assert.equal(modif.evaluations.length, 1);
  assert.equal(modif.evaluation.id, res.evaluation.id);
  assert.equal(modif.evaluation.numero, 5);
  assert.equal(modif.evaluation.creeLe, MAINTENANT);
  assert.equal(modif.evaluation.modifieLe, '2026-12-20T10:00:00.000Z');
  assert.equal(modif.compteurs.EVA, 4);

  etat.evaluations = [modif.evaluation];
  const etats = etatCompetences([{ valeur: 'Sutures' }], etat.evaluations);
  assert.equal(etats[0].valideeLe, '2026-12-01');

  const supp = preparerSuppressionSimple('evaluations', res.evaluation.id, etat, '2026-12-21T10:00:00.000Z');
  assert.equal(supp.length, 1);
  assert.equal(supp[0].supprimeLe, '2026-12-21T10:00:00.000Z');
  assert.equal(supp[0].numero, 5);
  etat.evaluations = supp;
  assert.equal(brouillonDepuisEvaluation(res.evaluation.id, etat), null);
  assert.deepEqual(preparerSuppressionSimple('evaluations', res.evaluation.id, etat), []);
  assert.equal(etatCompetences([{ valeur: 'Sutures' }], etat.evaluations)[0].niveau, 'Non abordé');
});

test('stage : début obligatoire, fin après le début, un lieu, chevauchements signalés', () => {
  const etat = etatVide();
  const vide = verifierStage(normaliserStage({}), etat);
  assert.deepEqual(vide.erreurs, ['La date de début est obligatoire.', 'Choisis au moins l’établissement ou le service.']);

  const inverse = verifierStage(normaliserStage({ service: 'TEST Service 2', debut: '2026-12-01', fin: '2026-11-01' }), etat);
  assert.deepEqual(inverse.erreurs, ['La date de fin est avant la date de début.']);

  etat.stages = [{
    id: 's1', numero: 1, etablissement: 'TEST Hôpital A', service: 'TEST Service 1', debut: '2026-11-01', fin: null, supprimeLe: null,
  }];
  const chevauche = verifierStage(normaliserStage({ service: 'TEST Service 2', debut: '2026-12-01' }), etat);
  assert.deepEqual(chevauche.erreurs, []);
  assert.equal(chevauche.avertissements.length, 1);
  assert.match(chevauche.avertissements[0], /STG-001/);

  const avant = verifierStage(normaliserStage({ service: 'TEST Service 2', debut: '2026-09-01', fin: '2026-10-31' }), etat);
  assert.deepEqual(avant, { erreurs: [], avertissements: [] });
  // Le stage lui-même ne se chevauche pas.
  const lui = verifierStage(normaliserStage({ id: 's1', service: 'TEST Service 1', debut: '2026-11-01' }), etat);
  assert.deepEqual(lui.avertissements, []);
});

test('stage : numéro, modification, et rattachement des interventions (filtre du journal)', () => {
  const jeu = jeuVide(MAINTENANT);
  jeu.operations = [
    { id: 'o1', date: '2026-10-15', supprimeLe: null },
    { id: 'o2', date: '2026-11-15', supprimeLe: null },
  ];
  jeu.interventions = [
    { id: 'i1', numero: 1, operationId: 'o1', ordre: 0, nom: 'Appendicectomie', niveau: 'Observation', supprimeLe: null },
    { id: 'i2', numero: 2, operationId: 'o2', ordre: 0, nom: 'Appendicectomie', niveau: 'Observation', supprimeLe: null },
  ];
  const b = normaliserStage({ etablissement: 'TEST Hôpital A', service: 'TEST Service 1', debut: '2026-11-01', objectifs: 'TEST objectifs' });
  const res = preparerStage(b, jeu, MAINTENANT);
  assert.equal(res.stage.numero, 1);
  assert.equal(res.compteurs.STG, 1);
  assert.equal(res.stage.fin, null);
  jeu.stages = [res.stage];
  jeu.compteurs = res.compteurs;

  const vue = construireVue(jeu);
  const dansStage = vue.lignes.filter((l) => passeFiltres(l, { stage: res.stage.id }));
  const hors = vue.lignes.filter((l) => passeFiltres(l, { stage: 'hors' }));
  assert.deepEqual(dansStage.map((l) => l.numero), [2]);
  assert.deepEqual(hors.map((l) => l.numero), [1]);
  assert.equal(vue.lignes.filter((l) => passeFiltres(l, { stage: 'inconnu' })).length, 0);

  // Le stage commence plus tôt : la première intervention le rejoint.
  const brouillon = brouillonDepuisStage(res.stage.id, jeu);
  assert.equal(brouillon.objectifs, 'TEST objectifs');
  const modif = preparerStage(normaliserStage({ ...brouillon, debut: '2026-10-01' }), jeu, '2026-12-20T10:00:00.000Z');
  assert.equal(modif.stage.numero, 1);
  assert.equal(modif.compteurs.STG, 1);
  jeu.stages = [modif.stage];
  assert.equal(construireVue(jeu).lignes.filter((l) => passeFiltres(l, { stage: res.stage.id })).length, 2);

  // Un stage supprimé ne rattache plus rien ; un nouveau stage prend le numéro suivant.
  jeu.stages = preparerSuppressionSimple('stages', res.stage.id, jeu);
  assert.equal(construireVue(jeu).lignes.filter((l) => passeFiltres(l, { stage: 'hors' })).length, 2);
  const nouveau = preparerStage(normaliserStage({ service: 'TEST Service 2', debut: '2026-12-01' }), jeu, MAINTENANT);
  assert.equal(nouveau.stage.numero, 2);
});
