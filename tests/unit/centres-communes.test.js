// Tests de la version 1.7 : centre (hôpital) de chaque ligne d'argent, trouvé d'après le journal,
// et commune des établissements (bilans, filtres, CSV, sauvegarde, classeur). Données fictives TEST.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normaliserFinance, verifierFinance, preparerFinance, brouillonDepuisFinance } from '../../js/donnees/finances.js';
import { lignesFinances, totauxFinances, lignesCsvFinances, COLONNES_FINANCES } from '../../js/calculs/finances.js';
import {
  repartirCentimes, contexteCentres, centresDeLaLigne, parCentre, parCommune, partsDesLignes, texteCentres, communesDe,
  partsValides, CENTRE_NON_PRECISE, COMMUNE_NON_PRECISEE,
} from '../../js/calculs/centres.js';
import { construireVue, passeFiltres, statistiques, avecCommune, indexCommunes } from '../../js/calculs/calculs.js';
import { lignesCsvJournal, COLONNES_JOURNAL } from '../../js/calculs/csv.js';
import { lireZip, ecrireZip, extraireTexte } from '../../js/xlsx/zip.js';
import { preparerAjout, preparerModification, compterUtilisations, elementsDe } from '../../js/donnees/listes.js';
import { TABLES, nouvelEnregistrement, garderAbsents } from '../../js/donnees/enregistrements.js';
import { preparerFusion, preparerRemplacement } from '../../js/donnees/fusion.js';
import { creerSauvegarde, texteSauvegarde, lireSauvegarde, VERSION_FORMAT } from '../../js/donnees/sauvegarde.js';
import { importerFichierClasseur } from '../../js/xlsx/import.js';
import { exporterClasseur } from '../../js/xlsx/export.js';
import { ouvrirClasseur } from '../../js/xlsx/classeur.js';
import { ONGLETS, PARAMETRES } from '../../js/xlsx/format.js';
import { etatVide, saisir, appliquer } from './aides.js';

const MAINTENANT = '2026-12-29T09:00:00.000Z';
const JOUR = '2026-12-29';
const MODELE = readFileSync(new URL('../../outils/sheet/surgilog-modele.xlsx', import.meta.url));
const espaces = (t) => t.replace(/[\u00a0\u202f]/g, ' ');

const brouillon = (champs) => ({
  id: null, sorte: 'Dépense', montantTexte: '60000', monnaie: 'CDF', approximatif: false, precision: 'Jour',
  date: '2026-12-16', mois: null, moisDebut: null, moisFin: null, categorie: 'Transport', personne: null,
  interventionIds: [], liensTexte: [], note: null, centres: null, partsTexte: [], ...champs,
});

function noter(etat, champs) {
  const b = normaliserFinance(brouillon(champs));
  const { erreurs } = verifierFinance(b, etat, JOUR);
  assert.deepEqual(erreurs, []);
  const res = preparerFinance(b, etat, MAINTENANT);
  appliquer(etat, res);
  return res.finance;
}

function ajouterEtablissement(etat, valeur, commune) {
  const el = preparerAjout(etat, 'etablissements', { valeur, commune }, MAINTENANT);
  appliquer(etat, { listes: [el] });
  return el;
}

function jeuDe(etat) {
  const jeu = {};
  for (const t of TABLES) jeu[t] = [...etat[t].values()];
  jeu.reglages = { ...etat.reglages };
  jeu.compteurs = { ...etat.compteurs };
  return jeu;
}

/**
 * Décembre 2026 : Hôpital A les 2, 5 et 8 ; Hôpital B les 14, 15 et 16 ; Centre C les 16 et 20.
 * A et C sont dans la commune 1, B dans la commune 2. Un stage à l'Hôpital A du 01/11 au 31/12.
 */
