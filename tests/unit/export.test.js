// Tests de l'export vers le classeur SURGILOG et de l'aller-retour import → export → import
// (données fictives TEST uniquement).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lireZip, extraireTexte } from '../../js/xlsx/zip.js';
import { ouvrirClasseur } from '../../js/xlsx/classeur.js';
import { importerFichierClasseur } from '../../js/xlsx/import.js';
import { exporterClasseur, verifierExport, etiquetteIntervention, nomFichierClasseur } from '../../js/xlsx/export.js';
import { ONGLETS, PARAMETRES } from '../../js/xlsx/format.js';
import { jeuVide, nouvelEnregistrement, compteursAJour } from '../../js/donnees/enregistrements.js';
import { LISTES } from '../../js/donnees/modele.js';

const DOSSIER = new URL('../../outils/sheet/', import.meta.url);
const lireFichier = (nom) => new Uint8Array(readFileSync(new URL(nom, DOSSIER)));
const MODELE = lireFichier('surgilog-modele.xlsx');
const MAINTENANT = '2026-12-19T10:00:00.000Z';

const importer = async (octets) => {
  const r = await importerFichierClasseur(octets, { maintenant: MAINTENANT });
  assert.deepEqual(r.erreurs, []);
  return r;
};

const exporter = async (jeu) => {
  const r = await exporterClasseur(MODELE, jeu, { maintenant: new Date(2026, 11, 19, 10, 0, 0) });
  assert.deepEqual(r.erreurs, []);
  return r.octets;
};

/**
 * Forme comparable d'un jeu de données : sans identifiants ni dates techniques.
 * Les liens par identifiant deviennent des numéros (opération = numéro de sa 1re intervention).
 */
function forme(jeu) {
  const actifs = (t) => t.filter((r) => !r.supprimeLe);
  const sansTech = ({ id, creeLe, modifieLe, supprimeLe, ...reste }) => reste;
  const numeroIntervention = new Map(jeu.interventions.map((i) => [i.id, i.numero]));
  const racine = new Map(actifs(jeu.interventions).filter((i) => i.ordre === 0).map((i) => [i.operationId, i.numero]));
  const parNumero = (a, b) => a.numero - b.numero;
  return {
    operations: actifs(jeu.operations).map((o) => ({ ...sansTech(o), racine: racine.get(o.id) })).sort((a, b) => a.racine - b.racine),
    interventions: actifs(jeu.interventions).map((i) => ({ ...sansTech(i), operationId: racine.get(i.operationId) })).sort(parNumero),
    gestes: actifs(jeu.gestes).map((g) => ({ ...sansTech(g), interventionId: numeroIntervention.get(g.interventionId) ?? null })).sort(parNumero),
    notes: actifs(jeu.notes).map((n) => ({ ...sansTech(n), interventionId: numeroIntervention.get(n.interventionId) ?? null })).sort(parNumero),
    // Pour les listes, seul compte l'ordre relatif (le classeur ne garde que la position).
    listes: actifs(jeu.listes).map((e) => ({ ...sansTech(e), commune: e.commune ?? null }))
      .sort((a, b) => a.liste.localeCompare(b.liste) || a.ordre - b.ordre)
      .map((e, i, t) => ({ ...e, ordre: t.slice(0, i).filter((x) => x.liste === e.liste).length })),
    fiches: actifs(jeu.fiches).map(sansTech).sort(parNumero),
    evaluations: actifs(jeu.evaluations).map(sansTech).sort(parNumero),
    stages: actifs(jeu.stages).map(sansTech).sort(parNumero),
    finances: actifs(jeu.finances).map((f) => ({
      ...sansTech(f),
      interventionId: numeroIntervention.get(f.interventionId) ?? null,
      autresInterventionIds: f.autresInterventionIds ? f.autresInterventionIds.map((id) => numeroIntervention.get(id) ?? null) : null,
      autresLiensTexte: f.autresLiensTexte ?? null,
      centres: f.centres ?? null,
      partsCentres: f.partsCentres ?? null,
    })).sort(parNumero),
    dateDebut: jeu.reglages.dateDebut,
    compteurs: jeu.compteurs,
  };
}

// ------------------------------------------------------------ aller-retour

