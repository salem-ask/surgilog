// Finances (version 1.5) : totaux par monnaie, périodes, répartitions, export CSV.
// Ce que l'interne dépense, ce qu'il reçoit, et ce qu'on paie pour lui (« Payé pour moi »,
// compté à part : ni dans les dépenses ni dans le solde).
// Règles :
// - les monnaies (CDF, USD) ne sont jamais converties : chaque total garde ses deux montants ;
// - une ligne datée d'un jour ou d'un mois compte dans ce jour ou ce mois ; une ligne estimée sur
//   plusieurs mois ne compte que dans une période qui la contient tout entière (jamais répartie
//   au hasard entre les mois) : elle est montrée à part ;
// - le stage d'une ligne : celui de son jour ; pour un mois, celui du 15 ; aucun sur plusieurs mois.
// Ces données ne vont JAMAIS dans le bilan de formation (rapport PDF) : elles restent à l'interne.
// Fonctions pures, testées avec node --test.

import {
  SORTES_FINANCES, SORTE_DEPENSE, SORTE_RECU, SORTE_PAYE_POUR_MOI, MONNAIES, MOIS, formaterNumero,
} from '../donnees/modele.js';
import { estDateIso, finDeMois, versFr, iso } from './dates.js';
import { stagesDates, stageDe, nomStage, HORS_STAGE } from './stages.js';
import { comparerFr, normaliser } from './texte.js';
import { versCsv } from './csv.js';

const actif = (r) => r && !r.supprimeLe;
const valeurs = (c) => (c instanceof Map ? [...c.values()] : [...(c || [])]);

export const SANS_CATEGORIE = 'Sans catégorie';
export const PLUSIEURS_MOIS = 'Sur plusieurs mois';
export const SIGNE_APPROX = '≈';

// ------------------------------------------------------------ interventions liées (version 1.6)

/**
 * Interventions reliées à une ligne, dans l'ordre (la 1re, puis les autres), sans doublon.
 * Une ligne partagée entre plusieurs interventions compte une seule fois dans les totaux : son montant
 * n'est jamais divisé ni multiplié.
 */
export function interventionsDeLaLigne(f) {
  const ids = [f?.interventionId, ...(Array.isArray(f?.autresInterventionIds) ? f.autresInterventionIds : [])];
  return [...new Set(ids.filter((id) => typeof id === 'string' && id))];
}

/** Vrai si la ligne est reliée à cette intervention (en 1re ou parmi les autres). */
export function lieeA(f, interventionId) {
  return Boolean(interventionId) && interventionsDeLaLigne(f).includes(interventionId);
}

/** Liens du classeur qui ne correspondent à aucune intervention (gardés tels quels). */
export function liensTexteDe(f) {
  const textes = [f?.lienTexte, ...(Array.isArray(f?.autresLiensTexte) ? f.autresLiensTexte : [])];
  return [...new Set(textes.filter((t) => typeof t === 'string' && t.trim()))];
}

/**
 * Range des liens choisis dans les champs d'une ligne : la 1re intervention dans interventionId,
 * les suivantes dans autresInterventionIds ; un lien introuvable dans lienTexte seulement s'il n'y a
 * aucune intervention (comme avant la version 1.6), sinon dans autresLiensTexte. Tableaux vides = null.
 */
export function champsLiens(ids = [], textes = []) {
  const i = [...new Set((ids || []).filter((x) => typeof x === 'string' && x))];
  const t = [...new Set((textes || []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))];
  const lienTexte = i.length ? null : t[0] ?? null;
  const autresTextes = i.length ? t : t.slice(1);
  return {
    interventionId: i[0] ?? null,
    lienTexte,
    autresInterventionIds: i.length > 1 ? i.slice(1) : null,
    autresLiensTexte: autresTextes.length ? autresTextes : null,
  };
}

// ------------------------------------------------------------ dates d'une ligne

const moisDe = (dateIso) => dateIso.slice(0, 7);

/** « Octobre 2026 » à partir de « 2026-10 ». */
export function libelleMoisCle(cle) {
  const a = Number(cle.slice(0, 4));
  const m = Number(cle.slice(5, 7));
  return `${MOIS[m - 1]} ${a}`;
}

/**
 * Précision et dates propres d'une ligne : « Mois » → 1er du mois ; « Période » → du 1er du premier mois
 * au dernier jour de la fin (une période d'un seul mois devient « Mois »). Renvoie { precision, date, fin }.
 */
