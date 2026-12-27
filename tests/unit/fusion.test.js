// Tests de la fusion d'un classeur importé avec le carnet de l'app (données fictives TEST).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importerFichierClasseur } from '../../js/xlsx/import.js';
import { preparerFusion, preparerRemplacement } from '../../js/donnees/fusion.js';
import { jeuVide, TABLES, contenu, nouvelEnregistrement, elementListe } from '../../js/donnees/enregistrements.js';

const MAINTENANT = '2026-12-19T10:00:00.000Z';
const PLUS_TARD = '2026-12-20T10:00:00.000Z';

async function classeurTest() {
  const r = await importerFichierClasseur(readFileSync(new URL('../../outils/sheet/export-google-test.xlsx', import.meta.url)), { maintenant: MAINTENANT });
  return r;
}

const copie = (jeu) => structuredClone(jeu);
const itv = (jeu, n) => jeu.interventions.find((i) => i.numero === n && !i.supprimeLe) || jeu.interventions.find((i) => i.numero === n);
const opDe = (jeu, n) => jeu.operations.find((o) => o.id === itv(jeu, n).operationId);

test('fusion dans un carnet vide : tout est ajouté', async () => {
  const r = await classeurTest();
  const { jeu, resume } = preparerFusion(jeuVide(MAINTENANT), r.jeu, { dateDebut: r.dateDebutLue, maintenant: MAINTENANT });
  assert.equal(resume.interventions.ajoutes, 8);
  assert.equal(resume.gestes.ajoutes, 5);
  assert.equal(resume.operations.ajoutes, 6);
  assert.equal(resume.listes.ajoutes, 3); // TEST Hôpital A, TEST Service 1, TEST Dr Encadreur
  assert.equal(resume.listes.modifies, 1); // objectif 20 de la cure de hernie inguinale
  assert.equal(jeu.interventions.length, 8);
  assert.equal(opDe(jeu, 7), opDe(jeu, 6));
  assert.equal(jeu.gestes.find((g) => g.numero === 1).interventionId, itv(jeu, 2).id);
  assert.equal(jeu.notes[0].interventionId, itv(jeu, 2).id);
  assert.deepEqual(jeu.compteurs, { INT: 8, GES: 5, FIC: 1, NOT: 1, EVA: 4, STG: 1, FIN: 0 });
});

test('fusion du même classeur une 2e fois : rien ne change', async () => {
  const r = await classeurTest();
  const premier = preparerFusion(jeuVide(MAINTENANT), r.jeu, { dateDebut: r.dateDebutLue, maintenant: MAINTENANT }).jeu;
  const { jeu, resume } = preparerFusion(copie(premier), r.jeu, { dateDebut: r.dateDebutLue, maintenant: PLUS_TARD });
  assert.equal(resume.interventions.identiques, 8);
  assert.equal(resume.interventions.remplaces, 0);
  assert.equal(resume.interventions.ajoutes, 0);
  assert.equal(resume.operations.ajoutes, 0);
  assert.equal(resume.gestes.identiques, 5);
  assert.equal(resume.listes.ajoutes, 0);
  assert.deepEqual(jeu, premier);
});