function etatTroisCentres() {
  const etat = etatVide();
  ajouterEtablissement(etat, 'TEST Hôpital A', 'TEST Commune 1');
  ajouterEtablissement(etat, 'TEST Hôpital B', 'TEST Commune 2');
  ajouterEtablissement(etat, 'TEST Centre C', 'TEST Commune 1');
  ajouterEtablissement(etat, 'TEST Clinique D', null);
  const op = (date, etablissement, nom = 'Appendicectomie') => saisir(etat, { date, etablissement, interventions: [{ nom, niveau: 'Assistance' }] });
  for (const d of ['02', '05', '08']) op(`2026-12-${d}`, 'TEST Hôpital A');
  for (const d of ['14', '15', '16']) op(`2026-12-${d}`, 'TEST Hôpital B', 'Cure de hernie inguinale');
  for (const d of ['16', '20']) op(`2026-12-${d}`, 'TEST Centre C', 'Thyroïdectomie');
  const stage = nouvelEnregistrement({
    numero: 1, etablissement: 'TEST Hôpital A', service: 'TEST Service 1', specialite: null, encadreur: null,
    debut: '2026-11-01', fin: '2026-12-31', objectifs: null, bilan: null,
  }, MAINTENANT);
  appliquer(etat, { stages: [stage] });
  return etat;
}

const parties = (res) => res.parts.map((p) => [p.centre, p.centimes, p.estime]);

function contexte(etat) {
  const vue = construireVue(etat);
  return { vue, ctx: contexteCentres(vue), lignes: lignesFinances(etat.finances, vue.stages) };
}

// ------------------------------------------------------------ partage

test('partage : la somme des parts fait toujours le montant ; CDF sans centimes ; plus grands restes', () => {
  assert.deepEqual(repartirCentimes(6000000, [['A', 3], ['B', 3], ['C', 2]], 100), [['A', 2250000], ['B', 2250000], ['C', 1500000]]);
  // 10 000 CDF en trois : 3 334 + 3 333 + 3 333 (francs entiers).
  assert.deepEqual(repartirCentimes(1000000, [['A', 1], ['B', 1], ['C', 1]], 100), [['A', 333400], ['B', 333300], ['C', 333300]]);
  // 1 USD en trois : au cent près.
  assert.deepEqual(repartirCentimes(100, [['A', 1], ['B', 1], ['C', 1]], 1), [['A', 34], ['B', 33], ['C', 33]]);
  // Un montant CDF qui aurait des centimes (ancien classeur) : le reste va à la 1re part.
  assert.deepEqual(repartirCentimes(1050, [['A', 1], ['B', 1]], 100), [['A', 550], ['B', 500]]);
  // Poids nuls : parts égales.
  assert.deepEqual(repartirCentimes(400, [['A', 0], ['B', 0]], 1), [['A', 200], ['B', 200]]);
  for (let total = 0; total < 3000; total += 37) {
    const parts = repartirCentimes(total * 100, [['A', 5], ['B', 3], ['C', 1], ['D', 1]], 100);
    assert.equal(parts.reduce((t, [, c]) => t + c, 0), total * 100);
    assert.ok(parts.every(([, c]) => c % 100 === 0));
  }
});

// ------------------------------------------------------------ centre d'une ligne

