// Tests de la version 1.6 : une ligne d'argent reliée à plusieurs interventions. Le montant n'est jamais
// divisé ni compté deux fois ; les liens passent par la sauvegarde (format 4) et le classeur (colonne M
// de « 10 Finances »). Données fictives TEST.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normaliserFinance, verifierFinance, preparerFinance, brouillonDepuisFinance, LIENS_MAX,
} from '../../js/donnees/finances.js';
import {
  lignesFinances, totauxFinances, texteSomme, interventionsDeLaLigne, lieeA, liensTexteDe, champsLiens,
  lignesCsvFinances, COLONNES_FINANCES,
} from '../../js/calculs/finances.js';
import { TABLES } from '../../js/donnees/enregistrements.js';
import { preparerFusion } from '../../js/donnees/fusion.js';
import { creerSauvegarde, texteSauvegarde, lireSauvegarde, VERSION_FORMAT } from '../../js/donnees/sauvegarde.js';
import { importerFichierClasseur, importerClasseur } from '../../js/xlsx/import.js';
import { exporterClasseur } from '../../js/xlsx/export.js';
import { ouvrirClasseur } from '../../js/xlsx/classeur.js';
import { ONGLETS } from '../../js/xlsx/format.js';
import { etatVide, saisir, appliquer } from './aides.js';

const MAINTENANT = '2026-12-27T09:00:00.000Z';
const JOUR = '2026-12-27';
const espaces = (t) => t.replace(/[\u00a0\u202f]/g, ' ');
const MODELE = readFileSync(new URL('../../outils/sheet/surgilog-modele.xlsx', import.meta.url));

const brouillon = (champs) => ({
  id: null, sorte: 'Dépense', montantTexte: '5000', monnaie: 'CDF', approximatif: false, precision: 'Jour',
  date: '2026-12-08', mois: null, moisDebut: null, moisFin: null, categorie: 'Transport', personne: null,
  interventionIds: [], liensTexte: [], note: null, ...champs,
});

function noter(etat, champs) {
  const b = normaliserFinance(brouillon(champs));
  const { erreurs } = verifierFinance(b, etat, JOUR);
  assert.deepEqual(erreurs, []);
  const res = preparerFinance(b, etat, MAINTENANT);
  appliquer(etat, res);
  return res.finance;
}

/** Une opération à trois interventions le 08/12/2026 et une autre le 09/12/2026. */
function etatTroisInterventions() {
  const etat = etatVide();
  saisir(etat, {
    date: '2026-12-08',
    interventions: [
      { nom: 'Laparotomie pour péritonite', niveau: 'Assistance' },
      { nom: 'Appendicectomie', niveau: 'Observation' },
      { nom: 'Cholécystectomie', niveau: 'Observation' },
    ],
  });
  saisir(etat, { date: '2026-12-09', interventions: [{ nom: 'Cure de hernie inguinale', niveau: 'Assistance' }] });
  const itv = [...etat.interventions.values()].sort((a, b) => a.numero - b.numero);
  return { etat, itv };
}

function jeuDe(etat) {
  const jeu = {};
  for (const t of TABLES) jeu[t] = [...etat[t].values()];
  jeu.reglages = { ...etat.reglages };
  jeu.compteurs = { ...etat.compteurs };
  return jeu;
}

// ------------------------------------------------------------ règles des liens

test('liens : la 1re intervention, puis les autres ; sans doublon ; un lien introuvable gardé', () => {
  assert.deepEqual(champsLiens(['a', 'b', 'a', 'c'], []), {
    interventionId: 'a', lienTexte: null, autresInterventionIds: ['b', 'c'], autresLiensTexte: null,
  });
  assert.deepEqual(champsLiens([], []), { interventionId: null, lienTexte: null, autresInterventionIds: null, autresLiensTexte: null });
  // Sans intervention trouvée, le 1er lien du classeur reste à sa place (comme avant la version 1.6).
  assert.deepEqual(champsLiens([], [' INT-000099 · x ', 'INT-000098 · y']), {
    interventionId: null, lienTexte: 'INT-000099 · x', autresInterventionIds: null, autresLiensTexte: ['INT-000098 · y'],
  });
  assert.deepEqual(champsLiens(['a'], ['INT-000099 · x']), {
    interventionId: 'a', lienTexte: null, autresInterventionIds: null, autresLiensTexte: ['INT-000099 · x'],
  });
  const f = { interventionId: 'a', autresInterventionIds: ['b', 'a', null], lienTexte: null, autresLiensTexte: ['t'] };
  assert.deepEqual(interventionsDeLaLigne(f), ['a', 'b']);
  assert.ok(lieeA(f, 'b'));
  assert.ok(!lieeA(f, 'z'));
  assert.ok(!lieeA(f, null));
  assert.deepEqual(liensTexteDe(f), ['t']);
  // Une ligne d'avant la version 1.6 (une seule intervention, champs absents) se lit pareil.
  assert.deepEqual(interventionsDeLaLigne({ interventionId: 'a' }), ['a']);
  assert.deepEqual(interventionsDeLaLigne({}), []);
});

