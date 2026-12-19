import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normaliserBrouillon, verifierBrouillon, preparerSuppression, brouillonDepuisOperation,
} from '../../js/donnees/operations.js';
import { construireVue, actif } from '../../js/calculs/calculs.js';
import { formaterNumero, lireNumero } from '../../js/donnees/modele.js';
import { etatVide, saisir, appliquer } from './aides.js';

const JOUR = '2026-12-19';

test('numéros lisibles', () => {
  assert.equal(formaterNumero('INT', 6), 'INT-000006');
  assert.equal(formaterNumero('FIC', 1), 'FIC-001');
  assert.equal(formaterNumero('NOT', 12), 'NOT-00012');
  assert.equal(lireNumero('INT', 'INT-000006'), 6);
  assert.equal(lireNumero('INT', 'INT-00006'), null);
  assert.equal(lireNumero('INT', 'INT-000000'), null);
  assert.equal(lireNumero('STG', ' STG-001 '), 1);
});

test('vérification : champs obligatoires', () => {
  const b = normaliserBrouillon({ date: '', interventions: [{ nom: '', niveau: '' }] });
  const { erreurs } = verifierBrouillon(b, null, JOUR);
  assert.deepEqual(erreurs, ['La date est obligatoire.', "choisis l'intervention.", 'choisis le niveau de participation.']);
  const sans = verifierBrouillon(normaliserBrouillon({ date: '2026-12-01', interventions: [] }), null, JOUR);
  assert.deepEqual(sans.erreurs, ['Ajoute au moins une intervention.']);
});

test('vérification : durée, gestes, date future', () => {
  const b = normaliserBrouillon({
    date: '2027-01-05', duree: '2000',
    interventions: [{ nom: 'Appendicectomie', niveau: 'Assistance', gestes: [{ geste: '', niveau: 'Assistance', repetitions: '0' }] }],
  });
  const { erreurs } = verifierBrouillon(b, null, JOUR);
  assert.equal(erreurs.length, 3);
  const ok = normaliserBrouillon({ date: '2027-01-05', interventions: [{ nom: 'Appendicectomie', niveau: 'Assistance' }] });
  const v = verifierBrouillon(ok, null, JOUR);
  assert.deepEqual(v.erreurs, []);
  assert.equal(v.avertissements.length, 1);
  assert.match(v.avertissements[0], /futur/);
});

test('vérification : doublon possible avec une opération existante', () => {
  const etat = etatVide();
  saisir(etat, { date: '2026-12-02', interventions: [{ nom: 'Appendicectomie', niveau: 'Assistance', diagnostic: 'TEST' }] });
  const vue = construireVue(etat);
  const b = normaliserBrouillon({ date: '2026-12-02', interventions: [{ nom: 'Appendicectomie', niveau: 'Assistance', diagnostic: 'TEST' }] });
  assert.equal(verifierBrouillon(b, vue, JOUR).avertissements.length, 1);
  const autre = normaliserBrouillon({ date: '2026-12-02', interventions: [{ nom: 'Appendicectomie', niveau: 'Observation', diagnostic: 'TEST' }] });
  assert.equal(verifierBrouillon(autre, vue, JOUR).avertissements.length, 0);
  // En modifiant l'opération elle-même, ce n'est pas un doublon.
  const op = [...etat.operations.values()][0];
  const meme = normaliserBrouillon({ id: op.id, date: '2026-12-02', interventions: [{ nom: 'Appendicectomie', niveau: 'Assistance', diagnostic: 'TEST' }] });
  assert.equal(verifierBrouillon(meme, vue, JOUR).avertissements.length, 0);
});

test('enregistrement : numéros attribués dans l’ordre, jamais réutilisés', () => {
  const etat = etatVide();
  const r1 = saisir(etat, {
    date: '2026-12-08',
    interventions: [
      { nom: 'Laparotomie pour péritonite', niveau: 'Assistance', gestes: [{ geste: 'Incision cutanée', niveau: 'Assistance' }] },
      { nom: 'Kystectomie ovarienne', niveau: 'Observation' },
    ],
  });
  assert.deepEqual(r1.interventions.map((i) => i.numero), [1, 2]);
  assert.deepEqual(r1.interventions.map((i) => i.ordre), [0, 1]);
  assert.equal(r1.gestes[0].numero, 1);
  assert.equal(r1.gestes[0].interventionId, r1.interventions[0].id);
  assert.equal(r1.operation.etablissement, 'TEST Hôpital A');
  assert.ok(r1.operation.id && r1.operation.creeLe && r1.operation.supprimeLe === null);

  // Suppression puis nouvelle saisie : le numéro 3 est attribué, pas 1.
  appliquer(etat, preparerSuppression(r1.operation.id, etat, '2026-12-09T00:00:00.000Z'));
  assert.equal([...etat.interventions.values()].filter(actif).length, 0);
  assert.equal([...etat.gestes.values()].filter(actif).length, 0);
  const r2 = saisir(etat, { date: '2026-12-10', interventions: [{ nom: 'Appendicectomie', niveau: 'Assistance' }] });
  assert.equal(r2.interventions[0].numero, 3);
  assert.equal(etat.compteurs.INT, 3);
  assert.equal(etat.compteurs.GES, 1);
});

test('modification : seuls les éléments changés sont réécrits, les retirés sont supprimés en douceur', () => {
  const etat = etatVide();
  const r1 = saisir(etat, {
    date: '2026-12-08',
    interventions: [
      { nom: 'Laparotomie pour péritonite', niveau: 'Assistance', gestes: [{ geste: 'Incision cutanée', niveau: 'Assistance' }, { geste: 'Dissection', niveau: 'Assistance' }] },
      { nom: 'Kystectomie ovarienne', niveau: 'Observation' },
    ],
  }, '2026-12-08T10:00:00.000Z');
  const b = brouillonDepuisOperation(r1.operation.id, etat);
  assert.equal(b.interventions.length, 2);
  assert.equal(b.interventions[0].gestes.length, 2);
  // On retire la 2e intervention et le 2e geste, on change le niveau de la 1re.
  b.interventions = [b.interventions[0]];
  b.interventions[0].gestes = [b.interventions[0].gestes[0]];
  b.interventions[0].niveau = 'Réalisation sous supervision directe';
  const r2 = saisir(etat, b, '2026-12-09T10:00:00.000Z');
  assert.equal(r2.operations.length, 0, "l'opération n'a pas changé");
  const premiere = etat.interventions.get(r1.interventions[0].id);
  assert.equal(premiere.niveau, 'Réalisation sous supervision directe');
  assert.equal(premiere.numero, 1);
  assert.equal(premiere.modifieLe, '2026-12-09T10:00:00.000Z');
  assert.equal(premiere.creeLe, '2026-12-08T10:00:00.000Z');
  assert.ok(etat.interventions.get(r1.interventions[1].id).supprimeLe);
  const gestes = [...etat.gestes.values()];
  assert.equal(gestes.filter(actif).length, 1);
  assert.equal(gestes.find((g) => g.geste === 'Incision cutanée').modifieLe, '2026-12-08T10:00:00.000Z');
});
