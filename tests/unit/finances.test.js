// Tests des finances (version 1.5) : saisie, périodes, totaux par monnaie, estimations, CSV,
// sauvegarde et classeur, et absence totale des finances dans le bilan de formation. Données fictives TEST.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  lireMontant, normaliserFinance, verifierFinance, preparerFinance, brouillonDepuisFinance, listeCategories,
} from '../../js/donnees/finances.js';
import {
  lignesFinances, bornesChoixFinances, lignesDeLaPeriode, totauxFinances, texteSomme, formaterMontant,
  texteMontantLigne, libelleQuand, normaliserDates, parCategorie, parMois, parStage, parPersonne,
  lignesCsvFinances, COLONNES_FINANCES, csvFinances, lireChoixFinances, parametresChoixFinances, choixFinancesParDefaut,
  resumeDuMois, PLUSIEURS_MOIS,
} from '../../js/calculs/finances.js';
import { preparerModification, elementsDe, compterUtilisations } from '../../js/donnees/listes.js';
import { garderAbsents, jeuVide, nouvelEnregistrement, listesParDefaut, TABLES } from '../../js/donnees/enregistrements.js';
import { preparerRemplacement, preparerFusion } from '../../js/donnees/fusion.js';
import { creerSauvegarde, texteSauvegarde, lireSauvegarde, VERSION_FORMAT } from '../../js/donnees/sauvegarde.js';
import { MIGRATIONS } from '../../js/donnees/migrations.js';
import { construireVue } from '../../js/calculs/calculs.js';
import { contenuRapport } from '../../js/calculs/rapport.js';
import { importerFichierClasseur } from '../../js/xlsx/import.js';
import { exporterClasseur } from '../../js/xlsx/export.js';
import { HORS_STAGE } from '../../js/calculs/stages.js';
import { etatVide, etatDepuisJeu, saisir, appliquer } from './aides.js';

const MAINTENANT = '2026-12-20T09:00:00.000Z';
const JOUR = '2026-12-20';
const espaces = (t) => t.replace(/[\u00a0\u202f]/g, ' ');

/** Brouillon d'écran complet (comme le formulaire). */
function brouillon(champs) {
  return {
    id: null, sorte: 'Dépense', montantTexte: '', monnaie: 'CDF', approximatif: false, precision: 'Jour',
    date: '2026-12-10', mois: null, moisDebut: null, moisFin: null, categorie: null, personne: null,
    interventionId: null, lienTexte: null, note: null, ...champs,
  };
}

/** Enregistre une ligne dans l'état et la renvoie. */
function noter(etat, champs, maintenant = MAINTENANT) {
  const b = normaliserFinance(brouillon(champs));
  const { erreurs } = verifierFinance(b, etat, JOUR);
  assert.deepEqual(erreurs, []);
  const res = preparerFinance(b, etat, maintenant);
  appliquer(etat, res);
  return res.finance;
}

/** Ligne déjà prête (sans passer par l'écran). */
const ligne = (champs) => nouvelEnregistrement({
  numero: 1, precision: 'Jour', fin: null, approximatif: false, categorie: null, personne: null,
  interventionId: null, lienTexte: null, note: null, ...champs,
}, MAINTENANT);

// ------------------------------------------------------------ saisie

test('montant : espaces, virgule, CDF sans centimes, USD avec cents', () => {
  assert.equal(lireMontant('45 000', 'CDF').valeur, 45000);
  assert.equal(lireMontant('45\u202f000', 'CDF').valeur, 45000);
  assert.equal(lireMontant('45.000', 'CDF').valeur, 45000);
  assert.equal(lireMontant('45,000', 'CDF').valeur, 45000);
  assert.equal(lireMontant('12,5', 'USD').valeur, 12.5);
  assert.equal(lireMontant('12.50', 'USD').valeur, 12.5);
  assert.equal(lireMontant('7', 'USD').valeur, 7);
  assert.equal(lireMontant('', 'USD').valeur, null);
  assert.equal(lireMontant('', 'USD').erreur, null);
  assert.match(lireMontant('12,5', 'CDF').erreur, /pas de centimes/);
  assert.match(lireMontant('12,505', 'USD').erreur, /deux chiffres/);
  assert.match(lireMontant('abc', 'USD').erreur, /pas un nombre/);
  assert.match(lireMontant('-5', 'USD').erreur, /pas un nombre/);
  assert.match(lireMontant('0', 'CDF').erreur, /plus grand que 0/);
  assert.match(lireMontant('9'.repeat(14), 'CDF').erreur, /trop grand/);
});

