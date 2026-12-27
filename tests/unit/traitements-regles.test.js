// Tests de la version 1.4 : traitements per et postopératoires d'une intervention, règles d'or
// d'une fiche, lecture des anciens classeurs et sauvegardes (données fictives TEST).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normaliserBrouillon, verifierBrouillon, brouillonDepuisOperation,
} from '../../js/donnees/operations.js';
import {
  normaliserFiche, verifierFiche, preparerFiche, brouillonDepuisFiche, reglesOrDe, TEXTE_MAX,
} from '../../js/donnees/carnets.js';
import { preparerFusion } from '../../js/donnees/fusion.js';
import { creerSauvegarde, texteSauvegarde, lireSauvegarde, VERSION_FORMAT } from '../../js/donnees/sauvegarde.js';
import { jeuVide } from '../../js/donnees/enregistrements.js';
import { construireVue, passeFiltres } from '../../js/calculs/calculs.js';
import { lignesCsvJournal, COLONNES_JOURNAL } from '../../js/calculs/csv.js';
import { importerFichierClasseur, importerClasseur } from '../../js/xlsx/import.js';
import { exporterClasseur } from '../../js/xlsx/export.js';
import { ouvrirClasseur } from '../../js/xlsx/classeur.js';
import { ONGLETS } from '../../js/xlsx/format.js';
import { etatVide, saisir } from './aides.js';

const MAINTENANT = '2026-12-23T10:00:00.000Z';
const lire = (chemin) => readFileSync(new URL(`../../outils/sheet/${chemin}`, import.meta.url));
const MODELE = lire('surgilog-modele.xlsx');
const GOOGLE = lire('export-google-test.xlsx');

// ------------------------------------------------------------ traitements

test('traitements : facultatifs, enregistrés avec l’intervention, relus pour la modifier', () => {
  const etat = etatVide();
  const { interventions, operation } = saisir(etat, {
    date: '2026-12-20',
    interventions: [
      { nom: 'Rétablissement de la continuité digestive', niveau: 'Assistance', traitementPer: '  TEST antibioprophylaxie  ', traitementPost: 'TEST anticoagulation\r\n10 jours', gestes: [] },
      { nom: 'Appendicectomie', niveau: 'Observation', traitementPer: '   ', gestes: [] },
    ],
  });
  const [premiere, seconde] = interventions;
  assert.equal(premiere.traitementPer, 'TEST antibioprophylaxie');
  assert.equal(premiere.traitementPost, 'TEST anticoagulation\n10 jours');
  assert.equal(seconde.traitementPer, null, 'une case vide reste vide');
  assert.equal(seconde.traitementPost, null);

  const b = brouillonDepuisOperation(operation.id, etat);
  assert.equal(b.interventions[0].traitementPer, 'TEST antibioprophylaxie');
  assert.equal(b.interventions[0].traitementPost, 'TEST anticoagulation\n10 jours');
  // Une intervention d'avant la version 1.4 (sans ces champs) se relit avec des cases vides.
  const ancienne = etat.interventions.get(seconde.id);
  delete ancienne.traitementPer;
  delete ancienne.traitementPost;
  assert.equal(brouillonDepuisOperation(operation.id, etat).interventions[1].traitementPer, null);

  // Un texte trop long pour une case du classeur est refusé.
  const long = normaliserBrouillon({
    date: '2026-12-20',
    interventions: [{ nom: 'Appendicectomie', niveau: 'Observation', traitementPost: 'x'.repeat(TEXTE_MAX + 1), gestes: [] }],
  });
  const { erreurs } = verifierBrouillon(long, null, '2026-12-23');
  assert.equal(erreurs.length, 1);
  assert.match(erreurs[0], /^traitement postopératoire : texte trop long/);
});

test('traitements : trouvés par la recherche du journal et exportés en CSV', () => {
  const etat = etatVide();
  saisir(etat, {
    date: '2026-12-20',
    interventions: [{ nom: 'Appendicectomie', niveau: 'Observation', traitementPer: 'TEST céfazoline 2 g', traitementPost: '-TEST antalgiques', gestes: [] }],
  });
  const vue = construireVue(etat);
  const ligne = vue.lignes[0];
  assert.equal(passeFiltres(ligne, { recherche: 'cefazoline' }), true, 'sans accents');
  assert.equal(passeFiltres(ligne, { recherche: 'antalgiques' }), true);
  assert.equal(passeFiltres(ligne, { recherche: 'morphine' }), false);

  const [entetes, valeurs] = lignesCsvJournal(vue.lignes, vue);
  assert.deepEqual(entetes, [...COLONNES_JOURNAL]);
  assert.equal(valeurs[COLONNES_JOURNAL.indexOf('Traitement peropératoire')], 'TEST céfazoline 2 g');
  assert.equal(valeurs[COLONNES_JOURNAL.indexOf('Traitement postopératoire')], '-TEST antalgiques');
  assert.equal(COLONNES_JOURNAL.indexOf('Traitement peropératoire'), COLONNES_JOURNAL.indexOf('Résultat et observations') + 1);
});

// ------------------------------------------------------------ règles d'or