test('aller-retour : classeur de Google → app → classeur → app redonne exactement les mêmes données', async () => {
  const premier = await importer(lireFichier('export-google-test.xlsx'));
  const second = await importer(await exporter(premier.jeu));
  assert.deepEqual(forme(second.jeu), forme(premier.jeu));
  assert.deepEqual(second.resume, premier.resume);
  // Il ne reste que l'avertissement du geste rattaché à une intervention qui n'existe pas.
  assert.equal(second.avertissements.length, 1);
  assert.match(second.avertissements[0], /GES-000004.*introuvable/);
});

test('aller-retour : modèle rempli de données TEST', async () => {
  const premier = await importer(lireFichier('surgilog-test.xlsx'));
  assert.ok(premier.resume.interventions > 0);
  const second = await importer(await exporter(premier.jeu));
  assert.deepEqual(forme(second.jeu), forme(premier.jeu));
});

/** Petit carnet saisi dans l'app : 2 opérations, dont une à 3 interventions, textes particuliers. */
function carnetApp() {
  const jeu = jeuVide(MAINTENANT);
  const n = (champs) => nouvelEnregistrement(champs, MAINTENANT);
  const op1 = n({ date: '2026-12-10', etablissement: 'TEST Hôpital A', service: 'TEST Service 1', encadreur: 'TEST Dr B',
    urgence: 'Urgence', typeIntervention: 'Chirurgie ouverte', anesthesie: 'Générale', duree: 125 });
  const op2 = n({ date: '2026-12-11', etablissement: 'TEST Clinique « B » & Cie', service: null, encadreur: null,
    urgence: null, typeIntervention: null, anesthesie: null, duree: null });
  jeu.operations.push(op1, op2);
  const i1 = n({ numero: 3, operationId: op1.id, ordre: 0, nom: 'Laparotomie exploratrice', niveau: 'Assistance',
    diagnostic: 'TEST ligne 1\nligne 2 <b> & "guillemets" ’', difficultes: 'TEST 🩺 accents éèàçœ', resultat: null,
    traitementPer: 'TEST antibioprophylaxie\n2 g', traitementPost: 'TEST = anticoagulation' });
  const vide = { diagnostic: null, difficultes: null, resultat: null, traitementPer: null, traitementPost: null };
  const i2 = n({ numero: 4, operationId: op1.id, ordre: 1, nom: 'Appendicectomie', niveau: 'Observation', ...vide, resultat: 'TEST', traitementPost: 'TEST antalgiques' });
  const i3 = n({ numero: 7, operationId: op1.id, ordre: 2, nom: 'Nom hors liste TEST', niveau: null, ...vide });
  const i4 = n({ numero: 5, operationId: op2.id, ordre: 0, nom: 'Thyroïdectomie', niveau: "Autonomie validée par l'encadreur", ...vide });
  const supprimee = { ...n({ numero: 6, operationId: op2.id, ordre: 1, nom: 'Mastectomie', niveau: 'Assistance', ...vide, diagnostic: 'TEST supprimée' }), supprimeLe: MAINTENANT };
  jeu.interventions.push(i1, i2, i3, i4, supprimee);
  jeu.gestes.push(
    n({ numero: 1, interventionId: i2.id, lienTexte: null, ordre: 0, geste: 'Incision cutanée', niveau: 'Assistance', repetitions: 3, maitrise: null, encadreur: 'TEST Dr B', commentaires: 'TEST' }),
    n({ numero: 2, interventionId: null, lienTexte: 'INT-000099 · 01/01/2026 · Inconnue', ordre: 0, geste: 'Dissection', niveau: null, repetitions: null, maitrise: null, encadreur: null, commentaires: null }),
  );
  jeu.notes.push(n({ numero: 2, date: '2026-12-12', sujet: 'TEST sujet', specialite: null, interventionId: i4.id, lienTexte: null,
    appris: 'TEST', questions: null, aReviser: null, references: null, statut: 'À réviser' }));
  jeu.fiches.push(n({ numero: 1, intervention: 'Thyroïdectomie', rubriques: ['TEST définition', ...new Array(12).fill(null), 'TEST réf.'],
    reglesOr: 'TEST vérifier les récurrents\nTEST calcémie après' }));
  jeu.evaluations.push(n({ numero: 1, competence: 'Sutures', niveau: 'Observé', date: '2026-12-01', encadreur: null, commentaires: null }));
  jeu.stages.push(n({ numero: 1, etablissement: 'TEST Hôpital A', service: 'TEST Service 1', specialite: null, encadreur: null,
    debut: '2026-11-01', fin: null, objectifs: null, bilan: null }));
  // Finances : un jour lié à une intervention, un mois estimé, une période estimée, une ligne supprimée.
  const fin = (champs) => n({ precision: 'Jour', fin: null, approximatif: false, categorie: null, personne: null,
    interventionId: null, lienTexte: null, note: null, ...champs });
  jeu.finances.push(
    // Version 1.6 : partagée entre trois interventions (et un lien du classeur introuvable, gardé).
    fin({ numero: 1, date: '2026-12-10', sorte: 'Reçu', montant: 20, monnaie: 'USD', categorie: 'Après une intervention',
      personne: 'TEST Dr B', interventionId: i1.id, note: 'TEST = merci',
      autresInterventionIds: [i2.id, i3.id], autresLiensTexte: ['INT-000098 · 01/01/2026 · Inconnue'] }),
    // Version 1.7 : centres choisis avec leurs montants.
    fin({ numero: 2, date: '2026-12-10', sorte: 'Dépense', montant: 5000, monnaie: 'CDF', categorie: 'Transport',
      centres: ['TEST Hôpital A', 'TEST Hôpital B'], partsCentres: [3000, 2000] }),
    fin({ numero: 3, date: '2026-10-01', precision: 'Mois', sorte: 'Payé pour moi', montant: 12.5, monnaie: 'USD', approximatif: true,
      centres: ['TEST Hôpital B'] }),
    { ...fin({ numero: 4, date: '2026-12-11', sorte: 'Dépense', montant: 1, monnaie: 'USD' }), supprimeLe: MAINTENANT },
    fin({ numero: 5, date: '2026-01-01', precision: 'Période', fin: '2026-11-30', sorte: 'Dépense', montant: 300, monnaie: 'USD',
      approximatif: true, categorie: 'Logement', lienTexte: 'INT-000099 · 01/01/2026 · Inconnue' }),
  );
  // Listes : une ajoutée (avec spécialité et objectif), des retirées, un ordre changé.
  jeu.listes.push(n({ liste: 'etablissements', valeur: 'TEST Hôpital A', ordre: 0, specialite: null, objectif: null, categorie: null, commune: 'TEST Commune 1' }));
  jeu.listes.push(n({ liste: 'etablissements', valeur: 'TEST Hôpital B', ordre: 1, specialite: null, objectif: null, categorie: null, commune: null }));
  jeu.listes.push(n({ liste: 'interventions', valeur: 'TEST nouvelle intervention', ordre: 1000, specialite: 'Urologie', objectif: 12, categorie: null }));
  const interventions = jeu.listes.filter((e) => e.liste === 'interventions');
  for (const e of interventions.slice(10, 40)) e.supprimeLe = MAINTENANT;
  interventions[0].ordre = 2000;
  jeu.reglages.dateDebut = '2025-11-03';
  jeu.compteurs = compteursAJour(jeu);
  return { jeu, i1, i3 };
}

