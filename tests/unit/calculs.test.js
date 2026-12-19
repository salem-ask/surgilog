import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  construireVue, anneeFormation, estRealisee, pointsACorriger, inventaire, bornesPeriode,
  statistiques, passeFiltres, chiffresCles, specialiteDe,
} from '../../js/calculs/calculs.js';
import { normaliser, correspond } from '../../js/calculs/texte.js';
import { NIVEAUX_PARTICIPATION } from '../../js/donnees/modele.js';
import { etatVide, saisir } from './aides.js';

const JOUR = '2026-12-19';

function exemple() {
  const etat = etatVide();
  saisir(etat, { date: '2026-11-03', interventions: [{ nom: 'Appendicectomie', niveau: 'Observation', diagnostic: 'TEST appendicite' }], duree: 60 });
  saisir(etat, { date: '2026-12-02', interventions: [{ nom: 'Cure de hernie inguinale', niveau: 'Réalisation sous supervision directe', diagnostic: 'TEST hernie', gestes: [{ geste: 'Incision cutanée', niveau: 'Réalisation sous supervision directe', repetitions: 2 }, { geste: 'Dissection', niveau: 'Assistance' }] }], duree: 75 });
  saisir(etat, { date: '2026-12-02', interventions: [{ nom: 'Cure de hernie inguinale', niveau: 'Réalisation sous supervision directe', diagnostic: 'TEST hernie' }] });
  saisir(etat, { date: '2027-03-01', interventions: [{ nom: 'Appendicectomie', niveau: 'Assistance' }] });
  saisir(etat, {
    date: '2026-12-08',
    duree: 90,
    interventions: [
      { nom: 'Laparotomie pour péritonite', niveau: "Autonomie validée par l'encadreur" },
      { nom: 'Kystectomie ovarienne', niveau: 'Assistance' },
      { nom: 'TEST intervention hors liste', niveau: 'Observation' },
    ],
  });
  return etat;
}

test('niveaux comptés comme réalisés', () => {
  assert.deepEqual(NIVEAUX_PARTICIPATION.map(estRealisee), [false, false, false, true, true, true]);
});

test('année de formation', () => {
  assert.equal(anneeFormation('2026-01-01', '2026-01-01'), 'A1');
  assert.equal(anneeFormation('2026-12-31', '2026-01-01'), 'A1');
  assert.equal(anneeFormation('2027-03-01', '2026-01-01'), 'A2');
  assert.equal(anneeFormation('2025-12-31', '2026-01-01'), 'Avant formation');
  assert.equal(anneeFormation(null, '2026-01-01'), '');
});

test('recherche sans accents', () => {
  assert.equal(normaliser('Cœlioscopie Électrocoagulation'), 'coelioscopie electrocoagulation');
  assert.ok(correspond('Appendicectomie', 'appen'));
  assert.ok(correspond('Cholécystectomie', 'chole'));
  assert.ok(correspond('Cure de hernie inguinale', 'hernie ingui'));
  assert.ok(!correspond('Appendicectomie', 'hernie'));
});

test('vue de travail : spécialité déduite et année de formation', () => {
  const vue = construireVue(exemple());
  assert.equal(vue.lignes.length, 7);
  const parNom = Object.fromEntries(vue.lignes.map((l) => [l.nom, l]));
  assert.equal(parNom.Appendicectomie.specialite, 'Chirurgie viscérale et digestive');
  assert.equal(parNom['Kystectomie ovarienne'].specialite, 'Gynécologie et obstétrique');
  assert.equal(parNom['TEST intervention hors liste'].specialite, 'Non classée');
  assert.equal(specialiteDe('cure de hernie inguinale', vue.index), 'Chirurgie générale');
  // Tri : plus récent d'abord.
  assert.equal(vue.lignes[0].date, '2027-03-01');
  assert.equal(vue.gestes.length, 2);
});

test('points à corriger : date future et doublons', () => {
  const vue = construireVue(exemple());
  const p = pointsACorriger(vue, JOUR);
  assert.equal(p.resume.dateFuture, 1);
  assert.equal(p.resume.doublons, 2);
  assert.equal(p.resume.aCompleter, 0);
  assert.equal(p.resume.gestes, 0);
});

test('points à corriger : champs manquants et gestes sans intervention', () => {
  const etat = exemple();
  // Données incomplètes, comme celles qui peuvent venir d'un import.
  const itv = [...etat.interventions.values()].find((i) => i.nom === 'Appendicectomie' && i.niveau === 'Observation');
  etat.interventions.set(itv.id, { ...itv, niveau: null });
  etat.gestes.set('g-orphelin', { id: 'g-orphelin', numero: 99, interventionId: null, lienTexte: 'INT-000099 · 01/01/2026 · Inconnue', geste: 'Dissection', niveau: 'Assistance', supprimeLe: null });
  etat.gestes.set('g-vide', { id: 'g-vide', numero: 100, interventionId: itv.id, lienTexte: null, geste: null, niveau: null, supprimeLe: null });
  const p = pointsACorriger(construireVue(etat), JOUR);
  assert.equal(p.resume.aCompleter, 1);
  assert.equal(p.interventions.find((x) => x.statut.startsWith('À compléter')).statut, 'À compléter : niveau');
  const statuts = p.gestes.map((g) => g.statut).sort();
  assert.deepEqual(statuts, ['Intervention introuvable', 'À compléter : geste, niveau']);
});