test('règles d’or : texte libre de la fiche, rappelé pour l’intervention', () => {
  const jeu = jeuVide(MAINTENANT);
  const etat = { fiches: [], compteurs: { ...jeu.compteurs } };
  // Une fiche qui n'a que des règles d'or n'est pas « vide ».
  const b = normaliserFiche({ intervention: 'Rétablissement de la continuité digestive', reglesOr: '  TEST toujours faire le TR après\n\nTEST vérifier l’anastomose  ', rubriques: [] });
  assert.equal(b.reglesOr, 'TEST toujours faire le TR après\n\nTEST vérifier l’anastomose');
  assert.deepEqual(verifierFiche(b, etat), { erreurs: [], avertissements: [] });
  const { fiche, compteurs } = preparerFiche(b, etat, MAINTENANT);
  assert.equal(fiche.numero, 1);
  assert.equal(fiche.reglesOr, b.reglesOr);
  etat.fiches.push(fiche);
  etat.compteurs = compteurs;

  // Le rappel est trouvé sans tenir compte des accents ni des majuscules ; rien si la fiche n'en a pas.
  assert.equal(reglesOrDe('retablissement de la continuite DIGESTIVE', etat.fiches), b.reglesOr);
  assert.equal(reglesOrDe('Appendicectomie', etat.fiches), null);
  assert.equal(reglesOrDe(null, etat.fiches), null);
  assert.equal(brouillonDepuisFiche(fiche.id, etat).reglesOr, b.reglesOr);

  // Les retirer : la case redevient vide, le rappel disparaît.
  const sans = normaliserFiche({ ...brouillonDepuisFiche(fiche.id, etat), reglesOr: '   ' });
  assert.equal(sans.reglesOr, null);
  const res = preparerFiche(sans, etat, MAINTENANT);
  assert.equal(res.fiches.length, 1);
  assert.equal(reglesOrDe('Rétablissement de la continuité digestive', [res.fiche]), null);
  // Trop long pour le classeur : refusé.
  const long = normaliserFiche({ intervention: 'Appendicectomie', reglesOr: 'x'.repeat(TEXTE_MAX + 1), rubriques: [] });
  assert.match(verifierFiche(long, etat).erreurs[0], /^Règles d’or : texte trop long/);
});

// ------------------------------------------------------------ classeur

test('classeur 1.4 : les nouvelles colonnes sont exportées puis relues (U, V du registre, S des fiches)', async () => {
  const etat = etatVide();
  saisir(etat, {
    date: '2026-12-20',
    interventions: [{ nom: 'Appendicectomie', niveau: 'Observation', traitementPer: 'TEST per', traitementPost: 'TEST post', gestes: [] }],
  });
  const jeu = jeuVide(MAINTENANT);
  jeu.operations = [...etat.operations.values()];
  jeu.interventions = [...etat.interventions.values()];
  jeu.compteurs = { ...jeu.compteurs, ...etat.compteurs, FIC: 1 };
  jeu.fiches = [{ id: 'f1', numero: 1, intervention: 'Appendicectomie', rubriques: new Array(14).fill(null), reglesOr: 'TEST règle', creeLe: MAINTENANT, modifieLe: MAINTENANT, supprimeLe: null }];
  const { octets } = await exporterClasseur(MODELE, jeu, { maintenant: new Date(2026, 11, 23, 10, 0, 0) });
  const classeur = await ouvrirClasseur(octets);
  const registre = await classeur.lireOnglet(ONGLETS.registre.nom);
  assert.equal(registre.cellules.get('U1'), 'Traitement peropératoire');
  assert.equal(registre.cellules.get('V1'), 'Traitement postopératoire');
  assert.equal(registre.cellules.get('U2'), 'TEST per');
  assert.equal(registre.cellules.get('V2'), 'TEST post');
  const fiches = await classeur.lireOnglet(ONGLETS.fiches.nom);
  assert.equal(fiches.cellules.get('S1'), 'Règles d’or');
  assert.equal(fiches.cellules.get('S2'), 'TEST règle');

  const r = await importerFichierClasseur(octets, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.avertissements, []);
  assert.deepEqual(r.champsAbsents, {});
  assert.equal(r.jeu.interventions[0].traitementPer, 'TEST per');
  assert.equal(r.jeu.interventions[0].traitementPost, 'TEST post');
  assert.equal(r.jeu.fiches[0].reglesOr, 'TEST règle');
});