export function normaliserDates(precision, date, fin) {
  if (!estDateIso(date)) return { precision: precision || 'Jour', date: null, fin: null };
  if (precision === 'Mois') return { precision, date: `${moisDe(date)}-01`, fin: null };
  if (precision === 'Période') {
    if (!estDateIso(fin) || fin < date) return { precision, date, fin: estDateIso(fin) ? fin : null };
    const debut = `${moisDe(date)}-01`;
    const finMois = finDeMois(`${moisDe(fin)}-01`);
    if (moisDe(debut) === moisDe(finMois)) return { precision: 'Mois', date: debut, fin: null };
    return { precision, date: debut, fin: finMois };
  }
  return { precision: 'Jour', date, fin: null };
}

/** Premier et dernier jour couverts par une ligne, ou null si sa date manque. */
export function bornesLigne(f) {
  if (!estDateIso(f.date)) return null;
  if (f.precision === 'Mois') return { debut: f.date, fin: finDeMois(f.date) };
  if (f.precision === 'Période') {
    const fin = estDateIso(f.fin) && f.fin >= f.date ? f.fin : finDeMois(f.date);
    return { debut: f.date, fin };
  }
  return { debut: f.date, fin: f.date };
}

/** Quand : « 12/12/2026 », « Octobre 2026 », « De janvier à novembre 2026 ». */
export function libelleQuand(f) {
  const b = bornesLigne(f);
  if (!b) return 'Date à compléter';
  if (f.precision === 'Mois') return libelleMoisCle(moisDe(b.debut));
  if (f.precision === 'Période' && moisDe(b.debut) !== moisDe(b.fin)) {
    const [d, fi] = [moisDe(b.debut), moisDe(b.fin)];
    const md = MOIS[Number(d.slice(5)) - 1].toLowerCase();
    const mf = MOIS[Number(fi.slice(5)) - 1].toLowerCase();
    return d.slice(0, 4) === fi.slice(0, 4)
      ? `De ${md} à ${mf} ${fi.slice(0, 4)}`
      : `De ${md} ${d.slice(0, 4)} à ${mf} ${fi.slice(0, 4)}`;
  }
  return versFr(b.debut);
}

// ------------------------------------------------------------ lignes de travail

/** Montant en centièmes (entier), pour additionner sans erreur d'arrondi. */
export const enCentimes = (montant) => Math.round(montant * 100);

/** Une ligne est complète si elle a une sorte, un montant positif, une monnaie et une date. */
export function ligneComplete(f) {
  return SORTES_FINANCES.includes(f.sorte) && typeof f.montant === 'number' && f.montant > 0
    && MONNAIES.includes(f.monnaie) && Boolean(bornesLigne(f));
}

/**
 * Lignes de travail, la plus récente d'abord :
 * [{ f, id, complete, debut, fin, mois ('aaaa-mm' ou null si sur plusieurs mois), plusieursMois, stage, centimes }].
 */
export function lignesFinances(finances, stages) {
  const tries = stagesDates(stages);
  return valeurs(finances).filter(actif).map((f) => {
    const b = bornesLigne(f);
    const plusieursMois = Boolean(b) && moisDe(b.debut) !== moisDe(b.fin);
    let stage = null;
    if (b && !plusieursMois) stage = stageDe(f.precision === 'Mois' ? `${moisDe(b.debut)}-15` : b.debut, tries);
    return {
      f,
      id: f.id,
      complete: ligneComplete(f),
      debut: b ? b.debut : null,
      fin: b ? b.fin : null,
      mois: b && !plusieursMois ? moisDe(b.debut) : null,
      plusieursMois,
      stage,
      centimes: typeof f.montant === 'number' ? enCentimes(f.montant) : 0,
    };
  }).sort((a, b) => (b.fin || '').localeCompare(a.fin || '') || (b.debut || '').localeCompare(a.debut || '')
    || (b.f.numero || 0) - (a.f.numero || 0));
}

// ------------------------------------------------------------ périodes

/** Périodes proposées sur l'écran Finances. */
export const PERIODES_FINANCES = Object.freeze([
  ['mois', 'Un mois'], ['annee', 'Une année'], ['stage', 'Un stage'], ['toute', 'Toute la formation'],
]);

/** Choix par défaut : le mois en cours. */
export function choixFinancesParDefaut(jour) {
  return { type: 'mois', annee: Number(jour.slice(0, 4)), mois: Number(jour.slice(5, 7)), stage: null };
}