test('saisie : obligatoires (sorte, montant, monnaie, date), futur = avertissement', () => {
  const etat = etatVide();
  const vide = verifierFinance(normaliserFinance(brouillon({ sorte: null, monnaie: null, date: null })), etat, JOUR);
  assert.equal(vide.erreurs.length, 4);
  const mois = verifierFinance(normaliserFinance(brouillon({ precision: 'Mois', montantTexte: '5', mois: null })), etat, JOUR);
  assert.deepEqual(mois.erreurs, ['Choisis le mois.']);
  const periode = normaliserFinance(brouillon({ precision: 'Période', montantTexte: '5', moisDebut: '2026-11', moisFin: '2026-01' }));
  assert.match(verifierFinance(periode, etat, JOUR).erreurs[0], /avant le premier/);
  const futur = verifierFinance(normaliserFinance(brouillon({ montantTexte: '5', date: '2027-01-02' })), etat, JOUR);
  assert.deepEqual(futur.erreurs, []);
  assert.match(futur.avertissements[0], /02\/01\/2027.*futur/);
  const note = verifierFinance(normaliserFinance(brouillon({ montantTexte: '5', note: 'x'.repeat(32768) })), etat, JOUR);
  assert.match(note.erreurs[0], /Note/);
});

test('saisie : numéros FIN jamais réutilisés, modification sans nouveau numéro, capacité', () => {
  const etat = etatVide();
  const a = noter(etat, { montantTexte: '5 000', categorie: 'Transport', note: 'TEST taxi' });
  const b = noter(etat, { sorte: 'Reçu', montantTexte: '20', monnaie: 'USD', personne: 'TEST Dr Encadreur' });
  assert.deepEqual([a.numero, b.numero, etat.compteurs.FIN], [1, 2, 2]);
  assert.equal(a.montant, 5000);
  assert.equal(a.precision, 'Jour');
  const br = brouillonDepuisFinance(a.id, etat);
  assert.equal(br.montantTexte, '5000');
  const modifie = preparerFinance(normaliserFinance({ ...br, montantTexte: '6000' }), etat, MAINTENANT);
  assert.equal(modifie.finance.numero, 1);
  assert.equal(modifie.finance.id, a.id);
  assert.equal(modifie.compteurs.FIN, 2);
  // Rien de changé : rien à écrire.
  assert.deepEqual(preparerFinance(normaliserFinance(br), etat, MAINTENANT).finances, []);
  etat.compteurs.FIN = 5000;
  assert.match(verifierFinance(normaliserFinance(brouillon({ montantTexte: '1' })), etat, JOUR).erreurs[0], /5000|plein|capacité|numéros/i);
});

test('dates : un mois, plusieurs mois (une période d’un seul mois devient un mois)', () => {
  const m = normaliserFinance(brouillon({ precision: 'Mois', montantTexte: '40', mois: '2026-10' }));
  assert.deepEqual([m.precision, m.date, m.fin], ['Mois', '2026-10-01', null]);
  const p = normaliserFinance(brouillon({ precision: 'Période', montantTexte: '300', moisDebut: '2026-01', moisFin: '2026-11' }));
  assert.deepEqual([p.precision, p.date, p.fin], ['Période', '2026-01-01', '2026-11-30']);
  assert.deepEqual(normaliserDates('Période', '2026-02-01', '2026-02-28'), { precision: 'Mois', date: '2026-02-01', fin: null });
  assert.equal(libelleQuand(p), 'De janvier à novembre 2026');
  assert.equal(libelleQuand({ precision: 'Période', date: '2025-11-01', fin: '2026-02-28' }), 'De novembre 2025 à février 2026');
  assert.equal(libelleQuand(m), 'Octobre 2026');
  assert.equal(libelleQuand({ precision: 'Jour', date: '2026-12-12' }), '12/12/2026');
  // Brouillon relu pour modifier : les mois reviennent.
  const etat = etatVide();
  const f = noter(etat, { precision: 'Période', montantTexte: '300', monnaie: 'USD', moisDebut: '2026-01', moisFin: '2026-11' });
  const br = brouillonDepuisFinance(f.id, etat);
  assert.deepEqual([br.precision, br.moisDebut, br.moisFin, br.date], ['Période', '2026-01', '2026-11', null]);
});

