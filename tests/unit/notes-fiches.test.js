// Tests des notes, des fiches d'interventions et de l'export CSV du journal (données fictives TEST).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normaliserNote, verifierNote, preparerNote, brouillonDepuisNote,
  normaliserFiche, verifierFiche, preparerFiche, brouillonDepuisFiche, ficheDe, rubriquesRemplies,
  preparerSuppressionSimple, TEXTE_MAX,
} from '../../js/donnees/carnets.js';
import { construireVue, passeFiltres } from '../../js/calculs/calculs.js';
import { celluleCsv, versCsv, lignesCsvJournal, csvJournal, COLONNES_JOURNAL, nomFichierCsv } from '../../js/calculs/csv.js';
import { jeuVide } from '../../js/donnees/enregistrements.js';
import { importerFichierClasseur } from '../../js/xlsx/import.js';
import { exporterClasseur } from '../../js/xlsx/export.js';

const JOUR = '2026-12-19';
const MAINTENANT = '2026-12-19T10:00:00.000Z';
const MODELE = readFileSync(new URL('../../outils/sheet/surgilog-modele.xlsx', import.meta.url));

/** Petit carnet TEST : une opération de deux interventions, une opération seule, deux gestes. */
function jeuTest() {
  const jeu = jeuVide(MAINTENANT);
  jeu.operations = [
    { id: 'o1', date: '2026-12-08', etablissement: 'TEST Hôpital A', service: 'TEST Service 1', encadreur: 'TEST Dr A', urgence: 'Urgence', duree: 90, supprimeLe: null },
    { id: 'o2', date: '2026-12-10', etablissement: 'TEST Hôpital A', service: 'TEST Service 1', duree: 30, supprimeLe: null },
  ];
  jeu.interventions = [
    { id: 'i1', numero: 1, operationId: 'o1', ordre: 0, nom: 'Appendicectomie', niveau: 'Assistance', diagnostic: 'TEST; "appendicite"\nsimple', supprimeLe: null },
    { id: 'i2', numero: 2, operationId: 'o1', ordre: 1, nom: 'Cholécystectomie', niveau: 'Observation', supprimeLe: null },
    { id: 'i3', numero: 3, operationId: 'o2', ordre: 0, nom: 'Appendicectomie', niveau: 'Réalisation sous supervision directe', resultat: '=TEST formule', supprimeLe: null },
  ];
  jeu.gestes = [
    { id: 'g1', numero: 1, interventionId: 'i1', ordre: 0, geste: 'Suture cutanée', repetitions: 3, supprimeLe: null },
    { id: 'g2', numero: 2, interventionId: 'i1', ordre: 1, geste: 'Hémostase', repetitions: null, supprimeLe: null },
  ];
  jeu.stages = [{ id: 's1', numero: 1, debut: '2026-12-09', fin: null, etablissement: 'TEST Hôpital A', service: 'TEST Service 1', supprimeLe: null }];
  jeu.compteurs = { ...jeu.compteurs, INT: 3, GES: 2, STG: 1 };
  return jeu;
}

// ---------------------------------------------------------------- notes

test('note : sujet et date obligatoires, textes trop longs, date future, capacité du classeur', () => {
  const etat = jeuVide(MAINTENANT);
  assert.deepEqual(verifierNote(normaliserNote({}), etat, JOUR).erreurs, ['Écris le sujet de la note.', 'La date est obligatoire.']);
  assert.deepEqual(verifierNote(normaliserNote({ sujet: 'TEST', date: '2026-13-01' }), etat, JOUR).erreurs, ["La date n'est pas valide."]);
  const long = verifierNote(normaliserNote({ sujet: 'TEST', date: JOUR, questions: 'x'.repeat(TEXTE_MAX + 1) }), etat, JOUR);
  assert.equal(long.erreurs.length, 1);
  assert.match(long.erreurs[0], /^Questions à approfondir : texte trop long/);
  const futur = verifierNote(normaliserNote({ sujet: 'TEST', date: '2026-12-25' }), etat, JOUR);
  assert.deepEqual(futur.erreurs, []);
  assert.match(futur.avertissements[0], /futur/);
  const plein = { ...etat, compteurs: { ...etat.compteurs, NOT: 5000 } };
  assert.match(verifierNote(normaliserNote({ sujet: 'TEST', date: JOUR }), plein, JOUR).erreurs[0], /5000 notes/);
  assert.deepEqual(verifierNote(normaliserNote({ id: 'n1', sujet: 'TEST', date: JOUR }), plein, JOUR).erreurs, []);
});