test('aller-retour : carnet saisi dans l’app (opération à plusieurs interventions, textes, listes modifiées)', async () => {
  const { jeu } = carnetApp();
  const octets = await exporter(jeu);
  const r = await importer(octets);
  assert.deepEqual(forme(r.jeu), forme(jeu));

  // Les lignes suivantes d'une opération pointent vers la 1re, sans durée ; la date est répétée.
  const reg = await (await ouvrirClasseur(octets)).lireOnglet(ONGLETS.registre.nom);
  const lien = 'INT-000003 · 10/12/2026 · Laparotomie exploratrice';
  assert.equal(reg.cellules.get('K4'), 125);
  assert.equal(reg.cellules.get('O4'), undefined);
  assert.equal(reg.cellules.get('O5'), lien);
  assert.equal(reg.cellules.get('O8'), lien);
  assert.equal(reg.cellules.get('K5'), undefined);
  assert.equal(reg.cellules.get('B8'), reg.cellules.get('B4'));
  // Une intervention supprimée n'est pas exportée : sa ligne reste vide.
  assert.equal(reg.cellules.get('C7'), undefined);
  assert.equal(reg.cellules.get('A7'), 'INT-000006');
  assert.equal(etiquetteIntervention(3, '2026-12-10', 'Laparotomie exploratrice'), lien);
  assert.equal(etiquetteIntervention(9, null, null), 'INT-000009 ·  · ');

  // Finances : « Oui » pour une estimation, montant en nombre, ligne supprimée laissée vide.
  const fin = await (await ouvrirClasseur(octets)).lireOnglet(ONGLETS.finances.nom);
  assert.equal(fin.cellules.get('E2'), 'Reçu');
  assert.equal(fin.cellules.get('K2'), lien);
  assert.equal(fin.cellules.get('M2'), 'INT-000004 · 10/12/2026 · Appendicectomie\nINT-000007 · 10/12/2026 · Nom hors liste TEST\nINT-000098 · 01/01/2026 · Inconnue');
  assert.equal(fin.cellules.get('M3'), undefined);
  // Version 1.7 : centres choisis (un par ligne, « : montant ») et commune de l'établissement (AA).
  assert.equal(fin.cellules.get('N3'), 'TEST Hôpital A : 3000\nTEST Hôpital B : 2000');
  assert.equal(fin.cellules.get('N4'), 'TEST Hôpital B');
  assert.equal(fin.cellules.get('N2'), undefined);
  const par = await (await ouvrirClasseur(octets)).lireOnglet(PARAMETRES.nom);
  assert.equal(par.cellules.get('AA1'), "Commune de l'établissement");
  const ligneA = [...par.cellules].find(([ref, v]) => /^A\d+$/.test(ref) && v === 'TEST Hôpital A')[0].slice(1);
  assert.equal(par.cellules.get(`AA${ligneA}`), 'TEST Commune 1');
  assert.equal(fin.cellules.get('F4'), 12.5);
  assert.equal(fin.cellules.get('H4'), 'Oui');
  assert.equal(fin.cellules.get('H2'), undefined);
  assert.equal(fin.cellules.get('E5'), undefined);
  assert.equal(fin.cellules.get('A5'), 'FIN-00004');
  assert.equal(fin.cellules.get('C6'), 'Période');
  assert.equal(fin.cellules.get('D6'), 46356);
  assert.equal(nomFichierClasseur('2026-12-19'), 'surgilog-classeur-2026-12-19.xlsx');
});