test('catégories : les reçus ont leur liste, les dépenses et « payé pour moi » l’autre', () => {
  assert.equal(listeCategories('Reçu'), 'categoriesRecus');
  assert.equal(listeCategories('Dépense'), 'categoriesDepenses');
  assert.equal(listeCategories('Payé pour moi'), 'categoriesDepenses');
  assert.equal(listeCategories(null), 'categoriesDepenses');
});

// ------------------------------------------------------------ totaux et périodes

/** Carnet TEST : un stage en décembre, des lignes en CDF et en USD, deux estimations. */
function carnetFinances() {
  const stages = [nouvelEnregistrement({ numero: 1, etablissement: 'TEST Hôpital A', debut: '2026-12-01', fin: null }, MAINTENANT)];
  const finances = [
    ligne({ numero: 1, date: '2026-12-08', sorte: 'Reçu', montant: 20, monnaie: 'USD', categorie: 'Après une intervention', personne: 'TEST Dr B' }),
    ligne({ numero: 2, date: '2026-12-08', sorte: 'Dépense', montant: 5000, monnaie: 'CDF', categorie: 'Transport' }),
    ligne({ numero: 3, date: '2026-12-09', sorte: 'Payé pour moi', montant: 10.5, monnaie: 'USD', categorie: 'Repas', personne: 'TEST Dr B' }),
    ligne({ numero: 4, date: '2026-10-01', precision: 'Mois', sorte: 'Dépense', montant: 40, monnaie: 'USD', approximatif: true, categorie: 'Transport' }),
    ligne({ numero: 5, date: '2026-01-01', precision: 'Période', fin: '2026-11-30', sorte: 'Dépense', montant: 300, monnaie: 'USD', approximatif: true, categorie: 'Logement' }),
    ligne({ numero: 6, date: '2025-11-01', precision: 'Période', fin: '2026-02-28', sorte: 'Dépense', montant: 90000, monnaie: 'CDF', approximatif: true }),
    ligne({ numero: 7, date: null, sorte: 'Dépense', montant: 1, monnaie: 'USD' }),
    { ...ligne({ numero: 8, date: '2026-12-10', sorte: 'Dépense', montant: 999, monnaie: 'USD' }), supprimeLe: MAINTENANT },
  ];
  return { stages, finances, lignes: lignesFinances(finances, stages) };
}

const periode = (lignes, choix, stages = []) => lignesDeLaPeriode(lignes, choix, bornesChoixFinances(choix, { stages, jour: JOUR }));
const numeros = (ls) => ls.map((l) => l.f.numero).sort((a, b) => a - b);

test('lignes : supprimées écartées, incomplètes gardées mais pas comptées, stage du jour ou du 15', () => {
  const { lignes } = carnetFinances();
  assert.deepEqual(numeros(lignes), [1, 2, 3, 4, 5, 6, 7]);
  const par = new Map(lignes.map((l) => [l.f.numero, l]));
  assert.equal(par.get(7).complete, false);
  assert.equal(par.get(1).stage.numero, 1);
  assert.equal(par.get(4).stage, null);
  assert.equal(par.get(4).mois, '2026-10');
  assert.equal(par.get(5).plusieursMois, true);
  assert.equal(par.get(5).mois, null);
  assert.equal(par.get(5).stage, null);
  // La plus récente d'abord.
  assert.equal(lignes[0].f.numero, 3);
});