/** Choix lu dans l'adresse (#/finances?periode=mois&annee=2026&mois=12) ; ce qui manque vient de base. */
export function lireChoixFinances(parametres, base) {
  const choix = { ...base };
  const type = parametres.get('periode');
  if (PERIODES_FINANCES.some(([t]) => t === type)) choix.type = type;
  const entier = (k, min, max) => {
    const n = Number(parametres.get(k));
    if (parametres.has(k) && Number.isInteger(n) && n >= min && n <= max) choix[k] = n;
  };
  entier('annee', 1900, 2999);
  entier('mois', 1, 12);
  if (parametres.get('stage')) choix.stage = parametres.get('stage');
  return choix;
}

/** Paramètres de l'adresse pour un choix. */
export function parametresChoixFinances(choix) {
  const p = new URLSearchParams({ periode: choix.type });
  if (choix.type === 'mois') { p.set('annee', String(choix.annee)); p.set('mois', String(choix.mois)); }
  if (choix.type === 'annee') p.set('annee', String(choix.annee));
  if (choix.type === 'stage' && choix.stage) p.set('stage', choix.stage);
  return p.toString();
}

/** Bornes et nom de la période choisie : { debut, fin, libelle, stage } ou null si incomplète. */
export function bornesChoixFinances(choix, { stages = [], jour }) {
  switch (choix.type) {
    case 'mois': {
      if (!choix.annee || !(choix.mois >= 1 && choix.mois <= 12)) return null;
      const debut = iso(choix.annee, choix.mois, 1);
      return { debut, fin: finDeMois(debut), libelle: `${MOIS[choix.mois - 1]} ${choix.annee}` };
    }
    case 'annee':
      if (!choix.annee) return null;
      return { debut: iso(choix.annee, 1, 1), fin: iso(choix.annee, 12, 31), libelle: `Année ${choix.annee}` };
    case 'stage': {
      const stage = stagesDates(stages).find((s) => s.id === choix.stage);
      if (!stage) return null;
      const fin = estDateIso(stage.fin) ? stage.fin : (jour > stage.debut ? jour : stage.debut);
      return { debut: stage.debut, fin, libelle: `Stage ${nomStage(stage)}`, stage };
    }
    case 'toute':
      return { debut: null, fin: null, libelle: 'Toute la formation' };
    default:
      return null;
  }
}

/**
 * Lignes complètes de la période : { comptees, aCheval }.
 * comptees : celles qui comptent dans les totaux ; aCheval : estimations sur plusieurs mois qui touchent
 * la période sans y tenir tout entières (montrées à part, jamais comptées ici).
 */
export function lignesDeLaPeriode(lignes, choix, bornes) {
  const completes = lignes.filter((l) => l.complete);
  if (!bornes) return { comptees: [], aCheval: [] };
  if (choix.type === 'toute') return { comptees: completes, aCheval: [] };
  if (choix.type === 'stage') {
    return {
      comptees: completes.filter((l) => l.stage && l.stage.id === bornes.stage.id),
      aCheval: completes.filter((l) => l.plusieursMois && l.debut <= bornes.fin && l.fin >= bornes.debut),
    };
  }
  return {
    comptees: completes.filter((l) => l.debut >= bornes.debut && l.fin <= bornes.fin),
    aCheval: completes.filter((l) => !(l.debut >= bornes.debut && l.fin <= bornes.fin) && l.debut <= bornes.fin && l.fin >= bornes.debut),
  };
}

// ------------------------------------------------------------ sommes

/** Somme vide : un montant par monnaie, et si une estimation y entre. */
export function sommeVide() {
  return { CDF: { c: 0, approx: false }, USD: { c: 0, approx: false }, n: 0 };
}

export function ajouter(somme, l) {
  const m = somme[l.f.monnaie];
  m.c += l.centimes;
  if (l.f.approximatif) m.approx = true;
  somme.n += 1;
  return somme;
}

export function sommer(lignes) {
  return lignes.reduce(ajouter, sommeVide());
}

/** a + signe × b, monnaie par monnaie. */
function combiner(a, b, signe = 1) {
  const r = sommeVide();
  for (const m of MONNAIES) {
    r[m].c = a[m].c + signe * b[m].c;
    r[m].approx = a[m].approx || b[m].approx;
  }
  r.n = a.n + b.n;
  return r;
}