test('note : numéro NOT, lien vers une intervention, modification et suppression douce', () => {
  const jeu = jeuTest();
  // Le lien du classeur resté introuvable est gardé tant qu'aucune intervention n'est choisie.
  const b = normaliserNote({
    date: '2026-12-08', sujet: '  TEST canal inguinal ', specialite: 'Chirurgie générale',
    interventionId: null, lienTexte: 'INT-000099 · 01/01/2026 · Hernie', appris: 'TEST appris', statut: 'À réviser',
  });
  assert.equal(b.sujet, 'TEST canal inguinal');
  assert.equal(b.lienTexte, 'INT-000099 · 01/01/2026 · Hernie');
  const res = preparerNote(b, jeu, MAINTENANT);
  assert.equal(res.note.numero, 1);
  assert.equal(res.compteurs.NOT, 1);
  jeu.notes = [res.note];
  jeu.compteurs = res.compteurs;

  // On relie la note à une intervention : le texte du classeur disparaît, le numéro reste.
  const brouillon = brouillonDepuisNote(res.note.id, jeu);
  assert.equal(brouillon.appris, 'TEST appris');
  const modif = preparerNote(normaliserNote({ ...brouillon, interventionId: 'i1' }), jeu, '2026-12-20T10:00:00.000Z');
  assert.equal(modif.note.numero, 1);
  assert.equal(modif.note.interventionId, 'i1');
  assert.equal(modif.note.lienTexte, null);
  assert.equal(modif.compteurs.NOT, 1);
  assert.equal(modif.note.modifieLe, '2026-12-20T10:00:00.000Z');
  jeu.notes = modif.notes;

  // Sans changement, rien n'est réécrit.
  assert.deepEqual(preparerNote(normaliserNote(brouillonDepuisNote(res.note.id, jeu)), jeu, '2026-12-21T10:00:00.000Z').notes, []);

  jeu.notes = preparerSuppressionSimple('notes', res.note.id, jeu, '2026-12-21T10:00:00.000Z');
  assert.equal(brouillonDepuisNote(res.note.id, jeu), null);
  assert.equal(construireVue(jeu).notes.length, 0);
  assert.equal(preparerNote(normaliserNote({ sujet: 'TEST 2', date: JOUR }), jeu, MAINTENANT).note.numero, 2);
});

// ---------------------------------------------------------------- fiches

test('fiche : intervention obligatoire, une seule fiche par intervention, fiche vide signalée', () => {
  const jeu = jeuTest();
  assert.deepEqual(verifierFiche(normaliserFiche({}), jeu).erreurs, ['Choisis l’intervention décrite par cette fiche.']);
  const vide = verifierFiche(normaliserFiche({ intervention: 'Appendicectomie' }), jeu);
  assert.deepEqual(vide.erreurs, []);
  assert.match(vide.avertissements[0], /vide/);

  const b = normaliserFiche({ intervention: 'Appendicectomie', rubriques: ['TEST définition', ' ', null, 'TEST anatomie'] });
  assert.equal(b.rubriques.length, 14);
  assert.deepEqual(b.rubriques.slice(0, 4), ['TEST définition', null, null, 'TEST anatomie']);
  const res = preparerFiche(b, jeu, MAINTENANT);
  assert.equal(res.fiche.numero, 1);
  assert.equal(res.compteurs.FIC, 1);
  assert.equal(rubriquesRemplies(res.fiche), 2);
  jeu.fiches = [res.fiche];
  jeu.compteurs = res.compteurs;

  // Retrouvée sans tenir compte des accents ni des majuscules.
  assert.equal(ficheDe('APPENDICECTOMIE', jeu.fiches).id, res.fiche.id);
  assert.equal(ficheDe('Cholécystectomie', jeu.fiches), null);

  // Une 2e fiche pour la même intervention est refusée.
  const doublon = verifierFiche(normaliserFiche({ intervention: 'appendicectomie', rubriques: ['TEST'] }), jeu);
  assert.match(doublon.erreurs[0], /Une fiche existe déjà pour « appendicectomie » \(FIC-001\)/);

  // Une autre fiche ne peut pas prendre l'intervention de la première…
  const autre = preparerFiche(normaliserFiche({ intervention: 'Cholécystectomie', rubriques: ['TEST'] }), jeu, MAINTENANT);
  jeu.fiches.push(autre.fiche);
  jeu.compteurs = autre.compteurs;
  assert.equal(autre.fiche.numero, 2);
  const vol = verifierFiche(normaliserFiche({ ...brouillonDepuisFiche(autre.fiche.id, jeu), intervention: 'Appendicectomie' }), jeu);
  assert.equal(vol.erreurs.length, 1);
  // … mais deux fiches déjà en double (venues du classeur) restent modifiables.
  jeu.fiches.push({ ...res.fiche, id: 'f-double', numero: 3 });
  const double = verifierFiche(normaliserFiche({ ...brouillonDepuisFiche('f-double', jeu), rubriques: ['TEST modifié'] }), jeu);
  assert.deepEqual(double.erreurs, []);
  // La fiche retenue pour une intervention est la plus ancienne.
  assert.equal(ficheDe('Appendicectomie', jeu.fiches).numero, 1);
});