test('périodes : une estimation sur plusieurs mois ne compte que dans une période qui la contient', () => {
  const { lignes, stages } = carnetFinances();
  const dec = periode(lignes, { type: 'mois', annee: 2026, mois: 12 });
  assert.deepEqual(numeros(dec.comptees), [1, 2, 3]);
  assert.deepEqual(dec.aCheval, []);
  const oct = periode(lignes, { type: 'mois', annee: 2026, mois: 10 });
  assert.deepEqual(numeros(oct.comptees), [4]);
  assert.deepEqual(numeros(oct.aCheval), [5]);
  const annee = periode(lignes, { type: 'annee', annee: 2026 });
  assert.deepEqual(numeros(annee.comptees), [1, 2, 3, 4, 5]);
  assert.deepEqual(numeros(annee.aCheval), [6]);
  const toute = periode(lignes, { type: 'toute' });
  assert.deepEqual(numeros(toute.comptees), [1, 2, 3, 4, 5, 6]);
  const st = periode(lignes, { type: 'stage', stage: stages[0].id }, stages);
  assert.deepEqual(numeros(st.comptees), [1, 2, 3]);
  assert.deepEqual(st.aCheval, []);
  assert.equal(bornesChoixFinances({ type: 'stage', stage: 'inconnu' }, { stages, jour: JOUR }), null);
  assert.deepEqual(periode(lignes, { type: 'stage', stage: 'inconnu' }, stages), { comptees: [], aCheval: [] });
});

test('totaux : CDF et USD jamais mélangés, « payé pour moi » hors du solde, coût réel, estimations marquées', () => {
  const { lignes } = carnetFinances();
  const t = totauxFinances(periode(lignes, { type: 'toute' }).comptees);
  assert.deepEqual([t.depense.CDF.c, t.depense.USD.c], [9500000, 34000]);
  assert.deepEqual([t.recu.CDF.c, t.recu.USD.c], [0, 2000]);
  assert.deepEqual([t.payePourMoi.CDF.c, t.payePourMoi.USD.c], [0, 1050]);
  assert.deepEqual([t.solde.CDF.c, t.solde.USD.c], [-9500000, -32000]);
  assert.deepEqual([t.cout.CDF.c, t.cout.USD.c], [9500000, 35050]);
  assert.equal(espaces(texteSomme(t.depense)), '≈ 95 000 CDF + ≈ 340 USD');
  assert.equal(espaces(texteSomme(t.solde, { signe: true })), '≈ −95 000 CDF · ≈ −320 USD');
  assert.equal(texteSomme(t.recu), '20 USD');
  assert.equal(texteSomme(totauxFinances([]).recu), '0');
  assert.equal(espaces(texteSomme(t.cout)), '≈ 95 000 CDF + ≈ 350,50 USD');
  assert.equal(espaces(formaterMontant(4500000, 'CDF')), '45 000 CDF');
  assert.equal(formaterMontant(1250, 'USD'), '12,50 USD');
  assert.equal(formaterMontant(1200, 'USD', { signe: true }), '+12 USD');
  assert.equal(texteMontantLigne({ montant: 40, monnaie: 'USD', approximatif: true }), '≈ 40 USD');
  assert.equal(texteMontantLigne({ montant: null, monnaie: 'USD' }), 'Montant à compléter');
});

test('répartitions : catégories dans l’ordre de la liste, mois puis « sur plusieurs mois », stages, personnes', () => {
  const { lignes } = carnetFinances();
  const comptees = periode(lignes, { type: 'toute' }).comptees;
  const cat = parCategorie(comptees, ['Dépense', 'Payé pour moi'], ['Transport', 'Repas', 'Logement']);
  assert.deepEqual(cat.map((c) => c.libelle), ['Transport', 'Repas', 'Logement', 'Sans catégorie']);
  assert.equal(espaces(texteSomme(cat[0].depense)), '5 000 CDF + ≈ 40 USD');
  assert.deepEqual(parCategorie(comptees, ['Reçu']).map((c) => c.libelle), ['Après une intervention']);
  const mois = parMois(comptees);
  assert.deepEqual(mois.map((m) => m.libelle), ['Octobre 2026', 'Décembre 2026', PLUSIEURS_MOIS]);
  assert.equal(mois[2].depense.n, 2);
  const st = parStage(comptees);
  assert.deepEqual(st.map((s) => s.cle === HORS_STAGE || s.cle === PLUSIEURS_MOIS ? s.cle : 'stage'), ['stage', HORS_STAGE, PLUSIEURS_MOIS]);
  const pers = parPersonne(comptees);
  assert.deepEqual(pers.map((p) => [p.libelle, p.recu.USD.c, p.payePourMoi.USD.c]), [['TEST Dr B', 2000, 1050]]);
});