test('centre d’une ligne : d’après le journal (jour, mois), les interventions liées, le stage, sinon non précisé', () => {
  const etat = etatTroisCentres();
  const vue = construireVue(etat);
  const itvC = vue.lignes.find((l) => l.etablissement === 'TEST Centre C' && l.date === '2026-12-20');
  const f = {
    jourUnCentre: noter(etat, { date: '2026-12-08', montantTexte: '5000' }),
    jourDeuxCentres: noter(etat, { date: '2026-12-16', montantTexte: '10000' }),
    mois: noter(etat, { precision: 'Mois', mois: '2026-12', date: null, montantTexte: '60000', approximatif: true }),
    lieeC: noter(etat, { date: '2026-12-16', montantTexte: '3000', interventionIds: [itvC.id] }),
    stage: noter(etat, { date: '2026-12-22', sorte: 'Reçu', montantTexte: '20', monnaie: 'USD', categorie: null }),
    aucun: noter(etat, { date: '2027-02-10', montantTexte: '700' }),
  };
  const { ctx, lignes } = contexte(etat);
  const de = (fin) => centresDeLaLigne(lignes.find((l) => l.id === fin.id), ctx);

  assert.equal(de(f.jourUnCentre).origine, 'journal');
  assert.deepEqual(parties(de(f.jourUnCentre)), [['TEST Hôpital A', 500000, false]]);
  // Deux centres le même jour : parts égales, estimées ; dans l'ordre de la liste des établissements.
  assert.deepEqual(parties(de(f.jourDeuxCentres)), [['TEST Hôpital B', 500000, true], ['TEST Centre C', 500000, true]]);
  // Un mois : selon les jours opérés (A 3, B 3, C 2).
  assert.deepEqual(parties(de(f.mois)), [['TEST Hôpital A', 2250000, true], ['TEST Hôpital B', 2250000, true], ['TEST Centre C', 1500000, true]]);
  // Une intervention liée l'emporte sur le journal du jour.
  assert.equal(de(f.lieeC).origine, 'interventions');
  assert.deepEqual(parties(de(f.lieeC)), [['TEST Centre C', 300000, false]]);
  // Aucune opération ce jour-là : le centre du stage.
  assert.equal(de(f.stage).origine, 'stage');
  assert.deepEqual(parties(de(f.stage)), [['TEST Hôpital A', 2000, false]]);
  // Ni opération ni stage : « Centre non précisé ».
  assert.equal(de(f.aucun).origine, 'aucun');
  assert.deepEqual(parties(de(f.aucun)), [[null, 70000, false]]);
  assert.equal(texteCentres(de(f.aucun), f.aucun), null);

  // Textes : un centre avec sa commune ; plusieurs avec leur part (≈).
  assert.equal(texteCentres(de(f.jourUnCentre), f.jourUnCentre, { communes: ctx.communes }), 'TEST Hôpital A (TEST Commune 1)');
  assert.equal(espaces(texteCentres(de(f.mois), f.mois)), 'TEST Hôpital A (≈ 22 500 CDF), TEST Hôpital B (≈ 22 500 CDF), TEST Centre C (≈ 15 000 CDF)');
  assert.deepEqual(communesDe(de(f.mois)), ['TEST Commune 1', 'TEST Commune 2']);
});