test('saisie : une dépense pour trois interventions, relue pour la modifier, puis réduite à une', () => {
  const { etat, itv } = etatTroisInterventions();
  const f = noter(etat, { interventionIds: [itv[0].id, itv[1].id, itv[2].id] });
  assert.equal(f.numero, 1);
  assert.equal(f.interventionId, itv[0].id);
  assert.deepEqual(f.autresInterventionIds, [itv[1].id, itv[2].id]);
  assert.equal(f.lienTexte, null);
  assert.equal(f.autresLiensTexte, null);

  const b = brouillonDepuisFinance(f.id, etat);
  assert.deepEqual(b.interventionIds, [itv[0].id, itv[1].id, itv[2].id]);
  assert.deepEqual(b.liensTexte, []);

  // On retire la 1re : la suivante prend sa place.
  const modifiee = noter(etat, { ...b, interventionIds: [itv[1].id, itv[2].id] });
  assert.equal(modifiee.id, f.id);
  assert.equal(modifiee.numero, 1);
  assert.equal(modifiee.interventionId, itv[1].id);
  assert.deepEqual(modifiee.autresInterventionIds, [itv[2].id]);
  assert.equal(etat.compteurs.FIN, 1);

  // Plus qu'une : plus d'« autres ».
  const une = noter(etat, { ...brouillonDepuisFinance(f.id, etat), interventionIds: [itv[2].id] });
  assert.equal(une.interventionId, itv[2].id);
  assert.equal(une.autresInterventionIds, null);

  // Aucune : la ligne n'est plus reliée.
  const aucune = noter(etat, { ...brouillonDepuisFinance(f.id, etat), interventionIds: [] });
  assert.equal(aucune.interventionId, null);
  assert.equal(aucune.autresInterventionIds, null);
});

test('saisie : une ligne d’avant 1.6 (une intervention) se modifie sans rien perdre ; trop de liens refusés', () => {
  const { etat, itv } = etatTroisInterventions();
  const f = noter(etat, { interventionIds: [itv[0].id] });
  // Telle qu'enregistrée par la version 1.5 : pas de champs « autres ».
  const ancienne = { ...f };
  delete ancienne.autresInterventionIds;
  delete ancienne.autresLiensTexte;
  etat.finances.set(f.id, ancienne);
  const b = brouillonDepuisFinance(f.id, etat);
  assert.deepEqual(b.interventionIds, [itv[0].id]);
  // Rien changé : pas de nouvelle version de la ligne.
  const res = preparerFinance(normaliserFinance(b), etat, MAINTENANT);
  assert.deepEqual(res.finances, []);

  // Un ancien brouillon (interventionId, lienTexte) est encore compris.
  const vieux = normaliserFinance({ ...brouillon({}), interventionIds: undefined, liensTexte: undefined, interventionId: itv[1].id, lienTexte: 'x' });
  assert.equal(vieux.interventionId, itv[1].id);
  assert.equal(vieux.autresInterventionIds, null);
  assert.deepEqual(vieux.autresLiensTexte, ['x']);

  const trop = normaliserFinance(brouillon({ interventionIds: Array.from({ length: LIENS_MAX + 1 }, (_, i) => `id-${i}`) }));
  assert.ok(verifierFinance(trop, etat, JOUR).erreurs.some((e) => /au plus/.test(e)));
});

test('totaux : une ligne partagée compte une seule fois, en entier, jamais divisée', () => {
  const { etat, itv } = etatTroisInterventions();
  noter(etat, { montantTexte: '6000', interventionIds: [itv[0].id, itv[1].id, itv[2].id] });
  noter(etat, { montantTexte: '1000', interventionIds: [itv[3].id], date: '2026-12-09' });
  const lignes = lignesFinances(etat.finances, []);
  assert.equal(lignes.length, 2);
  assert.equal(espaces(texteSomme(totauxFinances(lignes).depense)), '7 000 CDF');
  // Sur chaque intervention liée : la ligne compte en entier.
  for (const i of itv.slice(0, 3)) {
    const liees = lignes.filter((l) => lieeA(l.f, i.id));
    assert.equal(liees.length, 1);
    assert.equal(espaces(texteSomme(totauxFinances(liees).depense)), '6 000 CDF');
  }
  assert.equal(lignes.filter((l) => lieeA(l.f, itv[3].id)).length, 1);
});