test('choix de la période : adresse lue et écrite, mois en cours par défaut', () => {
  const base = choixFinancesParDefaut(JOUR);
  assert.deepEqual(base, { type: 'mois', annee: 2026, mois: 12, stage: null });
  const lu = lireChoixFinances(new URLSearchParams('periode=annee&annee=2025&mois=99'), base);
  assert.deepEqual(lu, { type: 'annee', annee: 2025, mois: 12, stage: null });
  assert.equal(parametresChoixFinances(lu), 'periode=annee&annee=2025');
  assert.equal(parametresChoixFinances(base), 'periode=mois&annee=2026&mois=12');
  assert.equal(parametresChoixFinances({ type: 'stage', stage: 'abc' }), 'periode=stage&stage=abc');
  assert.deepEqual(lireChoixFinances(new URLSearchParams('periode=nimporte'), base), base);
  const { finances, stages } = carnetFinances();
  const r = resumeDuMois(finances, stages, JOUR);
  assert.equal(r.total, 7);
  assert.equal(espaces(texteSomme(r.depense)), '5 000 CDF');
  assert.equal(texteSomme(r.recu), '20 USD');
});

// ------------------------------------------------------------ CSV

test('CSV : colonnes, montant à virgule, estimation « Oui », formule neutralisée', () => {
  const { lignes } = carnetFinances();
  const avecNote = lignes.map((l) => (l.f.numero === 2 ? { ...l, f: { ...l.f, note: '=SOMME(A1)' } } : l));
  const tab = lignesCsvFinances([...avecNote].reverse(), (f) => (f.lienTexte ? [`${f.lienTexte} (introuvable)`] : []));
  assert.equal(tab[0][0], 'N°');
  const l3 = tab.find((r) => r[0] === 'FIN-00003');
  assert.deepEqual(l3.slice(1, 8), ['09/12/2026', null, 'Jour', 'Payé pour moi', '10,5', 'USD', null]);
  const stage = COLONNES_FINANCES.indexOf('Stage');
  assert.equal(l3[stage], 'STG-001 · TEST Hôpital A');
  const l5 = tab.find((r) => r[0] === 'FIN-00005');
  assert.deepEqual(l5.slice(1, 4), ['01/01/2026', '30/11/2026', 'Période']);
  assert.equal(l5[7], 'Oui');
  assert.equal(l5[stage], PLUSIEURS_MOIS);
  assert.equal(tab.find((r) => r[0] === 'FIN-00004')[stage], HORS_STAGE);
  const texte = csvFinances(avecNote, () => []);
  assert.ok(texte.startsWith('\uFEFF'));
  assert.ok(texte.includes('\r\n'));
  assert.ok(texte.includes(";'=SOMME(A1)"));
});

// ------------------------------------------------------------ listes

test('renommer une catégorie : seulement les lignes de la bonne sorte changent', () => {
  const etat = etatDepuisJeu({ ...jeuVide(MAINTENANT), listes: listesParDefaut(MAINTENANT) });
  noter(etat, { montantTexte: '5', categorie: 'Autre' });
  noter(etat, { sorte: 'Payé pour moi', montantTexte: '5', categorie: 'Autre' });
  const recu = noter(etat, { sorte: 'Reçu', montantTexte: '5', categorie: 'Autre' });
  const autreDepenses = elementsDe(etat, 'categoriesDepenses').find((e) => e.valeur === 'Autre');
  assert.equal(compterUtilisations(etat, 'categoriesDepenses', 'Autre'), 2);
  assert.equal(compterUtilisations(etat, 'categoriesRecus', 'Autre'), 1);
  const modifs = preparerModification(etat, autreDepenses, { valeur: 'Divers' }, MAINTENANT);
  assert.equal(modifs.finances.length, 2);
  assert.ok(modifs.finances.every((f) => f.categorie === 'Divers' && f.sorte !== 'Reçu'));
  appliquer(etat, modifs);
  assert.equal(etat.finances.get(recu.id).categorie, 'Autre');
  // L'encadreur renommé suit aussi dans les finances (« Reçu de », « Payé par »).
  const enc = nouvelEnregistrement({ liste: 'encadreurs', valeur: 'TEST Dr Payeur', ordre: 0, specialite: null, objectif: null }, MAINTENANT);
  etat.listes.set(enc.id, enc);
  noter(etat, { sorte: 'Payé pour moi', montantTexte: '5', personne: 'TEST Dr Payeur' });
  const renomme = preparerModification(etat, enc, { valeur: 'TEST Nouveau nom' }, MAINTENANT);
  assert.deepEqual(renomme.finances.map((f) => f.personne), ['TEST Nouveau nom']);
});