test('fiche : modification sans nouveau numéro, suppression douce, renommage de l’intervention', () => {
  const jeu = jeuTest();
  const res = preparerFiche(normaliserFiche({ intervention: 'Appendicectomie', rubriques: ['TEST'] }), jeu, MAINTENANT);
  jeu.fiches = [res.fiche];
  jeu.compteurs = res.compteurs;
  const brouillon = brouillonDepuisFiche(res.fiche.id, jeu);
  brouillon.rubriques[8] = 'TEST étapes';
  const modif = preparerFiche(normaliserFiche(brouillon), jeu, '2026-12-20T10:00:00.000Z');
  assert.equal(modif.fiche.numero, 1);
  assert.equal(modif.fiche.rubriques[8], 'TEST étapes');
  assert.equal(modif.compteurs.FIC, 1);
  jeu.fiches = modif.fiches;
  // Changer d'intervention pour une intervention sans fiche est permis.
  assert.deepEqual(verifierFiche(normaliserFiche({ ...brouillonDepuisFiche(res.fiche.id, jeu), intervention: 'Cholécystectomie' }), jeu).erreurs, []);
  jeu.fiches = preparerSuppressionSimple('fiches', res.fiche.id, jeu);
  assert.equal(ficheDe('Appendicectomie', jeu.fiches), null);
  assert.equal(preparerFiche(normaliserFiche({ intervention: 'Appendicectomie', rubriques: ['TEST'] }), jeu, MAINTENANT).fiche.numero, 2);
});

test('notes et fiches saisies dans l’app : export du classeur puis réimport identiques', async () => {
  const jeu = jeuTest();
  const n = preparerNote(normaliserNote({
    date: '2026-12-08', sujet: 'TEST note liée', interventionId: 'i2', appris: 'TEST appris', questions: 'TEST question', statut: 'En cours',
  }), jeu, MAINTENANT);
  jeu.notes = [n.note];
  jeu.compteurs = n.compteurs;
  const rubriques = Array.from({ length: 14 }, (_, i) => (i % 3 === 0 ? `TEST rubrique ${i + 1}` : null));
  const f = preparerFiche(normaliserFiche({ intervention: 'Appendicectomie', rubriques }), jeu, MAINTENANT);
  jeu.fiches = [f.fiche];
  jeu.compteurs = f.compteurs;

  const exp = await exporterClasseur(MODELE, jeu, { maintenant: new Date(2026, 11, 19, 10, 0, 0) });
  assert.deepEqual(exp.erreurs || [], []);
  const relu = (await importerFichierClasseur(exp.octets, { maintenant: MAINTENANT })).jeu;
  const note = relu.notes[0];
  assert.equal(note.numero, 1);
  assert.equal(note.sujet, 'TEST note liée');
  assert.equal(note.statut, 'En cours');
  assert.equal(note.lienTexte, null);
  assert.equal(relu.interventions.find((i) => i.id === note.interventionId).numero, 2);
  assert.equal(relu.fiches[0].intervention, 'Appendicectomie');
  assert.deepEqual(relu.fiches[0].rubriques, rubriques);
});

// ---------------------------------------------------------------- export CSV du journal