test('centres choisis : avec les montants de chacun, ou à parts égales ; montants faux refusés', () => {
  const etat = etatTroisCentres();
  // Le total des montants doit faire le montant de la ligne.
  const faux = normaliserFinance(brouillon({ montantTexte: '45000', centres: ['TEST Hôpital A', 'TEST Hôpital B'], partsTexte: ['30000', '10000'] }));
  assert.match(espaces(verifierFinance(faux, etat, JOUR).erreurs.join(' ')), /font 40 000 CDF : il faut 45 000 CDF/);
  const incomplet = normaliserFinance(brouillon({ montantTexte: '45000', centres: ['TEST Hôpital A', 'TEST Hôpital B'], partsTexte: ['30000', ''] }));
  assert.match(verifierFinance(incomplet, etat, JOUR).erreurs.join(' '), /montant de chaque centre, ou d’aucun/);

  const avecMontants = noter(etat, { montantTexte: '45000', centres: ['TEST Hôpital A', 'TEST Hôpital B', 'TEST Hôpital A'], partsTexte: ['30000', '15 000', '1'] });
  assert.deepEqual(avecMontants.centres, ['TEST Hôpital A', 'TEST Hôpital B']);
  assert.deepEqual(avecMontants.partsCentres, [30000, 15000]);
  const egales = noter(etat, { montantTexte: '45000', centres: ['TEST Centre C', 'TEST Clinique D'], partsTexte: [] });
  assert.deepEqual(egales.centres, ['TEST Centre C', 'TEST Clinique D']);
  assert.equal(egales.partsCentres, null);
  const un = noter(etat, { date: '2026-12-02', montantTexte: '45000', centres: ['TEST Clinique D'], partsTexte: ['45000'] });
  assert.equal(un.partsCentres, null);
  const auto = noter(etat, { centres: [], partsTexte: [] });
  assert.equal(auto.centres, null);

  const { ctx, lignes } = contexte(etat);
  const de = (fin) => centresDeLaLigne(lignes.find((l) => l.id === fin.id), ctx);
  assert.equal(de(avecMontants).origine, 'choisi');
  assert.deepEqual(parties(de(avecMontants)), [['TEST Hôpital A', 3000000, false], ['TEST Hôpital B', 1500000, false]]);
  assert.deepEqual(parties(de(egales)), [['TEST Centre C', 2250000, true], ['TEST Clinique D', 2250000, true]]);
  // Le choix l'emporte sur le journal (le 02/12, l'interne était à l'Hôpital A).
  assert.deepEqual(parties(de(un)), [['TEST Clinique D', 4500000, false]]);
  assert.equal(de(auto).origine, 'journal');
  // Des montants qui ne font plus le total (montant changé dans le classeur) : parts égales.
  assert.equal(partsValides({ ...avecMontants, montant: 50000 }), null);

  // La saisie se relit telle quelle.
  const relu = brouillonDepuisFinance(avecMontants.id, etat);
  assert.deepEqual(relu.centres, ['TEST Hôpital A', 'TEST Hôpital B']);
  assert.deepEqual(relu.partsTexte.map(espaces), ['30000', '15000']);
});

// ------------------------------------------------------------ répartitions

test('par centre et par commune : chaque ligne compte une fois, partagée ; le total ne change pas', () => {
  const etat = etatTroisCentres();
  noter(etat, { precision: 'Mois', mois: '2026-12', date: null, montantTexte: '60000', approximatif: false });
  noter(etat, { date: '2026-12-16', montantTexte: '10000' });
  noter(etat, { date: '2026-12-20', sorte: 'Payé pour moi', montantTexte: '15', monnaie: 'USD' });
  noter(etat, { date: '2027-02-10', montantTexte: '700' });
  noter(etat, { date: '2026-12-21', montantTexte: '25000', centres: ['TEST Clinique D'] });
  const { vue, ctx, lignes } = contexte(etat);
  const comptees = lignes.filter((l) => l.complete);
  const total = totauxFinances(comptees);

  const centres = parCentre(comptees, ctx, vue.listes.etablissements.map((e) => e.valeur));
  assert.deepEqual(centres.map((r) => r.libelle), [
    'TEST Hôpital A (TEST Commune 1)', 'TEST Hôpital B (TEST Commune 2)', 'TEST Centre C (TEST Commune 1)', 'TEST Clinique D', CENTRE_NON_PRECISE,
  ]);
  const somme = (rs, cle, m) => rs.reduce((t, r) => t + r[cle][m].c, 0);
  assert.equal(somme(centres, 'depense', 'CDF'), total.depense.CDF.c);
  assert.equal(somme(centres, 'payePourMoi', 'USD'), total.payePourMoi.USD.c);
  const parNom = Object.fromEntries(centres.map((r) => [r.cle, r]));
  assert.equal(parNom['TEST Hôpital A'].depense.CDF.c, 2250000);
  assert.equal(parNom['TEST Hôpital B'].depense.CDF.c, 2250000 + 500000);
  assert.equal(parNom['TEST Centre C'].depense.CDF.c, 1500000 + 500000);
  assert.equal(parNom['TEST Centre C'].payePourMoi.USD.c, 1500);
  assert.equal(parNom['TEST Clinique D'].depense.CDF.c, 2500000);
  assert.equal(parNom[CENTRE_NON_PRECISE].depense.CDF.c, 70000);
  // Une part calculée par l'app est une estimation (≈) ; une ligne d'un seul centre ne l'est pas.
  assert.equal(parNom['TEST Hôpital A'].depense.CDF.approx, true);
  assert.equal(parNom['TEST Clinique D'].depense.CDF.approx, false);
  assert.equal(partsDesLignes(comptees, ctx).length, 3 + 2 + 1 + 1 + 1);

  const communes = parCommune(comptees, ctx);
  assert.deepEqual(communes.map((r) => r.cle), ['TEST Commune 1', 'TEST Commune 2', COMMUNE_NON_PRECISEE, CENTRE_NON_PRECISE]);
  assert.equal(communes[0].depense.CDF.c, 2250000 + 1500000 + 500000);
  assert.equal(somme(communes, 'depense', 'CDF'), total.depense.CDF.c);

  // Sans aucune commune notée : pas de répartition par commune.
  for (const e of etat.listes.values()) if (e.liste === 'etablissements') etat.listes.set(e.id, { ...e, commune: null });
  const sansCommune = contexte(etat);
  assert.deepEqual(parCommune(sansCommune.lignes.filter((l) => l.complete), sansCommune.ctx), []);
});

