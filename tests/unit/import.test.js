// Tests de la lecture des .xlsx (zip, XML) et de l'import du classeur (données fictives TEST).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lireZip, extraire, ecrireZip, crc32, ErreurZip } from '../../js/xlsx/zip.js';
import { lireXml, enfants, texteDirect, ErreurXml } from '../../js/xlsx/xml.js';
import { ouvrirClasseur } from '../../js/xlsx/classeur.js';
import { importerFichierClasseur, importerClasseur } from '../../js/xlsx/import.js';
import { ONGLETS, PARAMETRES } from '../../js/xlsx/format.js';
import { elementsParDefaut } from '../../js/donnees/listes-defaut.js';
import { NOMS_LISTES } from '../../js/donnees/modele.js';
import { construireVue, pointsACorriger } from '../../js/calculs/calculs.js';

const DOSSIER = new URL('../../outils/sheet/', import.meta.url);
const lireFichier = (nom) => readFileSync(new URL(nom, DOSSIER));
const MAINTENANT = '2026-12-19T10:00:00.000Z';
const JOUR = '2026-12-19';

// ------------------------------------------------------------ zip et XML

test('zip : relecture du modèle et recopie à l’identique', async () => {
  const octets = lireFichier('surgilog-modele.xlsx');
  const entrees = lireZip(octets);
  assert.ok(entrees.some((e) => e.nom === 'xl/workbook.xml'));
  const copie = await ecrireZip(entrees.map((entree) => ({ entree })));
  assert.equal(Buffer.compare(Buffer.from(copie), octets), 0);
});

test('zip : nouveau contenu compressé, relu avec son CRC', async () => {
  const texte = 'TEST é ’ · <xml/>'.repeat(50);
  const zip = await ecrireZip([{ nom: 'a.txt', donnees: texte }, { nom: 'dossier/b.bin', donnees: new Uint8Array([1, 2, 3]) }]);
  const [a, b] = lireZip(zip);
  assert.equal(new TextDecoder().decode(await extraire(a)), texte);
  assert.deepEqual([...await extraire(b)], [1, 2, 3]);
  assert.equal(a.crc, crc32(new TextEncoder().encode(texte)));
  // Une donnée abîmée est détectée.
  const abime = Uint8Array.from(zip);
  abime[a.brut.byteOffset + 3] ^= 0xff;
  await assert.rejects(extraire(lireZip(abime)[0]));
  assert.throws(() => lireZip(new Uint8Array(100)), ErreurZip);
});

test('XML : entités, CDATA, préfixes, balises vides', () => {
  const doc = lireXml('<?xml version="1.0"?><!-- c --><x:a xmlns:x="u" n="1 &amp; 2"><x:b>&lt;é&#233;&#xE9;&apos;</x:b><c/><![CDATA[<brut>]]></x:a>');
  assert.equal(doc.local, 'a');
  assert.equal(doc.attrs.n, '1 & 2');
  assert.equal(texteDirect(enfants(doc, 'b')[0]), "<ééé'");
  assert.equal(enfants(doc, 'c').length, 1);
  assert.equal(texteDirect(doc), '<brut>');
  assert.throws(() => lireXml('<a><b></a>'), ErreurXml);
  assert.throws(() => lireXml('<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'), ErreurXml);
});

test('classeur : onglets résolus par leurs relations, textes partagés et nombres', async () => {
  const c = await ouvrirClasseur(lireFichier('export-google-test.xlsx'));
  assert.equal(c.date1904, false);
  assert.ok(c.onglets.includes('03 Fiches d’interventions'));
  const reg = await c.lireOnglet('01 Registre opératoire');
  assert.equal(reg.cellules.get('A2'), 'INT-000001');
  assert.equal(reg.cellules.get('B2'), 46329);
  assert.equal(reg.cellules.get('K2'), 60);
  assert.equal(reg.cellules.get('C2'), 'Appendicectomie');
});

// ------------------------------------------------------------ import du classeur Google (TEST)