test('listes par défaut et migration 2 : catégories ajoutées, table finances créée', () => {
  const defaut = listesParDefaut(MAINTENANT);
  const dep = defaut.filter((e) => e.liste === 'categoriesDepenses').map((e) => e.valeur);
  const rec = defaut.filter((e) => e.liste === 'categoriesRecus').map((e) => e.valeur);
  assert.ok(dep.includes('Transport') && dep.includes('Repas'));
  assert.ok(rec.includes('Après une intervention'));
  assert.equal(MIGRATIONS.length, 2);
  assert.equal(MIGRATIONS[1].numero ?? 2, 2);
  assert.ok(TABLES.includes('finances'));
});

// ------------------------------------------------------------ sauvegarde, classeur

function etatAvecFinances() {
  const etat = etatVide();
  saisir(etat, { date: '2026-12-08', interventions: [{ nom: 'Appendicectomie', niveau: 'Assistance' }] });
  const itv = [...etat.interventions.values()][0];
  noter(etat, { sorte: 'Reçu', montantTexte: '20', monnaie: 'USD', interventionId: itv.id, note: 'TEST merci' });
  noter(etat, { precision: 'Période', montantTexte: '300', monnaie: 'USD', approximatif: true, moisDebut: '2026-01', moisFin: '2026-11' });
  etat.listes.set('x', nouvelEnregistrement({ liste: 'categoriesDepenses', valeur: 'TEST Ma catégorie', ordre: 0 }, MAINTENANT));
  return etat;
}

function jeuDe(etat) {
  const jeu = {};
  for (const t of TABLES) jeu[t] = [...etat[t].values()];
  jeu.reglages = { ...etat.reglages };
  jeu.compteurs = { ...etat.compteurs };
  return jeu;
}

test('sauvegarde : les finances sont gardées ; une sauvegarde d’avant 1.5 garde les finances de l’app', () => {
  const jeu = jeuDe(etatAvecFinances());
  const texte = texteSauvegarde(creerSauvegarde(jeu, { versionApp: '1.5.0', versionBase: 2, maintenant: MAINTENANT }));
  const lu = lireSauvegarde(texte, { versionBase: 2 });
  assert.deepEqual(lu.erreurs, []);
  assert.equal(lu.jeu.finances.length, 2);
  assert.equal(lu.jeu.finances.find((f) => f.precision === 'Période').fin, '2026-11-30');
  assert.equal(lu.jeu.finances[0].approximatif === true || lu.jeu.finances[1].approximatif === true, true);
  assert.deepEqual(lu.absents, { tables: [], listes: [], communes: false });

  // Format 2 (version 1.4) : pas de finances dans le fichier.
  const ancien = JSON.parse(texte);
  ancien.versionFormat = 2;
  delete ancien.donnees.finances;
  ancien.donnees.listes = ancien.donnees.listes.filter((e) => !e.liste.startsWith('categories'));
  ancien.donnees.compteurs = { ...ancien.donnees.compteurs };
  delete ancien.donnees.compteurs.FIN;
  const luAncien = lireSauvegarde(JSON.stringify(ancien), { versionBase: 2 });
  assert.deepEqual(luAncien.erreurs, []);
  assert.deepEqual(luAncien.jeu.finances, []);
  assert.deepEqual(luAncien.absents, { tables: ['finances'], listes: ['categoriesDepenses', 'categoriesRecus'], communes: true });
  const restaure = garderAbsents(jeu, luAncien.jeu, luAncien.absents);
  assert.equal(restaure.finances.length, 2);
  assert.ok(restaure.listes.some((e) => e.valeur === 'TEST Ma catégorie'));

  // Un fichier plus récent (format suivant) est refusé.
  const futur = JSON.parse(texte);
  futur.versionFormat = VERSION_FORMAT + 1;
  assert.ok(lireSauvegarde(JSON.stringify(futur), { versionBase: 2 }).erreurs.length > 0);
  // Un montant qui n'est pas un nombre est refusé.
  const faux = JSON.parse(texte);
  faux.donnees.finances[0].montant = 'beaucoup';
  assert.ok(lireSauvegarde(JSON.stringify(faux), { versionBase: 2 }).erreurs.length > 0);
});