test('inventaire : une intervention compte une fois, progression = réalisées ÷ objectif', () => {
  const etat = exemple();
  const el = [...etat.listes.values()].find((e) => e.liste === 'interventions' && e.valeur === 'Cure de hernie inguinale');
  etat.listes.set(el.id, { ...el, objectif: 20 });
  const vue = construireVue(etat);
  const inv = inventaire(vue.lignes, vue.index);
  const hernie = inv.find((g) => g.nom === 'Cure de hernie inguinale');
  assert.equal(hernie.total, 2);
  assert.equal(hernie.realisees, 2);
  assert.equal(hernie.objectif, 20);
  assert.equal(hernie.progression, 0.1);
  assert.equal(inv[0].total >= inv[inv.length - 1].total, true);
  const appendice = inv.find((g) => g.nom === 'Appendicectomie');
  assert.deepEqual(appendice.parNiveau, [1, 1, 0, 0, 0, 0]);
  assert.equal(appendice.objectif, null);
});

test('bornes des périodes', () => {
  const ctx = { debutFormation: '2026-01-01', lignes: [{ date: '2025-11-01' }, { date: '2027-03-01' }], jour: JOUR };
  assert.deepEqual(bornesPeriode({ type: 'mois', annee: 2026, mois: 2 }, ctx), { debut: '2026-02-01', fin: '2026-02-28', libelle: 'Février 2026' });
  assert.deepEqual(bornesPeriode({ type: 'trimestre', annee: 2026, trimestre: 4 }, ctx), { debut: '2026-10-01', fin: '2026-12-31', libelle: 'T4 2026' });
  assert.deepEqual(bornesPeriode({ type: 'annee', annee: 2026 }, ctx), { debut: '2026-01-01', fin: '2026-12-31', libelle: 'Année 2026' });
  assert.deepEqual(bornesPeriode({ type: 'anneeFormation', numero: 2 }, ctx), { debut: '2027-01-01', fin: '2027-12-31', libelle: 'Année de formation A2' });
  assert.equal(bornesPeriode({ type: 'dates', du: '2026-12-10', au: '2026-12-01' }, ctx), null);
  assert.deepEqual(bornesPeriode({ type: 'toute' }, ctx), { debut: '2025-11-01', fin: '2027-03-01', libelle: 'Toute la formation' });
  assert.equal(bornesPeriode({ type: 'mois', annee: 2026 }, ctx), null);
});

test('statistiques d’un bilan', () => {
  const vue = construireVue(exemple());
  const s = statistiques(vue, '2026-12-01', '2026-12-31');
  assert.equal(s.interventions, 5);
  assert.equal(s.realisees, 3);
  assert.equal(s.operations, 3);
  assert.equal(s.gestes, 2);
  assert.equal(s.repetitions, 3);
  assert.equal(s.heures, (75 + 90) / 60);
  assert.equal(s.specialites, 3);
  assert.equal(s.etablissements, 1);
  assert.equal(s.parNiveau.find((n) => n.niveau === 'Assistance').interventions, 1);
  assert.equal(s.parMois.length, 1);
  assert.deepEqual(s.parMois[0], { cle: '2026-12', interventions: 5, realisees: 3, gestes: 2 });
  assert.equal(s.parSpecialite[0].cle, 'Chirurgie générale');
  assert.equal(s.parSpecialite[0].interventions, 2);
  assert.equal(s.parEtablissement[0].cle, 'TEST Hôpital A');
  const annee = statistiques(vue, '2026-01-01', '2026-12-31');
  assert.equal(annee.parMois.length, 12);
  assert.equal(annee.interventions, 6);
});

test('filtres du journal', () => {
  const vue = construireVue(exemple());
  const n = (f) => vue.lignes.filter((l) => passeFiltres(l, f)).length;
  assert.equal(n({}), 7);
  assert.equal(n({ recherche: 'appen' }), 2);
  assert.equal(n({ recherche: 'TEST hernie' }), 2);
  assert.equal(n({ specialite: 'Chirurgie générale' }), 2);
  assert.equal(n({ annee: 2027 }), 1);
  assert.equal(n({ mois: 12 }), 5);
  assert.equal(n({ niveau: 'Assistance' }), 2);
  assert.equal(n({ debut: '2026-12-01', fin: '2026-12-05' }), 2);
  assert.equal(n({ recherche: 'INT-000001' }), 1);
});

test('chiffres clés de l’accueil', () => {
  const c = chiffresCles(construireVue(exemple()), JOUR);
  assert.deepEqual(c, { interventions: 7, realisees: 3, operations: 5, ceMois: 5, gestes: 2 });
});