test('ancien classeur (sans les colonnes 1.4) : importé, et « Fusionner » garde les traitements et règles d’or de l’app', async () => {
  const r = await importerFichierClasseur(GOOGLE, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.champsAbsents, { interventions: ['traitementPer', 'traitementPost'], fiches: ['reglesOr'] });
  assert.ok(r.avertissements.some((a) => /pas de colonne « Traitement peropératoire », « Traitement postopératoire »/.test(a)));
  assert.ok(r.avertissements.some((a) => /pas de colonne « Règles d’or »/.test(a)));
  assert.ok(r.jeu.interventions.every((i) => i.traitementPer === null && i.traitementPost === null));

  // Le carnet de l'app a déjà ces numéros, avec un traitement et des règles d'or saisis dans l'app.
  const actuel = structuredClone(r.jeu);
  actuel.interventions.find((i) => i.numero === 1).traitementPer = 'TEST saisi dans l’app';
  actuel.fiches.find((f) => f.numero === 1).reglesOr = 'TEST règle saisie dans l’app';
  actuel.interventions.find((i) => i.numero === 2).diagnostic = 'TEST modifié dans l’app';

  const { jeu } = preparerFusion(actuel, r.jeu, { dateDebut: r.dateDebutLue, champsAbsents: r.champsAbsents, maintenant: MAINTENANT });
  assert.equal(jeu.interventions.find((i) => i.numero === 1).traitementPer, 'TEST saisi dans l’app');
  assert.equal(jeu.fiches.find((f) => f.numero === 1).reglesOr, 'TEST règle saisie dans l’app');
  // Les autres colonnes, présentes dans le classeur, le remplacent toujours (règle de la fusion).
  assert.equal(jeu.interventions.find((i) => i.numero === 2).diagnostic, 'TEST hernie inguinale droite');

  // Sans cette protection, la fusion aurait vidé ces cases.
  const brute = preparerFusion(actuel, r.jeu, { dateDebut: r.dateDebutLue, maintenant: MAINTENANT });
  assert.equal(brute.jeu.interventions.find((i) => i.numero === 1).traitementPer, null);
});

test('classeur : une colonne personnelle à la place d’une colonne 1.4 est ignorée, avec un avertissement', async () => {
  const classeur = await ouvrirClasseur(MODELE);
  const lireOnglet = classeur.lireOnglet;
  const modifie = {
    ...classeur,
    async lireOnglet(nom) {
      const feuille = await lireOnglet(nom);
      if (nom === ONGLETS.registre.nom) {
        feuille.lignes.get(1).set('U', 'Mon commentaire TEST');
        const ligne2 = feuille.lignes.get(2) || new Map();
        ligne2.set('B', 46010).set('C', 'Appendicectomie').set('D', 'Observation').set('U', 'TEST texte personnel');
        feuille.lignes.set(2, ligne2);
      }
      return feuille;
    },
  };
  const r = await importerClasseur(modifie, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.champsAbsents, { interventions: ['traitementPer'] });
  assert.ok(r.avertissements.some((a) => a.includes('en colonne U, l’en-tête « Traitement peropératoire » est attendu')
    && a.includes('« Mon commentaire TEST »') && a.endsWith('cette colonne n’est pas lue.')));
  assert.equal(r.jeu.interventions.length, 1);
  assert.equal(r.jeu.interventions[0].traitementPer, null);
});

// ------------------------------------------------------------ sauvegarde

test('sauvegarde : les champs de la version 1.4 sont gardés ; une sauvegarde de format 1 se relit', () => {
  assert.ok(VERSION_FORMAT >= 2);
  const etat = etatVide();
  saisir(etat, {
    date: '2026-12-20',
    interventions: [{ nom: 'Appendicectomie', niveau: 'Observation', traitementPost: 'TEST post', gestes: [] }],
  });
  const jeu = jeuVide(MAINTENANT);
  jeu.operations = [...etat.operations.values()];
  jeu.interventions = [...etat.interventions.values()];
  jeu.fiches = [{ id: 'f1', numero: 1, intervention: 'Appendicectomie', rubriques: new Array(14).fill(null), reglesOr: 'TEST règle', creeLe: MAINTENANT, modifieLe: MAINTENANT, supprimeLe: null }];
  jeu.compteurs = { ...jeu.compteurs, INT: 1, FIC: 1 };

  const s = creerSauvegarde(jeu, { versionApp: '1.4.0', versionBase: 1, maintenant: MAINTENANT });
  assert.equal(s.versionFormat, VERSION_FORMAT);
  const relue = lireSauvegarde(texteSauvegarde(s), { versionBase: 1 });
  assert.deepEqual(relue.erreurs, []);
  assert.equal(relue.jeu.interventions[0].traitementPost, 'TEST post');
  assert.equal(relue.jeu.fiches[0].reglesOr, 'TEST règle');

  // Une sauvegarde faite avec la version 1.3 (format 1, sans ces champs) se restaure, cases vides.
  const ancienne = structuredClone(s);
  ancienne.versionFormat = 1;
  for (const i of ancienne.donnees.interventions) { delete i.traitementPer; delete i.traitementPost; }
  for (const f of ancienne.donnees.fiches) delete f.reglesOr;
  const r1 = lireSauvegarde(JSON.stringify(ancienne), { versionBase: 1 });
  assert.deepEqual(r1.erreurs, []);
  assert.equal(r1.jeu.interventions[0].traitementPost, null);
  assert.equal(r1.jeu.fiches[0].reglesOr, null);

  // Un traitement qui n'est pas un texte rend la sauvegarde illisible : rien n'est restauré.
  const abimee = structuredClone(s);
  abimee.donnees.interventions[0].traitementPer = 12;
  assert.equal(lireSauvegarde(JSON.stringify(abimee), { versionBase: 1 }).jeu, null);
});