// ------------------------------------------------------------ le modèle est gardé intact

/** Colonnes de saisie de chaque onglet modifié (les seules que l'export a le droit de changer). */
function colonnesSaisie() {
  const cols = new Map();
  for (const def of Object.values(ONGLETS)) cols.set(def.nom, new Set(def.colonnes.map((c) => c.col)));
  const p = new Set(Object.values(LISTES).map((l) => l.colonne));
  p.add(PARAMETRES.specialiteIntervention).add(PARAMETRES.objectifIntervention).add(PARAMETRES.categorieCompetence)
    .add(PARAMETRES.communeEtablissement);
  cols.set(PARAMETRES.nom, p);
  return cols;
}

/** Retire du XML d'un onglet les cellules des colonnes de saisie (lignes 2 et suivantes) et la case U2. */
function sansSaisie(xml, colonnes) {
  return xml.replace(/<c r="([A-Z]+)(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, (tout, col, ligne) => (
    (Number(ligne) >= 2 && colonnes.has(col)) || col + ligne === PARAMETRES.dateDebut ? '' : tout));
}

test('export : seules les cases de saisie changent, le reste du modèle est recopié à l’identique', async () => {
  const { jeu } = carnetApp();
  const octets = await exporter(jeu);
  const modele = lireZip(MODELE);
  const sortie = lireZip(octets);
  assert.deepEqual(sortie.map((e) => e.nom), modele.map((e) => e.nom));

  const classeur = await ouvrirClasseur(MODELE);
  const colonnes = colonnesSaisie();
  const modifies = new Map([...colonnes.keys()].map((nom) => [classeur.cheminOnglet(nom), colonnes.get(nom)]));
  for (const [i, e] of sortie.entries()) {
    const m = modele[i];
    if (!modifies.has(e.nom)) {
      // Fichier non modifié : mêmes octets compressés, même somme de contrôle.
      assert.equal(Buffer.compare(Buffer.from(e.brut), Buffer.from(m.brut)), 0, e.nom);
      assert.equal(e.crc, m.crc, e.nom);
      continue;
    }
    const avant = await extraireTexte(m);
    const apres = await extraireTexte(e);
    assert.notEqual(apres, avant, `${e.nom} devrait être rempli`);
    assert.equal(sansSaisie(apres, modifies.get(e.nom)), sansSaisie(avant, modifies.get(e.nom)), e.nom);
  }

  // Les cases de date gardent le format jj/mm/aaaa du modèle.
  const xmlRegistre = await extraireTexte(sortie.find((e) => e.nom === classeur.cheminOnglet(ONGLETS.registre.nom)));
  assert.match(xmlRegistre, /<c r="B4" s="22"><v>46366<\/v><\/c>/);
  assert.match(xmlRegistre, /<c r="L4" s="23" t="inlineStr"><is><t xml:space="preserve">TEST ligne 1\nligne 2 &lt;b&gt; &amp; &quot;guillemets&quot; ’<\/t><\/is><\/c>/);
  const xmlParam = await extraireTexte(sortie.find((e) => e.nom === classeur.cheminOnglet(PARAMETRES.nom)));
  assert.match(xmlParam, /<c r="U2" s="38"><v>45964<\/v><\/c>/);
});

