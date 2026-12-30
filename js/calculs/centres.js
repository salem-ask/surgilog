// Centre (établissement) des lignes d'argent (version 1.7) et répartitions « Par centre » et « Par commune ».
// Rien n'est à remplir : pour chaque ligne, l'app cherche, dans l'ordre :
// 1. les centres choisis par l'interne (f.centres), avec leurs montants (f.partsCentres) ou à parts égales ;
// 2. le centre des interventions liées à la ligne ;
// 3. les centres où l'interne a opéré pendant le jour, le mois ou les mois de la ligne (son journal) ;
// 4. le centre de son stage à ces dates ;
// sinon « Centre non précisé ».
// Plusieurs centres : le montant est partagé selon le nombre de jours où l'interne a opéré dans chacun
// (un jour avec deux centres compte pour les deux). Une part calculée ainsi est une estimation (« ≈ »).
// La somme des parts fait toujours exactement le montant : la ligne reste une seule ligne, comptée une
// seule fois dans le bilan ; le partage ne sert qu'aux répartitions par centre et par commune.
// Comme toutes les finances, rien de ceci ne va dans le bilan de formation (rapport PDF).
// Fonctions pures, testées avec node --test.

import { estDateIso, ajouterJours } from './dates.js';
import { stageDe } from './stages.js';
import { comparerFr, normaliser } from './texte.js';
import { communeDe, avecCommune } from './calculs.js';
import { interventionsDeLaLigne, enCentimes, totauxFinances, formaterMontant, SIGNE_APPROX } from './finances.js';

export const CENTRE_NON_PRECISE = 'Centre non précisé';
export const COMMUNE_NON_PRECISEE = 'Commune non précisée';

/** Plus de centres pour une même ligne n'aurait pas de sens (et la case du classeur a une taille limitée). */
export const CENTRES_MAX = 20;

/** Plus petite part, en centièmes : 1 franc en CDF (pas de centimes), 1 cent en USD. */
const PAS = Object.freeze({ CDF: 100, USD: 1 });

/** D'où vient le centre d'une ligne, en clair. */
export const ORIGINES = Object.freeze({
  choisi: 'choisi par toi',
  interventions: 'd’après les interventions liées',
  journal: 'd’après ton journal',
  stage: 'd’après ton stage',
  aucun: null,
});

/** Un jour au plus par jour du calendrier : au-delà (plus de 10 ans), on s'arrête. */
const JOURS_MAX = 4000;

/** Centres choisis par l'interne (sans doublon ni vide), ou [] si la ligne suit le journal. */
export function centresChoisis(f) {
  if (!Array.isArray(f?.centres)) return [];
  return [...new Set(f.centres.filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim()))];
}

/**
 * Montants choisis pour chaque centre, s'ils sont utilisables : un par centre, tous positifs, et leur somme
 * fait le montant de la ligne. Sinon null (la ligne est alors partagée à parts égales).
 */
export function partsValides(f, choisis = centresChoisis(f)) {
  const p = f?.partsCentres;
  if (!Array.isArray(p) || p.length !== choisis.length || choisis.length < 2) return null;
  if (!p.every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0)) return null;
  if (typeof f.montant !== 'number') return null;
  const somme = p.reduce((t, x) => t + enCentimes(x), 0);
  return somme === enCentimes(f.montant) ? p : null;
}

/**
 * Partage `total` (en centièmes) selon les poids [[clé, poids]] : chaque part est un multiple de `pas`,
 * les unités qui restent vont aux plus grands restes (puis aux plus gros poids, puis dans l'ordre reçu).
 * La somme des parts fait exactement `total`. Tous les poids à 0 : parts égales.
 */
export function repartirCentimes(total, poids, pas = 1) {
  if (!poids.length) return [];
  const somme = poids.reduce((t, [, p]) => t + (p > 0 ? p : 0), 0);
  if (!(somme > 0)) return repartirCentimes(total, poids.map(([k]) => [k, 1]), pas);
  const unites = Math.floor(total / pas);
  const reste = total - unites * pas;
  const parts = poids.map(([k, p], i) => {
    const u = (unites * (p > 0 ? p : 0)) / somme;
    return { k, i, p, base: Math.floor(u), frac: u - Math.floor(u) };
  });
  let manque = unites - parts.reduce((t, x) => t + x.base, 0);
  for (const x of [...parts].sort((a, b) => b.frac - a.frac || b.p - a.p || a.i - b.i)) {
    if (manque <= 0) break;
    x.base += 1;
    manque -= 1;
  }
  return parts.map((x, j) => [x.k, x.base * pas + (j === 0 ? reste : 0)]);
}

/**
 * Contexte de calcul, préparé une fois par écran : jours opérés dans chaque centre (journal),
 * interventions, stages et communes. `vue` : construireVue.
 */