test('CSV des finances : colonnes « Centres » et « Communes »', () => {
  const etat = etatTroisCentres();
  noter(etat, { precision: 'Mois', mois: '2026-12', date: null, montantTexte: '60000' });
  const { ctx, lignes } = contexte(etat);
  const tab = lignesCsvFinances(lignes, () => [], (l) => {
    const r = centresDeLaLigne(l, ctx);
    return [texteCentres(r, l.f, { separateur: ' ; ' }), communesDe(r).join(' ; ')];
  });
  const i = COLONNES_FINANCES.indexOf('Centres');
  assert.equal(COLONNES_FINANCES[i + 1], 'Communes');
  assert.equal(espaces(tab[1][i]), 'TEST Hôpital A (≈ 22 500 CDF) ; TEST Hôpital B (≈ 22 500 CDF) ; TEST Centre C (≈ 15 000 CDF)');
  assert.equal(tab[1][i + 1], 'TEST Commune 1 ; TEST Commune 2');
});

// ------------------------------------------------------------ commune des établissements

test('commune : dans le journal, les filtres, les bilans et le CSV du journal', () => {
  const etat = etatTroisCentres();
  saisir(etat, { date: '2026-12-21', etablissement: 'TEST Hôpital hors liste', interventions: [{ nom: 'Appendicectomie', niveau: 'Assistance' }] });
  const vue = construireVue(etat);
  assert.equal(avecCommune('TEST Hôpital B', vue.communes), 'TEST Hôpital B (TEST Commune 2)');
  assert.equal(avecCommune('TEST Clinique D', vue.communes), 'TEST Clinique D');
  // Comparaison sans majuscules ni espaces autour.
  assert.equal(indexCommunes({ etablissements: [{ valeur: ' TEST Hôpital B ', commune: ' TEST Commune 2 ' }] }).get('test hôpital b'), 'TEST Commune 2');
  const b = vue.lignes.find((l) => l.etablissement === 'TEST Hôpital B');
  assert.equal(b.commune, 'TEST Commune 2');
  assert.equal(vue.lignes.find((l) => l.etablissement === 'TEST Hôpital hors liste').commune, null);
  assert.equal(vue.lignes.filter((l) => passeFiltres(l, { commune: 'TEST Commune 1' })).length, 5);
  // La recherche du journal trouve aussi la commune.
  const lignesB = vue.lignes.filter((l) => l.etablissement === 'TEST Hôpital B');
  assert.ok(lignesB.every((l) => passeFiltres(l, { recherche: 'TEST Commune 2' })));

  const stats = statistiques(vue, '2026-01-01', '2027-12-31');
  assert.equal(stats.communes, 2);
  assert.deepEqual(stats.parEtablissement.map((g) => [g.cle, g.commune]), [
    ['TEST Hôpital A', 'TEST Commune 1'], ['TEST Hôpital B', 'TEST Commune 2'], ['TEST Centre C', 'TEST Commune 1'], ['TEST Hôpital hors liste', null],
  ]);
  assert.deepEqual(stats.parCommune.map((g) => [g.cle, g.interventions]), [['TEST Commune 1', 5], ['TEST Commune 2', 3], ['(commune non renseignée)', 1]]);

  const csv = lignesCsvJournal(vue.lignes, vue);
  const i = COLONNES_JOURNAL.indexOf('Commune');
  assert.equal(COLONNES_JOURNAL[i - 1], 'Établissement');
  assert.ok(csv.some((l) => l[i - 1] === 'TEST Hôpital B' && l[i] === 'TEST Commune 2'));
});