test('import du classeur exporté par Google : contenu et regroupement', async () => {
  const r = await importerFichierClasseur(lireFichier('export-google-test.xlsx'), { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.resume, { operations: 6, interventions: 8, gestes: 5, listes: 133, fiches: 1, notes: 1, evaluations: 4, stages: 1, finances: 0 });
  const j = r.jeu;
  const itv = (n) => j.interventions.find((i) => i.numero === n);
  const op = (n) => j.operations.find((o) => o.id === itv(n).operationId);
  // INT-000007 et INT-000008 sont dans l'opération de INT-000006, dont les champs viennent.
  assert.equal(op(7), op(6));
  assert.equal(op(8), op(6));
  assert.deepEqual([itv(6).ordre, itv(7).ordre, itv(8).ordre], [0, 1, 2]);
  assert.equal(op(8).date, '2026-12-08');
  assert.equal(op(8).duree, 90);
  assert.equal(op(1).date, '2026-11-03');
  assert.equal(op(1).etablissement, 'TEST Hôpital A');
  assert.equal(op(1).anesthesie, 'Générale');
  assert.equal(itv(1).diagnostic, 'TEST appendicite aiguë');
  assert.equal(itv(4).niveau, null);
  assert.equal(op(5).date, '2027-03-01');
  // Avertissements attendus
  assert.ok(r.avertissements.some((a) => /INT-000008.*date différente/.test(a)));
  assert.ok(r.avertissements.some((a) => /INT-000008.*durée ignorée/.test(a)));
  assert.ok(r.avertissements.some((a) => /GES-000004.*intervention introuvable/.test(a)));
  // Gestes
  const ges = (n) => j.gestes.find((g) => g.numero === n);
  assert.equal(ges(1).interventionId, itv(2).id);
  assert.equal(ges(3).repetitions, null);
  assert.equal(ges(2).repetitions, 2);
  assert.deepEqual([ges(1).ordre, ges(2).ordre, ges(3).ordre], [0, 1, 2]);
  assert.equal(ges(4).interventionId, null);
  assert.equal(ges(4).lienTexte, 'INT-000099 · 01/01/2026 · Inconnue');
  assert.equal(ges(5).interventionId, itv(1).id);
  assert.equal(ges(5).geste, null);
  // Autres onglets
  assert.equal(j.fiches[0].intervention, 'Appendicectomie');
  assert.equal(j.fiches[0].rubriques.length, 14);
  assert.equal(j.notes[0].interventionId, itv(2).id);
  assert.equal(j.notes[0].statut, 'En cours');
  const eva3 = j.evaluations.find((e) => e.numero === 3);
  assert.equal(eva3.niveau, "Validé par l'encadreur");
  assert.equal(eva3.encadreur, null);
  assert.deepEqual([j.stages[0].debut, j.stages[0].fin], ['2026-11-01', '2026-12-31']);
  // Paramètres
  assert.equal(j.reglages.dateDebut, '2026-01-01');
  assert.equal(r.dateDebutLue, '2026-01-01');
  assert.deepEqual(j.listes.filter((l) => l.liste === 'etablissements').map((l) => l.valeur), ['TEST Hôpital A']);
  assert.equal(j.listes.find((l) => l.valeur === 'Cure de hernie inguinale').objectif, 20);
  assert.deepEqual(j.compteurs, { INT: 8, GES: 5, FIC: 1, NOT: 1, EVA: 4, STG: 1, FIN: 0 });
});

test('import : les points à corriger du classeur sont retrouvés', async () => {
  const r = await importerFichierClasseur(lireFichier('export-google-test.xlsx'), { maintenant: MAINTENANT });
  const vue = construireVue(r.jeu);
  const p = pointsACorriger(vue, JOUR);
  const statut = (n) => p.statuts.get(vue.lignes.find((l) => l.numero === n).id);
  assert.equal(statut(4), 'À compléter : niveau');
  assert.equal(statut(5), 'Date future');
  assert.equal(statut(2), 'Doublon possible');
  assert.equal(statut(3), 'Doublon possible');
  assert.equal(statut(6), 'OK');
  assert.equal(p.resume.gestes, 2);
});

test('les listes par défaut de l’app sont exactement celles du modèle', async () => {
  const r = await importerFichierClasseur(lireFichier('surgilog-modele.xlsx'), { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.avertissements, []);
  const defaut = elementsParDefaut();
  for (const nom of NOMS_LISTES) {
    const lus = r.jeu.listes.filter((l) => l.liste === nom).sort((a, b) => a.ordre - b.ordre)
      .map((l) => ({ valeur: l.valeur, specialite: l.specialite, objectif: l.objectif, categorie: l.categorie }));
    const attendus = defaut[nom].map((e) => ({ valeur: e.valeur, specialite: e.specialite ?? null, objectif: e.objectif ?? null, categorie: e.categorie ?? null }));
    assert.deepEqual(lus, attendus, nom);
  }
  assert.equal(r.resume.interventions, 0);
});

// ------------------------------------------------------------ cas particuliers (classeur fabriqué)

/** Classeur en mémoire : { 'onglet': [[A1, B1, …], [A2, B2, …]] }. En-têtes du modèle ajoutés. */
function fauxClasseur(contenu, { date1904 = false, sansEntetes = false } = {}) {
  const onglets = {};
  for (const [cle, def] of Object.entries(ONGLETS)) {
    const entetes = { ...def.entetes };
    for (const c of def.colonnes) entetes[c.col] = c.entete;
    onglets[def.nom] = { entetes, lignes: contenu[cle] || [] };
  }
  onglets[PARAMETRES.nom] = { entetes: PARAMETRES.entetes, lignes: contenu.parametres || [] };
  if (contenu.sans) for (const s of contenu.sans) delete onglets[s];
  return {
    onglets: Object.keys(onglets),
    date1904,
    async lireOnglet(nom) {
      const o = onglets[nom];
      const lignes = new Map();
      const cellules = new Map();
      const mettre = (n, col, v) => {
        if (v === null || v === undefined) return;
        if (!lignes.has(n)) lignes.set(n, new Map());
        lignes.get(n).set(col, v);
        cellules.set(col + n, v);
      };
      if (!sansEntetes) for (const [col, v] of Object.entries(o.entetes)) mettre(1, col, v);
      o.lignes.forEach((ligne, i) => {
        if (Array.isArray(ligne)) ligne.forEach((v, k) => mettre(i + 2, String.fromCharCode(65 + k), v));
        else for (const [col, v] of Object.entries(ligne)) mettre(i + 2, col, v);
      });
      return { lignes, cellules, derniereLigne: o.lignes.length + 1 };
    },
  };
}

const ligneReg = (n, date, nom, niveau, lien = null, autres = {}) =>
  ({ A: `INT-${String(n).padStart(6, '0')}`, B: date, C: nom, D: niveau, H: 'TEST Hôpital A', O: lien, ...autres });

test('import : onglet registre absent, en-tête modifié, numéro en double', async () => {
  const sansRegistre = await importerClasseur(fauxClasseur({ sans: ['01 Registre opératoire'] }));
  assert.match(sansRegistre.erreurs[0], /ne ressemble pas au classeur SURGILOG/);
  const entetes = await importerClasseur(fauxClasseur({}, { sansEntetes: true }));
  assert.match(entetes.erreurs[0], /en colonne A, l’en-tête « ID intervention » est attendu/);
  const double = await importerClasseur(fauxClasseur({
    registre: [ligneReg(1, 46329, 'Appendicectomie', 'Observation'), ligneReg(1, 46330, 'Césarienne', 'Assistance')],
  }));
  assert.match(double.erreurs[0], /INT-000001 apparaît deux fois \(lignes 2 et 3\)/);
  assert.equal(double.jeu, null);
});

test('import : dates en texte, système 1904, nombres en texte', async () => {
  const r = await importerClasseur(fauxClasseur({
    registre: [
      ligneReg(1, '03/11/2026', 'Appendicectomie', 'Observation', null, { K: '45' }),
      ligneReg(2, 'demain', 'Césarienne', 'Assistance', null, { K: 'longue' }),
    ],
    parametres: [{ U: '01/10/2025' }],
  }), { maintenant: MAINTENANT });
  const ops = r.jeu.operations;
  assert.equal(ops[0].date, '2026-11-03');
  assert.equal(ops[0].duree, 45);
  assert.equal(ops[1].date, null);
  assert.equal(ops[1].duree, null);
  assert.ok(r.avertissements.some((a) => /INT-000002.*date illisible/.test(a)));
  assert.ok(r.avertissements.some((a) => /INT-000002.*durée \(min\) illisible/.test(a)));
  assert.equal(r.jeu.reglages.dateDebut, '2025-10-01');
  const r1904 = await importerClasseur(fauxClasseur({ registre: [ligneReg(1, 44867, 'Appendicectomie', 'Observation')] }, { date1904: true }));
  assert.equal(r1904.jeu.operations[0].date, '2026-11-03');
});

test('import : liens « Même opération que » en chaîne, vers soi, introuvables, en boucle', async () => {
  const etiquette = (n) => `INT-${String(n).padStart(6, '0')} · 08/12/2026 · TEST`;
  const r = await importerClasseur(fauxClasseur({
    registre: [
      ligneReg(1, 46364, 'Laparotomie pour péritonite', 'Observation'),
      ligneReg(2, 46364, 'Kystectomie ovarienne', 'Assistance', etiquette(1)),
      ligneReg(3, 46364, 'Hystérectomie', 'Assistance', etiquette(2)), // chaîne : 3 → 2 → 1
      ligneReg(4, 46364, 'Césarienne', 'Assistance', etiquette(4)), // vers elle-même
      ligneReg(5, 46364, 'Myomectomie', 'Assistance', etiquette(99)), // introuvable
      ligneReg(6, 46364, 'Circoncision', 'Assistance', 'n’importe quoi'), // illisible
      ligneReg(7, 46364, 'Orchidopexie', 'Assistance', etiquette(8)), // boucle 7 ↔ 8
      ligneReg(8, 46364, 'Orchidectomie', 'Assistance', etiquette(7)),
    ],
  }), { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  const opDe = (n) => r.jeu.interventions.find((i) => i.numero === n).operationId;
  assert.equal(opDe(2), opDe(1));
  assert.equal(opDe(3), opDe(1));
  for (const n of [4, 5, 6]) assert.notEqual(opDe(n), opDe(1));
  assert.equal(opDe(7), opDe(8));
  assert.equal(r.jeu.interventions.find((i) => i.numero === 7).ordre, 0);
  assert.equal(r.jeu.operations.length, 5);
  assert.ok(r.avertissements.some((a) => /INT-000004.*même ligne/.test(a)));
  assert.ok(r.avertissements.some((a) => /INT-000005.*INT-000099, introuvable/.test(a)));
  assert.ok(r.avertissements.some((a) => /INT-000006.*illisible/.test(a)));
  assert.ok(r.avertissements.some((a) => /INT-000007.*en boucle/.test(a)));
});

test('import : numéro manquant en colonne A, niveaux inconnus, listes en double', async () => {
  const r = await importerClasseur(fauxClasseur({
    registre: [{ B: 46329, C: 'Appendicectomie', D: 'Super niveau' }],
    gestes: [{ A: 'GES-000001', C: 'Dissection', D: 'Assistance', E: 0 }],
    parametres: [{ A: 'TEST Hôpital A', M: 'Observation' }, { A: 'TEST Hôpital A' }],
  }), { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  assert.equal(r.jeu.interventions[0].numero, 1);
  assert.equal(r.jeu.interventions[0].niveau, 'Super niveau');
  assert.equal(r.jeu.gestes[0].repetitions, null);
  assert.equal(r.jeu.listes.filter((l) => l.liste === 'etablissements').length, 1);
  const textes = r.avertissements.join('\n');
  assert.match(textes, /numéro absent ou illisible/);
  assert.match(textes, /niveau de participation inconnu « Super niveau »/);
  assert.match(textes, /répétitions hors limites/);
  assert.match(textes, /apparaît deux fois dans la liste « Établissements »/);
  assert.match(textes, /« Niveaux de participation » a été modifiée/);
  assert.match(textes, /Date de début de formation absente/);
});