test('CSV : une colonne « Interventions liées », séparées par « ; »', () => {
  const { etat, itv } = etatTroisInterventions();
  noter(etat, { interventionIds: [itv[0].id, itv[1].id] });
  const lignes = lignesFinances(etat.finances, []);
  const nom = new Map(itv.map((i) => [i.id, `INT-00000${i.numero} · ${i.nom}`]));
  const tab = lignesCsvFinances(lignes, (f) => interventionsDeLaLigne(f).map((id) => nom.get(id)));
  const col = COLONNES_FINANCES.indexOf('Interventions liées');
  assert.ok(col > 0);
  assert.equal(tab[1][col], 'INT-000001 · Laparotomie pour péritonite ; INT-000002 · Appendicectomie');
});

// ------------------------------------------------------------ sauvegarde

test('sauvegarde (format 4 et plus) : les autres interventions sont gardées ; format 3 relu ; valeur abîmée refusée', () => {
  assert.ok(VERSION_FORMAT >= 4);
  const { etat, itv } = etatTroisInterventions();
  noter(etat, { interventionIds: [itv[0].id, itv[1].id, itv[2].id] });
  const jeu = jeuDe(etat);
  const texte = texteSauvegarde(creerSauvegarde(jeu, { versionApp: '1.6.0', versionBase: 2, maintenant: MAINTENANT }));
  const lu = lireSauvegarde(texte, { versionBase: 2 });
  assert.deepEqual(lu.erreurs, []);
  assert.deepEqual(lu.jeu.finances[0].autresInterventionIds, [itv[1].id, itv[2].id]);
  assert.equal(lu.jeu.finances[0].autresLiensTexte, null);

  // Une sauvegarde de la version 1.5 (format 3) n'a pas ces champs : une seule intervention.
  const ancienne = JSON.parse(texte);
  ancienne.versionFormat = 3;
  for (const f of ancienne.donnees.finances) { delete f.autresInterventionIds; delete f.autresLiensTexte; }
  const luAncienne = lireSauvegarde(JSON.stringify(ancienne), { versionBase: 2 });
  assert.deepEqual(luAncienne.erreurs, []);
  assert.equal(luAncienne.jeu.finances[0].interventionId, itv[0].id);
  assert.equal(luAncienne.jeu.finances[0].autresInterventionIds, null);
  assert.deepEqual(luAncienne.absents, { tables: [], listes: [], communes: true });

  // Des liens qui ne sont pas une liste : rien n'est restauré.
  for (const faux of ['texte', [''], [3]]) {
    const abime = JSON.parse(texte);
    abime.donnees.finances[0].autresInterventionIds = faux;
    assert.ok(lireSauvegarde(JSON.stringify(abime), { versionBase: 2 }).erreurs.length > 0, JSON.stringify(faux));
  }
  const abime = JSON.parse(texte);
  abime.donnees.finances[0].autresLiensTexte = [1];
  assert.ok(lireSauvegarde(JSON.stringify(abime), { versionBase: 2 }).erreurs.length > 0);
});

// ------------------------------------------------------------ classeur

test('classeur : colonne M, une intervention par ligne ; aller-retour ; liens introuvables gardés', async () => {
  const { etat, itv } = etatTroisInterventions();
  noter(etat, { interventionIds: [itv[0].id, itv[1].id, itv[2].id], liensTexte: ['INT-000099 · 01/01/2026 · Inconnue'] });
  const jeu = jeuDe(etat);
  const { octets, erreurs } = await exporterClasseur(MODELE, jeu, { maintenant: new Date(MAINTENANT) });
  assert.deepEqual(erreurs, []);
  const feuille = await (await ouvrirClasseur(octets)).lireOnglet(ONGLETS.finances.nom);
  assert.equal(feuille.cellules.get('K2'), 'INT-000001 · 08/12/2026 · Laparotomie pour péritonite');
  assert.equal(feuille.cellules.get('M2'),
    'INT-000002 · 08/12/2026 · Appendicectomie\nINT-000003 · 08/12/2026 · Cholécystectomie\nINT-000099 · 01/01/2026 · Inconnue');

  const r = await importerFichierClasseur(octets, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.champsAbsents, {});
  const f = r.jeu.finances[0];
  const numero = new Map(r.jeu.interventions.map((i) => [i.id, i.numero]));
  assert.equal(numero.get(f.interventionId), 1);
  assert.deepEqual(f.autresInterventionIds.map((id) => numero.get(id)), [2, 3]);
  assert.deepEqual(f.autresLiensTexte, ['INT-000099 · 01/01/2026 · Inconnue']);
  assert.ok(r.avertissements.some((a) => /FIN-00001.*Autres interventions liées.*INT-000099.*gardé tel quel/.test(a)));
});