test('fusion : le classeur remplace les numéros déjà présents, le reste de l’app est gardé', async () => {
  const r = await classeurTest();
  const app = copie(preparerFusion(jeuVide(MAINTENANT), r.jeu, { maintenant: MAINTENANT }).jeu);
  // Dans l'app : INT-000001 modifié, INT-000002 supprimé, INT-000009 ajouté dans l'opération de INT-000006,
  // un établissement en plus, une date de début différente.
  itv(app, 1).niveau = 'Assistance';
  const idInt1 = itv(app, 1).id;
  itv(app, 2).supprimeLe = MAINTENANT;
  const op6 = opDe(app, 6);
  app.interventions.push(nouvelEnregistrement({ numero: 9, operationId: op6.id, ordre: 3, nom: 'Césarienne', niveau: 'Assistance', diagnostic: null, difficultes: null, resultat: null }, MAINTENANT));
  app.listes.push(nouvelEnregistrement(elementListe('etablissements', { valeur: 'TEST Clinique B' }, 1), MAINTENANT));
  app.reglages.dateDebut = '2025-11-01';
  app.compteurs.INT = 12;

  const { jeu, resume } = preparerFusion(app, r.jeu, { dateDebut: r.dateDebutLue, maintenant: PLUS_TARD });
  assert.equal(itv(jeu, 1).niveau, 'Observation');
  assert.equal(itv(jeu, 1).id, idInt1);
  assert.equal(itv(jeu, 1).modifieLe, PLUS_TARD);
  assert.equal(itv(jeu, 2).supprimeLe, null);
  // INT-000006 à 8 changent d'opération (INT-000009 n'en fait pas partie dans le classeur) : remplacées aussi.
  assert.equal(resume.interventions.remplaces, 4);
  assert.equal(resume.interventions.repris, 1);
  assert.deepEqual(resume.interventions.numerosRemplaces, [1, 2, 6, 7, 8]);
  // INT-000009 reste dans son opération ; INT-000006 à 8 forment une nouvelle opération.
  assert.equal(itv(jeu, 9).operationId, op6.id);
  assert.notEqual(opDe(jeu, 6).id, op6.id);
  assert.equal(opDe(jeu, 7), opDe(jeu, 6));
  assert.equal(jeu.interventions.filter((i) => !i.supprimeLe).length, 9);
  // Rien n'est supprimé.
  assert.equal(jeu.listes.filter((l) => l.liste === 'etablissements').map((l) => l.valeur).join(), 'TEST Hôpital A,TEST Clinique B');
  assert.deepEqual(resume.dateDebut, { avant: '2025-11-01', apres: '2026-01-01' });
  assert.equal(jeu.compteurs.INT, 12);
});

test('fusion : une opération de l’app entièrement reprise garde son identifiant, une opération vidée est retirée', async () => {
  const r = await classeurTest();
  const app = copie(preparerFusion(jeuVide(MAINTENANT), r.jeu, { maintenant: MAINTENANT }).jeu);
  const op6 = opDe(app, 6);
  op6.duree = 120;
  // INT-000001 seul dans une autre opération de l'app → il revient dans son opération du classeur.
  const op1 = opDe(app, 1);
  const { jeu, resume } = preparerFusion(app, r.jeu, { maintenant: PLUS_TARD });
  assert.equal(opDe(jeu, 6).id, op6.id);
  assert.equal(opDe(jeu, 6).duree, 90);
  assert.equal(opDe(jeu, 1).id, op1.id);
  assert.equal(resume.operationsVides, 0);

  // Regroupement différent : dans l'app, INT-000002 et INT-000003 sont dans la même opération,
  // le classeur les sépare. L'opération de l'app est gardée pour l'une, une nouvelle est créée pour l'autre.
  const app2 = copie(app);
  itv(app2, 3).operationId = itv(app2, 2).operationId;
  const opSeule3 = jeu.operations.find((o) => o.id === itv(app, 3).operationId);
  app2.operations = app2.operations.filter((o) => o.id !== opSeule3.id);
  const f = preparerFusion(app2, r.jeu, { maintenant: PLUS_TARD });
  assert.notEqual(opDe(f.jeu, 2).id, opDe(f.jeu, 3).id);
  assert.equal(f.jeu.operations.filter((o) => !o.supprimeLe).length, 6);
});

test('remplacer : le carnet devient celui du classeur, le nom de l’interne est gardé', async () => {
  const r = await classeurTest();
  const app = jeuVide(MAINTENANT);
  app.reglages.nomInterne = 'TEST Interne';
  const jeu = preparerRemplacement(app, r.jeu);
  assert.equal(jeu.reglages.nomInterne, 'TEST Interne');
  for (const t of TABLES) assert.equal(jeu[t].length, r.jeu[t].length, t);
  assert.deepEqual(contenu('interventions', jeu.interventions[0]), contenu('interventions', r.jeu.interventions[0]));
});