/** Lecteur CSV minimal (séparateur « ; », guillemets doublés) pour vérifier le fichier produit. */
function lireCsv(texte) {
  assert.equal(texte.charCodeAt(0), 0xFEFF, 'BOM au début du fichier');
  const lignes = [];
  let ligne = [];
  let cellule = '';
  let guillemets = false;
  const t = texte.slice(1);
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    if (guillemets) {
      if (c === '"' && t[i + 1] === '"') { cellule += '"'; i += 1; }
      else if (c === '"') guillemets = false;
      else cellule += c;
    } else if (c === '"') guillemets = true;
    else if (c === ';') { ligne.push(cellule); cellule = ''; }
    else if (c === '\r' && t[i + 1] === '\n') { ligne.push(cellule); lignes.push(ligne); ligne = []; cellule = ''; i += 1; }
    else cellule += c;
  }
  assert.equal(cellule, '', 'le fichier finit par un retour à la ligne');
  return lignes;
}

test('CSV : cases protégées (séparateur, guillemets, retours à la ligne, formules)', () => {
  assert.equal(celluleCsv(null), '');
  assert.equal(celluleCsv(45), '45');
  assert.equal(celluleCsv('Appendicectomie'), 'Appendicectomie');
  assert.equal(celluleCsv('a;b'), '"a;b"');
  assert.equal(celluleCsv('il a dit "oui"'), '"il a dit ""oui"""');
  assert.equal(celluleCsv('ligne 1\nligne 2'), '"ligne 1\nligne 2"');
  assert.equal(celluleCsv('=SOMME(A1)'), "'=SOMME(A1)");
  assert.equal(celluleCsv('+ drain'), "'+ drain");
  assert.equal(celluleCsv('-5'), "'-5");
  assert.equal(celluleCsv('@TEST'), "'@TEST");
  assert.equal(versCsv([['a', 'b'], ['c', null]]), '\uFEFFa;b\r\nc;\r\n');
  assert.equal(nomFichierCsv(JOUR), 'surgilog-journal-2026-12-19.csv');
});

test('CSV du journal : une ligne par intervention, durée sur la 1re, filtres appliqués', () => {
  const vue = construireVue(jeuTest());
  const tableau = lignesCsvJournal([...vue.lignes].reverse(), vue);
  assert.deepEqual(tableau[0], COLONNES_JOURNAL);
  const col = (nom) => COLONNES_JOURNAL.indexOf(nom);
  const [, l1, l2, l3] = tableau;
  assert.deepEqual([l1[col('N°')], l2[col('N°')], l3[col('N°')]], ['INT-000001', 'INT-000002', 'INT-000003']);
  assert.equal(l1[col('Date')], '08/12/2026');
  // Spécialité déduite de la liste des interventions, comme dans le journal.
  assert.equal(l1[col('Spécialité')], vue.lignesParId.get('i1').specialite);
  assert.ok(l1[col('Spécialité')]);
  assert.equal(l1[col('Durée (min)')], 90);
  assert.equal(l2[col('Durée (min)')], null);
  assert.equal(l1[col('Même opération que')], null);
  assert.equal(l2[col('Même opération que')], 'INT-000001 · 08/12/2026 · Appendicectomie');
  assert.equal(l2[col('Urgence ou programmée')], 'Urgence');
  assert.equal(l1[col('Stage')], 'Hors stage');
  assert.equal(l3[col('Stage')], 'STG-001 · TEST Hôpital A · TEST Service 1');
  assert.equal(l1[col('Année de formation')], 'A1');
  assert.equal(l1[col('Gestes techniques')], 'Suture cutanée (×3) · Hémostase');
  assert.equal(l2[col('Gestes techniques')], null);

  // Le fichier se relit à l'identique, textes difficiles compris.
  const relu = lireCsv(csvJournal([...vue.lignes].reverse(), vue));
  assert.equal(relu.length, 4);
  assert.ok(relu.every((l) => l.length === COLONNES_JOURNAL.length));
  assert.equal(relu[1][col('Diagnostic ou indication')], 'TEST; "appendicite"\nsimple');
  assert.equal(relu[3][col('Résultat et observations')], "'=TEST formule");

  // Filtre du journal (ici le stage) : seules les interventions affichées sont exportées.
  const dansStage = vue.lignes.filter((l) => passeFiltres(l, { stage: 's1' }));
  const filtre = lignesCsvJournal(dansStage, vue);
  assert.deepEqual(filtre.slice(1).map((l) => l[0]), ['INT-000003']);
  assert.equal(filtre[1][col('Durée (min)')], 30);
});

test('CSV du journal : vide, il ne garde que les en-têtes', () => {
  const vue = construireVue(jeuVide(MAINTENANT));
  assert.deepEqual(lignesCsvJournal([], vue), [COLONNES_JOURNAL]);
});