test('classeur : aller-retour de l’onglet « 10 Finances » ; un ancien classeur garde les finances de l’app', async () => {
  const modele = readFileSync(new URL('../../outils/sheet/surgilog-modele.xlsx', import.meta.url));
  const jeu = jeuDe(etatAvecFinances());
  const { octets, erreurs } = await exporterClasseur(modele, jeu, { maintenant: new Date(MAINTENANT) });
  assert.deepEqual(erreurs, []);
  const r = await importerFichierClasseur(octets, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.absents, { tables: [], listes: [], communes: false });
  const sans = (f) => ({ ...f, id: null, creeLe: null, modifieLe: null, interventionId: f.interventionId ? 'lié' : null });
  assert.deepEqual(r.jeu.finances.map(sans).sort((a, b) => a.numero - b.numero), jeu.finances.map(sans));
  assert.equal(r.jeu.compteurs.FIN, 2);

  const ancien = await importerFichierClasseur(readFileSync(new URL('../../outils/sheet/export-google-test.xlsx', import.meta.url)), { maintenant: MAINTENANT });
  assert.deepEqual(ancien.absents, { tables: ['finances'], listes: ['categoriesDepenses', 'categoriesRecus'], communes: true });
  assert.ok(ancien.avertissements.some((a) => /10 Finances.*absent/.test(a)));
  const remplace = preparerRemplacement(jeu, ancien.jeu, ancien.absents);
  assert.equal(remplace.finances.length, 2);
  assert.ok(remplace.listes.some((e) => e.valeur === 'TEST Ma catégorie'));
  const fusion = preparerFusion(jeu, ancien.jeu, { maintenant: MAINTENANT }).jeu;
  assert.equal(fusion.finances.filter((f) => !f.supprimeLe).length, 2);
  assert.ok(fusion.listes.some((e) => e.valeur === 'TEST Ma catégorie' && !e.supprimeLe));
});

test('le classeur TEST contient ses lignes de finances', async () => {
  const r = await importerFichierClasseur(readFileSync(new URL('../../outils/sheet/surgilog-test.xlsx', import.meta.url)), { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.equal(r.jeu.finances.length, 5);
  const periodeTest = r.jeu.finances.find((f) => f.precision === 'Période');
  assert.deepEqual([periodeTest.date, periodeTest.fin, periodeTest.approximatif], ['2026-01-01', '2026-11-30', true]);
  assert.ok(r.jeu.finances.find((f) => f.numero === 1).interventionId);
});

// ------------------------------------------------------------ confidentialité

test('le bilan de formation (rapport PDF) ne contient jamais rien des finances', () => {
  const etat = etatAvecFinances();
  noter(etat, { montantTexte: '7 777', note: 'TEST secret financier', categorie: 'TEST catégorie privée', personne: 'TEST Dr Payeur' });
  const vue = construireVue(etat);
  assert.equal('finances' in vue, false);
  for (const choix of [{ type: 'toute' }, { type: 'toute', detail: false }, { type: 'mois', annee: 2026, mois: 12 }]) {
    const texte = JSON.stringify(contenuRapport(vue, choix, { jour: JOUR }));
    for (const interdit of ['secret financier', 'catégorie privée', 'Payeur', '7777', '7 777', 'USD', 'CDF', 'TEST merci', 'FIN-']) {
      assert.equal(texte.includes(interdit), false, `« ${interdit} » ne doit pas être dans le rapport`);
    }
  }
});