export function contexteCentres(vue) {
  const parDate = new Map();
  for (const l of vue.lignes || []) {
    if (!estDateIso(l.date) || !l.etablissement) continue;
    if (!parDate.has(l.date)) parDate.set(l.date, new Set());
    parDate.get(l.date).add(l.etablissement);
  }
  return {
    parDate,
    dates: [...parDate.keys()].sort(),
    lignesParId: vue.lignesParId || new Map(),
    stages: vue.stages || [],
    communes: vue.communes || new Map(),
    // Rang dans la liste des établissements : à égalité de jours, les centres suivent cet ordre.
    rangs: new Map((vue.listes?.etablissements || []).map((e, i) => [normaliser(e.valeur), i])),
    cache: new Map(),
  };
}

/** Jours où l'interne a opéré dans chaque centre, du début à la fin (bornes incluses). */
function joursOperes(ctx, debut, fin) {
  const poids = new Map();
  for (const d of ctx.dates) {
    if (d < debut) continue;
    if (d > fin) break;
    for (const e of ctx.parDate.get(d)) poids.set(e, (poids.get(e) || 0) + 1);
  }
  return poids;
}

/** Jours couverts par un stage dans chaque centre (le stage de chaque jour, comme le registre). */
function joursDeStage(ctx, debut, fin) {
  const poids = new Map();
  if (!ctx.stages.length) return poids;
  let n = 0;
  for (let d = debut; d <= fin && n < JOURS_MAX; d = ajouterJours(d, 1), n += 1) {
    const st = stageDe(d, ctx.stages);
    if (st && st.etablissement) poids.set(st.etablissement, (poids.get(st.etablissement) || 0) + 1);
  }
  return poids;
}

/** Poids du plus gros au plus petit, puis dans l'ordre de la liste des établissements, puis par ordre alphabétique. */
function trierPoids(poids, ctx) {
  const rang = (e) => ctx.rangs.get(normaliser(e)) ?? Infinity;
  return [...poids].sort(([a, pa], [b, pb]) => pb - pa || (rang(a) - rang(b) || 0) || comparerFr(a, b));
}

function resultat(ctx, origine, parts, estime) {
  return {
    origine,
    parts: parts.map(([centre, centimes]) => ({ centre, commune: communeDe(centre, ctx.communes), centimes, estime })),
  };
}

/**
 * Centres d'une ligne de travail (lignesFinances) :
 * { origine ('choisi', 'interventions', 'journal', 'stage' ou 'aucun'), parts: [{ centre, commune, centimes, estime }] }.
 * centre null : « Centre non précisé ». estime : part calculée par l'app (montant partagé entre plusieurs centres).
 */
export function centresDeLaLigne(l, ctx) {
  const f = l.f;
  const total = l.centimes || 0;
  const pas = PAS[f.monnaie] || 1;

  const choisis = centresChoisis(f);
  if (choisis.length) {
    const montants = partsValides(f, choisis);
    if (montants) return resultat(ctx, 'choisi', choisis.map((c, i) => [c, enCentimes(montants[i])]), false);
    return resultat(ctx, 'choisi', repartirCentimes(total, choisis.map((c) => [c, 1]), pas), choisis.length > 1);
  }

  const jours = new Map();
  for (const id of interventionsDeLaLigne(f)) {
    const ligne = ctx.lignesParId.get(id);
    if (!ligne || !ligne.etablissement) continue;
    if (!jours.has(ligne.etablissement)) jours.set(ligne.etablissement, new Set());
    jours.get(ligne.etablissement).add(ligne.date || id);
  }
  if (jours.size) {
    const poids = trierPoids(new Map([...jours].map(([e, s]) => [e, s.size])), ctx);
    return resultat(ctx, 'interventions', repartirCentimes(total, poids, pas), poids.length > 1);
  }

  if (estDateIso(l.debut) && estDateIso(l.fin)) {
    const cle = `${l.debut}|${l.fin}`;
    let trouve = ctx.cache.get(cle);
    if (!trouve) {
      const journal = joursOperes(ctx, l.debut, l.fin);
      if (journal.size) trouve = { origine: 'journal', poids: trierPoids(journal, ctx) };
      else {
        const stage = joursDeStage(ctx, l.debut, l.fin);
        trouve = stage.size ? { origine: 'stage', poids: trierPoids(stage, ctx) } : { origine: 'aucun', poids: [] };
      }
      ctx.cache.set(cle, trouve);
    }
    if (trouve.poids.length) {
      return resultat(ctx, trouve.origine, repartirCentimes(total, trouve.poids, pas), trouve.poids.length > 1);
    }
  }
  return resultat(ctx, 'aucun', [[null, total]], false);
}

// ------------------------------------------------------------ textes