test('export d’un carnet vide : le modèle reste un modèle vide', async () => {
  const octets = await exporter(jeuVide(MAINTENANT));
  const avant = await ouvrirClasseur(MODELE);
  const apres = await ouvrirClasseur(octets);
  for (const nom of avant.onglets) {
    const a = await avant.lireOnglet(nom);
    const b = await apres.lireOnglet(nom);
    assert.deepEqual([...b.cellules], [...a.cellules], nom);
  }
  // Seul l'onglet des paramètres a été réécrit (avec les mêmes listes).
  const modifies = lireZip(octets).filter((e, i) => e.crc !== lireZip(MODELE)[i].crc).map((e) => e.nom);
  assert.deepEqual(modifies, [avant.cheminOnglet(PARAMETRES.nom)]);
});

test('export : une liste raccourcie vide les cases en trop du modèle', async () => {
  const jeu = jeuVide(MAINTENANT);
  for (const e of jeu.listes.filter((x) => x.liste === 'specialites').slice(2)) e.supprimeLe = MAINTENANT;
  const param = await (await ouvrirClasseur(await exporter(jeu))).lireOnglet(PARAMETRES.nom);
  assert.ok(param.cellules.get('D2'));
  assert.ok(param.cellules.get('D3'));
  assert.equal(param.cellules.get('D4'), undefined);
  // Les colonnes voisines (interventions, niveaux fixes) ne bougent pas.
  assert.ok(param.cellules.get('E4'));
  assert.equal(param.cellules.get('M2'), 'Observation');
});

// ------------------------------------------------------------ ce qui empêche l'export

test('export refusé quand le carnet ne tient pas dans le classeur', async () => {
  const { jeu, i1, i3 } = carnetApp();
  i1.numero = 5001;
  i3.diagnostic = 'x'.repeat(32768);
  for (let k = 0; k < 100; k++) {
    jeu.listes.push(nouvelEnregistrement({ liste: 'specialites', valeur: `TEST spécialité ${k}`, ordre: 100 + k, specialite: null, objectif: null, categorie: null }, MAINTENANT));
  }
  const erreurs = verifierExport(jeu);
  assert.equal(erreurs.length, 3);
  assert.match(erreurs[0], /5\s000 interventions .*INT-005001/);
  assert.match(erreurs[1], /Spécialités.*accepte 99/);
  assert.match(erreurs[2], /INT-000007 : texte trop long/);
  const r = await exporterClasseur(MODELE, jeu);
  assert.equal(r.octets, null);
  assert.deepEqual(r.erreurs, erreurs);
});