test('classeur : numéros tapés à la main (séparés par des virgules), K vide', async () => {
  const { etat, itv } = etatTroisInterventions();
  noter(etat, {});
  const jeu = jeuDe(etat);
  const { octets } = await exporterClasseur(MODELE, jeu, { maintenant: new Date(MAINTENANT) });
  const classeur = await ouvrirClasseur(octets);
  const lireOnglet = classeur.lireOnglet;
  const modifie = {
    ...classeur,
    async lireOnglet(nom) {
      const feuille = await lireOnglet(nom);
      if (nom === ONGLETS.finances.nom) feuille.lignes.get(2).set('M', 'int-000003, INT-000002 et INT-000097');
      return feuille;
    },
  };
  const r = await importerClasseur(modifie, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  const f = r.jeu.finances[0];
  const numero = new Map(r.jeu.interventions.map((i) => [i.id, i.numero]));
  // Sans intervention en K, la 1re de M devient l'intervention principale.
  assert.equal(numero.get(f.interventionId), 3);
  assert.deepEqual(f.autresInterventionIds.map((id) => numero.get(id)), [2]);
  assert.deepEqual(f.autresLiensTexte, ['INT-000097']);
  assert.equal(itv.length, 4);
});

test('classeur de la version 1.5 (sans colonne M) : « Fusionner » garde les autres interventions de l’app', async () => {
  const { etat, itv } = etatTroisInterventions();
  noter(etat, { interventionIds: [itv[0].id, itv[1].id] });
  const actuel = jeuDe(etat);
  const { octets } = await exporterClasseur(MODELE, actuel, { maintenant: new Date(MAINTENANT) });
  const classeur = await ouvrirClasseur(octets);
  const lireOnglet = classeur.lireOnglet;
  const ancien = {
    ...classeur,
    async lireOnglet(nom) {
      const feuille = await lireOnglet(nom);
      if (nom === ONGLETS.finances.nom) for (const cellules of feuille.lignes.values()) cellules.delete('M');
      return feuille;
    },
  };
  const r = await importerClasseur(ancien, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.champsAbsents, { finances: ['autresInterventionIds', 'autresLiensTexte'] });
  assert.ok(r.avertissements.some((a) => /pas de colonne « Autres interventions liées \(une par ligne\) » \(classeur d’avant la version 1\.6/.test(a)));
  assert.equal(r.jeu.finances[0].autresInterventionIds, null);

  const { jeu } = preparerFusion(actuel, r.jeu, { champsAbsents: r.champsAbsents, maintenant: MAINTENANT });
  const f = jeu.finances.find((x) => x.numero === 1);
  assert.equal(f.interventionId, itv[0].id);
  assert.deepEqual(f.autresInterventionIds, [itv[1].id]);

  // Un classeur 1.6 qui a bien la colonne M (vide) l'emporte : la fusion la vide.
  const vide = preparerFusion(actuel, r.jeu, { maintenant: MAINTENANT }).jeu;
  assert.equal(vide.finances.find((x) => x.numero === 1).autresInterventionIds, null);
});

test('fusion : les autres interventions du classeur sont reliées aux interventions de l’app', async () => {
  const { etat, itv } = etatTroisInterventions();
  noter(etat, { interventionIds: [itv[3].id, itv[0].id] });
  const jeu = jeuDe(etat);
  const { octets } = await exporterClasseur(MODELE, jeu, { maintenant: new Date(MAINTENANT) });
  const r = await importerFichierClasseur(octets, { maintenant: MAINTENANT });
  // Le carnet de l'app a les mêmes interventions (mêmes numéros), mais pas encore la ligne d'argent.
  const actuel = { ...jeu, finances: [] };
  const fusion = preparerFusion(actuel, r.jeu, { maintenant: MAINTENANT }).jeu;
  const f = fusion.finances[0];
  assert.equal(f.interventionId, itv[3].id);
  assert.deepEqual(f.autresInterventionIds, [itv[0].id]);
});

test('le classeur TEST : la ligne reçue après la laparotomie est aussi liée à la kystectomie', async () => {
  const r = await importerFichierClasseur(readFileSync(new URL('../../outils/sheet/surgilog-test.xlsx', import.meta.url)), { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  const numero = new Map(r.jeu.interventions.map((i) => [i.id, i.numero]));
  const recu = r.jeu.finances.find((f) => f.sorte === 'Reçu');
  assert.equal(numero.get(recu.interventionId), 6);
  assert.deepEqual(recu.autresInterventionIds.map((id) => numero.get(id)), [7]);
});