/**
 * Totaux d'un groupe de lignes : dépensé, reçu, payé pour moi, solde (reçu − dépensé)
 * et coût réel de la formation (dépensé + payé pour moi).
 */
export function totauxFinances(lignes) {
  const depense = sommer(lignes.filter((l) => l.f.sorte === SORTE_DEPENSE));
  const recu = sommer(lignes.filter((l) => l.f.sorte === SORTE_RECU));
  const payePourMoi = sommer(lignes.filter((l) => l.f.sorte === SORTE_PAYE_POUR_MOI));
  return {
    depense, recu, payePourMoi,
    solde: combiner(recu, depense, -1),
    cout: combiner(depense, payePourMoi, 1),
    n: lignes.length,
  };
}

/** « 45 000 CDF », « 12,50 USD » (centimes seulement s'il y en a), avec le signe si demandé. */
export function formaterMontant(centimes, monnaie, { signe = false } = {}) {
  const avecCents = monnaie === 'USD' && centimes % 100 !== 0;
  const n = Math.abs(centimes) / 100;
  const texte = n.toLocaleString('fr-FR', { minimumFractionDigits: avecCents ? 2 : 0, maximumFractionDigits: avecCents ? 2 : 0 });
  const prefixe = centimes < 0 ? '−' : signe && centimes > 0 ? '+' : '';
  return `${prefixe}${texte} ${monnaie}`;
}

/** Montant d'une ligne : « ≈ 40 USD » si approximatif. */
export function texteMontantLigne(f) {
  if (typeof f.montant !== 'number' || !MONNAIES.includes(f.monnaie)) return 'Montant à compléter';
  return `${f.approximatif ? `${SIGNE_APPROX} ` : ''}${formaterMontant(enCentimes(f.montant), f.monnaie)}`;
}

/**
 * Une somme en texte : « 45 000 CDF + ≈ 120 USD ». Monnaies à zéro omises ; tout à zéro = `vide`.
 * signe : pour un solde, « −45 000 CDF · +80 USD ».
 */
export function texteSomme(somme, { signe = false, vide = '0' } = {}) {
  const parts = MONNAIES.filter((m) => somme[m].c !== 0)
    .map((m) => `${somme[m].approx ? `${SIGNE_APPROX} ` : ''}${formaterMontant(somme[m].c, m, { signe })}`);
  if (!parts.length) return vide;
  return parts.join(signe ? ' · ' : ' + ');
}

/** Vrai si la somme contient au moins une estimation. */
export const contientEstimation = (somme) => MONNAIES.some((m) => somme[m].approx);

// ------------------------------------------------------------ répartitions

function grouper(lignes, cle) {
  const groupes = new Map();
  for (const l of lignes) {
    const k = cle(l);
    if (k === undefined) continue;
    if (!groupes.has(k)) groupes.set(k, []);
    groupes.get(k).push(l);
  }
  return groupes;
}

const ligneRepartition = (cle, libelle, lignes) => ({ cle, libelle, ...totauxFinances(lignes) });

/**
 * Par catégorie, pour une ou des sortes : [{ cle, libelle, depense, recu, payePourMoi, … }].
 * Ordre : celui de la liste des réglages (`ordre`), puis les autres par ordre alphabétique, « Sans catégorie » à la fin.
 */
export function parCategorie(lignes, sortes, ordre = []) {
  const choisies = lignes.filter((l) => sortes.includes(l.f.sorte));
  const groupes = grouper(choisies, (l) => l.f.categorie || SANS_CATEGORIE);
  const rang = (k) => {
    if (k === SANS_CATEGORIE) return [2, 0];
    const i = ordre.findIndex((v) => normaliser(v) === normaliser(k));
    return i >= 0 ? [0, i] : [1, 0];
  };
  return [...groupes].sort(([a], [b]) => {
    const [ra, ia] = rang(a);
    const [rb, ib] = rang(b);
    return ra - rb || ia - ib || comparerFr(a, b);
  }).map(([k, ls]) => ligneRepartition(k, k, ls));
}

/** Mois par mois, du plus ancien au plus récent ; les estimations sur plusieurs mois dans une ligne à part. */
export function parMois(lignes) {
  const groupes = grouper(lignes, (l) => (l.plusieursMois ? PLUSIEURS_MOIS : l.mois));
  const mois = [...groupes.keys()].filter((k) => k !== PLUSIEURS_MOIS).sort();
  const res = mois.map((k) => ligneRepartition(k, libelleMoisCle(k), groupes.get(k)));
  if (groupes.has(PLUSIEURS_MOIS)) res.push(ligneRepartition(PLUSIEURS_MOIS, PLUSIEURS_MOIS, groupes.get(PLUSIEURS_MOIS)));
  return res;
}

