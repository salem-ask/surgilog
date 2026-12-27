// Tests de la sauvegarde complète JSON et de sa relecture (données fictives TEST).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  creerSauvegarde, texteSauvegarde, lireSauvegarde, nomFichierSauvegarde, resumeJeu, carnetVide,
  FORMAT_SAUVEGARDE, VERSION_FORMAT,
} from '../../js/donnees/sauvegarde.js';
import { TABLES, compteursMax, jeuVide } from '../../js/donnees/enregistrements.js';
import { preparerSuppression } from '../../js/donnees/operations.js';
import { etatVide, saisir, appliquer } from './aides.js';

const MAINTENANT = '2026-12-19T09:30:00.000Z';

/** Carnet fictif : 3 opérations, dont une supprimée, avec gestes. */
function carnetTest() {
  const etat = etatVide();
  saisir(etat, { date: '2026-11-03', interventions: [{ nom: 'Appendicectomie', niveau: 'Observation', diagnostic: 'TEST appendicite' }] });
  const r = saisir(etat, {
    date: '2026-12-02',
    duree: 75,
    interventions: [
      { nom: 'Cure de hernie inguinale', niveau: 'Réalisation sous supervision directe', gestes: [{ geste: 'Incision cutanée', niveau: 'Assistance', repetitions: 2 }] },
      { nom: 'Cholécystectomie', niveau: 'Assistance' },
    ],
  });
  saisir(etat, { date: '2026-12-10', interventions: [{ nom: 'Thyroïdectomie', niveau: 'Assistance' }] });
  appliquer(etat, preparerSuppression(r.operation.id, etat, '2026-12-15T08:00:00.000Z'));
  etat.reglages = { dateDebut: '2025-11-01', nomInterne: 'TEST Interne', modifieLe: MAINTENANT };
  return etat;
}

function jeuDepuisEtat(etat) {
  const jeu = {};
  for (const t of TABLES) jeu[t] = [...etat[t].values()];
  jeu.reglages = { ...etat.reglages };
  jeu.compteurs = { ...etat.compteurs };
  return jeu;
}

function sauvegardeTexte(jeu, options = {}) {
  return texteSauvegarde(creerSauvegarde(jeu, { versionApp: '1.0.0', versionBase: 1, maintenant: MAINTENANT, ...options }));
}

/** Modifie l'objet sauvegarde avant de le relire. */
function lireModifiee(jeu, modifier) {
  const s = creerSauvegarde(jeu, { versionApp: '1.0.0', versionBase: 1, maintenant: MAINTENANT });
  modifier(s);
  return lireSauvegarde(JSON.stringify(s), { versionBase: 1 });
}

test('nom du fichier de sauvegarde', () => {
  assert.equal(nomFichierSauvegarde('2026-12-19'), 'surgilog-sauvegarde-2026-12-19.json');
});

test('aller-retour : la restauration rend exactement le même carnet, supprimés compris', () => {
  const jeu = jeuDepuisEtat(carnetTest());
  const lu = lireSauvegarde(sauvegardeTexte(jeu), { versionBase: 1 });
  assert.deepEqual(lu.erreurs, []);
  assert.deepEqual(lu.avertissements, []);
  for (const t of TABLES) assert.deepEqual(lu.jeu[t], jeu[t], t);
  assert.deepEqual(lu.jeu.reglages, jeu.reglages);
  assert.deepEqual(lu.jeu.compteurs, jeu.compteurs);
  assert.equal(lu.infos.creeLe, MAINTENANT);
  assert.equal(lu.infos.versionApp, '1.0.0');
  // Les éléments supprimés sont bien dans le fichier.
  assert.equal(lu.jeu.operations.filter((o) => o.supprimeLe).length, 1);
  assert.equal(lu.jeu.interventions.filter((i) => i.supprimeLe).length, 2);
  assert.equal(lu.jeu.gestes.filter((g) => g.supprimeLe).length, 1);
});

test('en-tête du fichier : format, versions et avertissement', () => {
  const s = JSON.parse(sauvegardeTexte(jeuVide(MAINTENANT)));
  assert.equal(s.format, FORMAT_SAUVEGARDE);
  assert.equal(s.versionFormat, VERSION_FORMAT);
  assert.equal(s.versionBase, 1);
  assert.match(s.avertissement, /Gmail/);
});

test('résumé : éléments actifs, supprimés et période', () => {
  const r = resumeJeu(jeuDepuisEtat(carnetTest()));
  assert.equal(r.tables.operations, 2);
  assert.equal(r.tables.interventions, 2);
  assert.equal(r.tables.gestes, 0);
  assert.equal(r.supprimes, 4);
  assert.equal(r.debut, '2026-11-03');
  assert.equal(r.fin, '2026-12-10');
  assert.equal(carnetVide(jeuVide(MAINTENANT)), true);
  assert.equal(carnetVide(jeuDepuisEtat(carnetTest())), false);
});