test('renommer un établissement : ses opérations, ses stages et les centres choisis des finances suivent', () => {
  const etat = etatTroisCentres();
  const f = noter(etat, { montantTexte: '3000', centres: ['TEST Hôpital B', 'TEST Centre C'], partsTexte: ['1000', '2000'] });
  const b = elementsDe(etat, 'etablissements').find((e) => e.valeur === 'TEST Hôpital B');
  assert.equal(compterUtilisations(etat, 'etablissements', 'TEST Hôpital B'), 4);
  const modifs = preparerModification(etat, b, { valeur: 'TEST Hôpital B2', commune: 'TEST Commune 3' }, MAINTENANT);
  assert.deepEqual(modifs.finances.map((x) => x.centres), [['TEST Hôpital B2', 'TEST Centre C']]);
  assert.deepEqual(modifs.finances[0].partsCentres, [1000, 2000]);
  assert.equal(modifs.operations.length, 3);
  assert.equal(modifs.listes.find((e) => e.id === b.id).commune, 'TEST Commune 3');
  appliquer(etat, modifs);
  assert.equal(etat.finances.get(f.id).centres[0], 'TEST Hôpital B2');
  assert.equal(construireVue(etat).communes.get('test hôpital b2'), 'TEST Commune 3');
});

// ------------------------------------------------------------ sauvegarde

test('sauvegarde (format 5) : communes et centres choisis gardés ; format 4 relu, l’app garde ses communes', () => {
  assert.equal(VERSION_FORMAT, 5);
  const etat = etatTroisCentres();
  noter(etat, { montantTexte: '3000', centres: ['TEST Hôpital B', 'TEST Centre C'], partsTexte: ['1000', '2000'] });
  const jeu = jeuDe(etat);
  const texte = texteSauvegarde(creerSauvegarde(jeu, { versionApp: '1.7.0', versionBase: 2, maintenant: MAINTENANT }));
  const lu = lireSauvegarde(texte, { versionBase: 2 });
  assert.deepEqual(lu.erreurs, []);
  assert.equal(lu.absents.communes, false);
  assert.deepEqual(lu.jeu.finances[0].centres, ['TEST Hôpital B', 'TEST Centre C']);
  assert.deepEqual(lu.jeu.finances[0].partsCentres, [1000, 2000]);
  assert.equal(lu.jeu.listes.find((e) => e.valeur === 'TEST Hôpital B').commune, 'TEST Commune 2');

  // Une sauvegarde de la version 1.6 (format 4) n'a pas de communes : l'app garde les siennes.
  const ancienne = JSON.parse(texte);
  ancienne.versionFormat = 4;
  for (const e of ancienne.donnees.listes) delete e.commune;
  for (const f of ancienne.donnees.finances) { delete f.centres; delete f.partsCentres; }
  const luAncienne = lireSauvegarde(JSON.stringify(ancienne), { versionBase: 2 });
  assert.deepEqual(luAncienne.erreurs, []);
  assert.equal(luAncienne.absents.communes, true);
  assert.equal(luAncienne.jeu.finances[0].centres, null);
  const restaure = garderAbsents(jeu, luAncienne.jeu, luAncienne.absents);
  assert.equal(restaure.listes.find((e) => e.valeur === 'TEST Hôpital B').commune, 'TEST Commune 2');

  // Valeur abîmée : rien n'est restauré.
  const abimee = JSON.parse(texte);
  abimee.donnees.finances[0].partsCentres = [1000, -5];
  assert.match(lireSauvegarde(JSON.stringify(abimee), { versionBase: 2 }).erreurs.join(' '), /montants invalides/);
  // Une app 1.6 (format 4) refuserait ce fichier : il vient d'une version plus récente.
  const future = JSON.parse(texte);
  future.versionFormat = VERSION_FORMAT + 1;
  assert.ok(lireSauvegarde(JSON.stringify(future), { versionBase: 2 }).erreurs.length);
});