/** Par personne (encadreur…) : seulement les lignes où une personne est notée, par ordre alphabétique. */
export function parPersonne(lignes) {
  const groupes = grouper(lignes, (l) => l.f.personne || undefined);
  return [...groupes].sort(([a], [b]) => comparerFr(a, b)).map(([k, ls]) => ligneRepartition(k, k, ls));
}

/** Par stage, du plus récent au plus ancien, puis « Hors stage » et « Sur plusieurs mois ». */
export function parStage(lignes) {
  const groupes = grouper(lignes, (l) => (l.plusieursMois ? PLUSIEURS_MOIS : l.stage ? l.stage.id : HORS_STAGE));
  const stages = new Map();
  for (const l of lignes) if (l.stage) stages.set(l.stage.id, l.stage);
  const res = [...stages.values()]
    .sort((a, b) => b.debut.localeCompare(a.debut) || (b.numero || 0) - (a.numero || 0))
    .map((s) => ligneRepartition(s.id, nomStage(s), groupes.get(s.id)));
  if (groupes.has(HORS_STAGE)) res.push(ligneRepartition(HORS_STAGE, HORS_STAGE, groupes.get(HORS_STAGE)));
  if (groupes.has(PLUSIEURS_MOIS)) res.push(ligneRepartition(PLUSIEURS_MOIS, PLUSIEURS_MOIS, groupes.get(PLUSIEURS_MOIS)));
  return res;
}

/** Ce mois-ci : dépensé et reçu (pour l'accueil et le Suivi). */
export function resumeDuMois(finances, stages, jour) {
  const lignes = lignesFinances(finances, stages);
  const choix = choixFinancesParDefaut(jour);
  const { comptees } = lignesDeLaPeriode(lignes, choix, bornesChoixFinances(choix, { stages, jour }));
  return { total: lignes.length, ...totauxFinances(comptees) };
}

// ------------------------------------------------------------ export CSV

export const COLONNES_FINANCES = Object.freeze([
  'N°', 'Date', 'Jusqu’au', 'Précision de la date', 'Sorte', 'Montant', 'Monnaie', 'Montant approximatif',
  'Catégorie', 'Personne', 'Interventions liées', 'Centres', 'Communes', 'Stage', 'Note',
]);

/** Montant pour Excel en français : virgule décimale (« 12,5 »), sans espace. */
const montantCsv = (m) => (typeof m === 'number' ? String(m).replace('.', ',') : null);

/**
 * Lignes du fichier CSV, dans l'ordre reçu. etiquettes(f) donne les textes des interventions liées
 * (« INT-000006 · 08/12/2026 · … »), séparés par « ; » dans la colonne. centres(l) donne
 * [texte des centres, texte des communes] (version 1.7, js/calculs/centres.js).
 */
export function lignesCsvFinances(lignes, etiquettes = () => [], centres = () => [null, null]) {
  const res = [[...COLONNES_FINANCES]];
  for (const l of lignes) {
    const f = l.f;
    res.push([
      formaterNumero('FIN', f.numero),
      estDateIso(f.date) ? versFr(f.date) : null,
      f.precision === 'Période' && estDateIso(f.fin) ? versFr(f.fin) : null,
      f.precision || 'Jour',
      f.sorte,
      montantCsv(f.montant),
      f.monnaie,
      f.approximatif ? 'Oui' : null,
      f.categorie,
      f.personne,
      (etiquettes(f) || []).join(' ; ') || null,
      ...(centres(l) || [null, null]).slice(0, 2).map((x) => x || null),
      l.plusieursMois ? PLUSIEURS_MOIS : l.debut ? (l.stage ? nomStage(l.stage) : HORS_STAGE) : null,
      f.note,
    ]);
  }
  return res;
}

export function csvFinances(lignes, etiquettes, centres) {
  return versCsv(lignesCsvFinances(lignes, etiquettes, centres));
}

/** Nom du fichier : surgilog-finances-AAAA-MM-JJ.csv */
export function nomFichierCsvFinances(jour) {
  return `surgilog-finances-${jour}.csv`;
}