/** « Hôpital A (Commune) », ou « Centre non précisé ». */
export function nomCentre(centre, communes) {
  return centre ? avecCommune(centre, communes) : CENTRE_NON_PRECISE;
}

/** Montant d'une part : « ≈ 36 000 CDF » si elle est estimée. */
export function texteMontantPart(p, monnaie) {
  return `${p.estime ? `${SIGNE_APPROX} ` : ''}${formaterMontant(p.centimes, monnaie)}`;
}

/**
 * Centres d'une ligne en une phrase : « Hôpital A (Lemba) », ou, partagée,
 * « Hôpital A (≈ 36 000 CDF), Hôpital B (≈ 18 000 CDF) ». null si aucun centre n'est connu.
 * avecMontants : false pour n'avoir que les noms. separateur : « , » à l'écran, « ; » dans le CSV.
 */
export function texteCentres(res, f, { communes = null, avecMontants = true, separateur = ', ' } = {}) {
  if (!res.parts.some((p) => p.centre)) return null;
  const nom = (p) => (communes ? nomCentre(p.centre, communes) : p.centre || CENTRE_NON_PRECISE);
  if (res.parts.length === 1) return nom(res.parts[0]);
  const montants = avecMontants && typeof f?.montant === 'number' && PAS[f.monnaie];
  return res.parts.map((p) => (montants ? `${nom(p)} (${texteMontantPart(p, f.monnaie)})` : nom(p))).join(separateur);
}

/** Communes des centres d'une ligne, sans doublon, dans l'ordre des parts. */
export function communesDe(res) {
  return [...new Set(res.parts.map((p) => p.commune).filter(Boolean))];
}

// ------------------------------------------------------------ répartitions

/**
 * Lignes « éclatées » : une par centre, avec le montant de sa part (une part estimée compte comme ≈).
 * Chaque ligne y apparaît une fois par centre ; la somme des parts fait son montant.
 */
export function partsDesLignes(lignes, ctx) {
  const res = [];
  for (const l of lignes) {
    for (const p of centresDeLaLigne(l, ctx).parts) {
      if (l.centimes > 0 && p.centimes === 0) continue;
      res.push({ ...l, centimes: p.centimes, f: p.estime ? { ...l.f, approximatif: true } : l.f, centre: p.centre, commune: p.commune, partagee: p.estime });
    }
  }
  return res;
}

/** Groupes triés : ordre de la liste des réglages, puis les autres par ordre alphabétique, `dernier` à la fin. */
function grouperTrie(parts, cleDe, ordre, dernier) {
  const groupes = new Map();
  for (const p of parts) {
    const k = cleDe(p);
    if (!groupes.has(k)) groupes.set(k, []);
    groupes.get(k).push(p);
  }
  const rang = (k) => {
    if (dernier.includes(k)) return [2, dernier.indexOf(k)];
    const i = ordre.findIndex((v) => normaliser(v) === normaliser(k));
    return i >= 0 ? [0, i] : [1, 0];
  };
  return [...groupes].sort(([a], [b]) => {
    const [ra, ia] = rang(a);
    const [rb, ib] = rang(b);
    return ra - rb || ia - ib || comparerFr(a, b);
  });
}

/**
 * Par centre : [{ cle, libelle (« Hôpital A (Commune) »), commune, partagee, depense, recu, payePourMoi, solde, cout, n }].
 * Ordre : celui de la liste des établissements (`ordre`), puis les autres, « Centre non précisé » à la fin.
 */
export function parCentre(lignes, ctx, ordre = []) {
  return grouperTrie(partsDesLignes(lignes, ctx), (p) => p.centre || CENTRE_NON_PRECISE, ordre, [CENTRE_NON_PRECISE])
    .map(([k, ls]) => ({
      cle: k,
      libelle: k === CENTRE_NON_PRECISE ? k : nomCentre(k, ctx.communes),
      commune: k === CENTRE_NON_PRECISE ? null : communeDe(k, ctx.communes),
      partagee: ls.some((x) => x.partagee),
      ...totauxFinances(ls),
    }));
}

/**
 * Par commune (celle du centre), seulement si au moins un centre a sa commune notée ; sinon [].
 * « Commune non précisée » : centres sans commune ; « Centre non précisé » : lignes sans centre.
 */
export function parCommune(lignes, ctx) {
  const parts = partsDesLignes(lignes, ctx);
  if (!parts.some((p) => p.commune)) return [];
  return grouperTrie(parts, (p) => p.commune || (p.centre ? COMMUNE_NON_PRECISEE : CENTRE_NON_PRECISE), [],
    [COMMUNE_NON_PRECISEE, CENTRE_NON_PRECISE])
    .map(([k, ls]) => ({ cle: k, libelle: k, partagee: ls.some((x) => x.partagee), ...totauxFinances(ls) }));
}