test('refus : fichier illisible, autre fichier, version plus récente', () => {
  assert.match(lireSauvegarde('').erreurs[0], /vide/);
  assert.match(lireSauvegarde('{pas du json').erreurs[0], /illisible/);
  assert.match(lireSauvegarde('{"format":"autre"}').erreurs[0], /n’est pas une sauvegarde SURGILOG/);
  assert.match(lireSauvegarde('[1,2]').erreurs[0], /n’est pas une sauvegarde SURGILOG/);
  const jeu = jeuVide(MAINTENANT);
  const plusRecente = lireModifiee(jeu, (s) => { s.versionFormat = VERSION_FORMAT + 1; });
  assert.match(plusRecente.erreurs[0], /plus récente/);
  const basePlusRecente = lireModifiee(jeu, (s) => { s.versionBase = 2; });
  assert.match(basePlusRecente.erreurs[0], /plus récente/);
  assert.equal(basePlusRecente.jeu, null);
});

test('refus : partie manquante ou enregistrement abîmé, sans restauration partielle', () => {
  const jeu = jeuDepuisEtat(carnetTest());
  const sansGestes = lireModifiee(jeu, (s) => { delete s.donnees.gestes; });
  assert.deepEqual(sansGestes.erreurs, ['Partie manquante ou abîmée : gestes.']);
  assert.equal(sansGestes.jeu, null);

  const mauvaiseDate = lireModifiee(jeu, (s) => { s.donnees.operations[0].date = '03/11/2026'; });
  assert.match(mauvaiseDate.erreurs[0], /opérations, élément 1 \(date\) : date invalide/);

  const doubleId = lireModifiee(jeu, (s) => { s.donnees.operations.push({ ...s.donnees.operations[0] }); });
  assert.match(doubleId.erreurs[0], /identifiant en double/);

  const doubleNumero = lireModifiee(jeu, (s) => {
    const actives = s.donnees.interventions.filter((i) => !i.supprimeLe);
    actives[1].numero = actives[0].numero;
  });
  assert.match(doubleNumero.erreurs[0], /numéro 1 en double/);

  const listeInconnue = lireModifiee(jeu, (s) => { s.donnees.listes[0].liste = 'patients'; });
  assert.match(listeInconnue.erreurs[0], /liste inconnue/);

  const sansId = lireModifiee(jeu, (s) => { delete s.donnees.gestes[0].id; });
  assert.match(sansId.erreurs[0], /identifiant manquant/);
});

test('beaucoup de problèmes : la liste est raccourcie', () => {
  const jeu = jeuVide(MAINTENANT);
  const lu = lireModifiee(jeu, (s) => { for (const l of s.donnees.listes) l.valeur = ''; });
  assert.equal(lu.erreurs.length, 11);
  assert.match(lu.erreurs[10], /autre\(s\) problème\(s\)/);
});

test('un champ inconnu est ignoré (rien d’autre que les champs prévus n’entre dans la base)', () => {
  const jeu = jeuDepuisEtat(carnetTest());
  const lu = lireModifiee(jeu, (s) => { s.donnees.interventions[0].nomPatient = 'TEST'; });
  assert.deepEqual(lu.erreurs, []);
  assert.equal('nomPatient' in lu.jeu.interventions[0], false);
});

test('avertissements : liens cassés et date de début absente, tout est gardé', () => {
  const jeu = jeuDepuisEtat(carnetTest());
  const lu = lireModifiee(jeu, (s) => {
    s.donnees.interventions.find((i) => !i.supprimeLe).operationId = 'absente';
    delete s.donnees.reglages.dateDebut;
  });
  assert.deepEqual(lu.erreurs, []);
  assert.equal(lu.avertissements.length, 2);
  assert.match(lu.avertissements[0], /1 intervention\(s\) rattachée\(s\) à une opération absente/);
  assert.match(lu.avertissements[1], /date de début/);
  assert.equal(lu.jeu.reglages.dateDebut, '2026-01-01');
  assert.equal(lu.jeu.interventions.length, jeu.interventions.length);
});

test('compteurs : jamais en dessous des numéros présents, et ne reculent pas', () => {
  const jeu = jeuDepuisEtat(carnetTest());
  const lu = lireModifiee(jeu, (s) => { s.donnees.compteurs = { INT: 1 }; });
  assert.equal(lu.jeu.compteurs.INT, 4);
  assert.equal(lu.jeu.compteurs.GES, 1);
  assert.deepEqual(compteursMax({ INT: 9, GES: 2 }, { INT: 4, GES: 5, FIC: 1 }), { INT: 9, GES: 5, FIC: 1, NOT: 0, EVA: 0, STG: 0, FIN: 0 });
});

test('fichier avec marque d’ordre des octets (BOM)', () => {
  const lu = lireSauvegarde('\uFEFF' + sauvegardeTexte(jeuVide(MAINTENANT)), { versionBase: 1 });
  assert.deepEqual(lu.erreurs, []);
});