// ------------------------------------------------------------ classeur

test('classeur : commune (09 Paramètres, AA) et centres choisis (10 Finances, N) font l’aller-retour', async () => {
  const etat = etatTroisCentres();
  noter(etat, { montantTexte: '3000', centres: ['TEST Hôpital B', 'TEST Centre C'], partsTexte: ['1000', '2000'] });
  noter(etat, { date: '2026-12-05', montantTexte: '5', monnaie: 'USD', centres: ['TEST Clinique D'] });
  noter(etat, { date: '2026-12-08', montantTexte: '700' });
  const jeu = jeuDe(etat);
  const { octets, erreurs } = await exporterClasseur(MODELE, jeu, { maintenant: new Date(MAINTENANT) });
  assert.deepEqual(erreurs, []);
  const classeur = await ouvrirClasseur(octets);
  const fin = await classeur.lireOnglet(ONGLETS.finances.nom);
  assert.equal(fin.cellules.get('N1'), 'Centres choisis (vide : d’après le registre)');
  assert.equal(fin.cellules.get('N2'), 'TEST Hôpital B : 1000\nTEST Centre C : 2000');
  assert.equal(fin.cellules.get('N3'), 'TEST Clinique D');
  assert.equal(fin.cellules.get('N4'), undefined);
  const par = await classeur.lireOnglet(PARAMETRES.nom);
  const ligneDe = (v) => [...par.cellules].find(([ref, x]) => /^A\d+$/.test(ref) && x === v)[0].slice(1);
  assert.equal(par.cellules.get(`AA${ligneDe('TEST Hôpital B')}`), 'TEST Commune 2');
  assert.equal(par.cellules.get(`AA${ligneDe('TEST Clinique D')}`), undefined);

  const r = await importerFichierClasseur(octets, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.equal(r.absents.communes, false);
  const parNumero = new Map(r.jeu.finances.map((f) => [f.numero, f]));
  assert.deepEqual(parNumero.get(1).centres, ['TEST Hôpital B', 'TEST Centre C']);
  assert.deepEqual(parNumero.get(1).partsCentres, [1000, 2000]);
  assert.deepEqual(parNumero.get(2).centres, ['TEST Clinique D']);
  assert.equal(parNumero.get(2).partsCentres, null);
  assert.equal(parNumero.get(3).centres, null);
  assert.equal(r.jeu.listes.find((e) => e.valeur === 'TEST Centre C').commune, 'TEST Commune 1');
});

test('classeur : centres choisis écrits à la main (montants faux = parts égales) ; ancien classeur sans commune', async () => {
  // Un classeur 1.6 (sans colonne AA ni N) : l'app garde ses communes et ses centres choisis.
  const ancien = await importerFichierClasseur(readFileSync(new URL('../../outils/sheet/export-google-test.xlsx', import.meta.url)), { maintenant: MAINTENANT });
  assert.deepEqual(ancien.erreurs, []);
  assert.equal(ancien.absents.communes, true);
  assert.ok(ancien.avertissements.some((a) => /Commune de l'établissement/.test(a)));
  const etat = etatTroisCentres();
  const remplace = preparerRemplacement(jeuDe(etat), ancien.jeu, ancien.absents);
  const a = remplace.listes.find((e) => e.liste === 'etablissements' && e.valeur === 'TEST Hôpital A');
  assert.equal(a.commune, 'TEST Commune 1');

  // Fusionner un classeur sans commune : la commune de l'app est gardée.
  const fusion = preparerFusion(jeuDe(etat), { ...ancien.jeu }, { champsAbsents: ancien.champsAbsents });
  const listes = [...(fusion.listes || [])];
  const aFusion = listes.find((e) => e.liste === 'etablissements' && e.valeur === 'TEST Hôpital A');
  assert.ok(!aFusion || aFusion.commune === 'TEST Commune 1');

  // Une case écrite à la main : « ; » ou retour à la ligne, « : montant » facultatif, « FC » accepté.
  const etat2 = etatTroisCentres();
  noter(etat2, { montantTexte: '3000' });
  noter(etat2, { montantTexte: '3000' });
  const jeu = jeuDe(etat2);
  const lignes = [...jeu.finances].sort((x, y) => x.numero - y.numero);
  lignes[0].centres = ['TEST Hôpital B', 'TEST Centre C'];
  lignes[0].partsCentres = [1000, 2000];
  lignes[1].centres = ['TEST Hôpital A', 'TEST Clinique D'];
  lignes[1].partsCentres = [500, 2500];
  const { octets } = await exporterClasseur(MODELE, jeu, { maintenant: new Date(MAINTENANT) });
  // On réécrit les cases N2 et N3 comme le ferait quelqu'un dans Google Sheets.
  const entrees = lireZip(octets);
  const classeur = await ouvrirClasseur(octets);
  const chemin = classeur.cheminOnglet(ONGLETS.finances.nom);
  const e = entrees.find((x) => x.nom === chemin);
  let xml = await extraireTexte(e);
  assert.ok(xml.includes('TEST Hôpital B : 1000\nTEST Centre C : 2000'));
  assert.ok(xml.includes('TEST Hôpital A : 500\nTEST Clinique D : 2500'));
  xml = xml.replace('TEST Hôpital B : 1000\nTEST Centre C : 2000', 'TEST Hôpital B : 1 000 FC ; TEST Centre C: 2000');
  xml = xml.replace('TEST Clinique D : 2500', 'TEST Clinique D : 100');
  const modifie = await ecrireZip(entrees.map((x) => (x.nom === chemin ? { nom: x.nom, donnees: xml, modele: x } : { entree: x })));
  const r = await importerFichierClasseur(modifie, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  const parNumero = new Map(r.jeu.finances.map((f) => [f.numero, f]));
  assert.deepEqual(parNumero.get(1).centres, ['TEST Hôpital B', 'TEST Centre C']);
  assert.deepEqual(parNumero.get(1).partsCentres, [1000, 2000]);
  // Montants dont la somme ne fait pas le montant de la ligne : gardés sans montants (parts égales), avec un avertissement.
  assert.deepEqual(parNumero.get(2).centres, ['TEST Hôpital A', 'TEST Clinique D']);
  assert.equal(parNumero.get(2).partsCentres, null);
  assert.ok(r.avertissements.some((x) => /FIN-00002.*Centres choisis.*parts égales/.test(x)), r.avertissements.join('\n'));
});

// ------------------------------------------------------------ confidentialité

test('le bilan de formation (construireVue) ne contient aucune finance, même avec les centres', () => {
  const etat = etatTroisCentres();
  noter(etat, { montantTexte: '3000', centres: ['TEST Hôpital B'] });
  const vue = construireVue(etat);
  const texte = JSON.stringify(Object.fromEntries(Object.entries(vue).filter(([k]) => k !== 'index' && k !== 'communes')),
    (k, v) => (v instanceof Map ? [...v.entries()] : v));
  assert.ok(!/partsCentres|"montant"|CDF|FIN-/.test(texte));
});
