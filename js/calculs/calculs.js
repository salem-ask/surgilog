// Calculs repris du classeur SURGILOG : spécialité, année de formation, contrôles,
// doublons, inventaire, périodes et statistiques des bilans.
// Fonctions pures : elles ne lisent ni la base ni l'écran, et sont testées avec node --test.

import {
  NIVEAUX_PARTICIPATION, NIVEAUX_REALISES, NON_CLASSEE, NOMS_LISTES, MOIS, formaterNumero,
} from '../donnees/modele.js';
import {
  estDateIso, anneesPleines, ajouterMois, ajouterJours, finDeMois, iso, decomposer, versFr,
} from './dates.js';
import { comparerFr, correspond } from './texte.js';
import { stagesDates, stageDe } from './stages.js';

export const actif = (r) => r && !r.supprimeLe;

const valeurs = (collection) => (collection instanceof Map ? [...collection.values()] : [...(collection || [])]);

export function estRealisee(niveau) {
  return NIVEAUX_REALISES.includes(niveau);
}

/** Listes actives triées par ordre : { interventions: [{valeur, specialite, objectif…}], … }. */
export function listesActives(elements) {
  const listes = Object.fromEntries(NOMS_LISTES.map((n) => [n, []]));
  for (const el of valeurs(elements)) {
    if (actif(el) && listes[el.liste]) listes[el.liste].push(el);
  }
  for (const n of NOMS_LISTES) listes[n].sort((a, b) => a.ordre - b.ordre);
  return listes;
}

const cle = (t) => String(t ?? '').trim().toLowerCase();

/** Index nom d'intervention → { specialite, objectif } (comme RECHERCHEV dans le classeur). */
export function indexInterventions(listes) {
  const index = new Map();
  for (const el of listes.interventions || []) {
    const k = cle(el.valeur);
    if (k && !index.has(k)) index.set(k, el);
  }
  return index;
}

/**
 * Index nom d'établissement → commune (version 1.7), d'après la liste des établissements.
 * Seuls les établissements qui ont une commune y sont.
 */
export function indexCommunes(listes) {
  const index = new Map();
  for (const el of listes.etablissements || []) {
    const k = cle(el.valeur);
    const commune = typeof el.commune === 'string' ? el.commune.trim() : '';
    if (k && commune && !index.has(k)) index.set(k, commune);
  }
  return index;
}

/** Commune d'un établissement (null si elle n'est pas notée dans la liste). */
export function communeDe(etablissement, communes) {
  if (!etablissement || !communes) return null;
  return communes.get(cle(etablissement)) || null;
}

/** « Hôpital A (Commune) », ou le nom seul si sa commune n'est pas notée. */
export function avecCommune(etablissement, communes) {
  const c = communeDe(etablissement, communes);
  return c ? `${etablissement} (${c})` : etablissement;
}

/** Spécialité déduite de la liste ; « Non classée » si l'intervention n'y est pas. */
export function specialiteDe(nom, index) {
  if (!nom) return null;
  const el = index.get(cle(nom));
  return el && el.specialite ? el.specialite : NON_CLASSEE;
}

/** Année de formation : « A1 », « A2 »… ou « Avant formation ». Vide si la date manque. */
export function anneeFormation(date, debut) {
  if (!estDateIso(date) || !estDateIso(debut)) return '';
  if (date < debut) return 'Avant formation';
  return `A${anneesPleines(debut, date) + 1}`;
}

/**
 * Vue de travail : une « ligne » par intervention active d'une opération active,
 * avec les champs de son opération, comme une ligne du registre du classeur.
 */
export function construireVue(donnees) {
  const operations = new Map();
  for (const op of valeurs(donnees.operations)) if (actif(op)) operations.set(op.id, op);
  const listes = listesActives(donnees.listes);
  const index = indexInterventions(listes);
  const communes = indexCommunes(listes);
  const debut = donnees.reglages?.dateDebut || null;
  const stages = stagesDates(donnees.stages);

  const lignes = [];
  const lignesParId = new Map();
  for (const itv of valeurs(donnees.interventions)) {
    if (!actif(itv)) continue;
    const op = operations.get(itv.operationId);
    if (!op) continue;
    const ligne = {
      id: itv.id,
      intervention: itv,
      operation: op,
      numero: itv.numero,
      date: op.date || null,
      nom: itv.nom || null,
      niveau: itv.niveau || null,
      diagnostic: itv.diagnostic || null,
      etablissement: op.etablissement || null,
      commune: communeDe(op.etablissement, communes),
      service: op.service || null,
      encadreur: op.encadreur || null,
      specialite: specialiteDe(itv.nom, index),
      annee: anneeFormation(op.date, debut),
      stage: stageDe(op.date, stages),
    };
    lignes.push(ligne);
    lignesParId.set(itv.id, ligne);
  }
  lignes.sort(comparerLignes);

  const gestes = [];
  for (const g of valeurs(donnees.gestes)) {
    if (!actif(g)) continue;
    gestes.push({ geste: g, ligne: g.interventionId ? lignesParId.get(g.interventionId) || null : null });
  }
  gestes.sort((a, b) => (a.geste.numero || 0) - (b.geste.numero || 0));

  const actifs = (t) => valeurs(donnees[t]).filter(actif);
  return {
    operations, lignes, lignesParId, gestes, listes, index, communes, debut, stages,
    fiches: actifs('fiches'), notes: actifs('notes'), evaluations: actifs('evaluations'),
  };
}

/** Tri du journal : date la plus récente d'abord, puis numéro décroissant. */
export function comparerLignes(a, b) {
  const da = a.date || '';
  const db = b.date || '';
  if (da !== db) return da < db ? 1 : -1;
  return (b.numero || 0) - (a.numero || 0);
}

/** Clé de doublon du classeur : même date, même intervention, même niveau, même diagnostic. */
export function cleDoublon(ligne) {
  return [ligne.date || '', ligne.nom || '', ligne.niveau || '', ligne.diagnostic || ''].join('|');
}

/**
 * Contrôle de chaque intervention, comme la colonne « Contrôle » du registre :
 * « À compléter : … », « Date future », « Doublon possible » ou « OK ».
 * Renvoie une Map id d'intervention → statut.
 */
export function controlerLignes(lignes, jour) {
  const compte = new Map();
  for (const l of lignes) {
    if (!l.nom) continue;
    const k = cleDoublon(l);
    compte.set(k, (compte.get(k) || 0) + 1);
  }
  const statuts = new Map();
  for (const l of lignes) {
    const manque = [];
    if (!l.date) manque.push('date');
    if (!l.nom) manque.push('intervention');
    if (!l.niveau) manque.push('niveau');
    let statut = 'OK';
    if (manque.length) statut = `À compléter : ${manque.join(', ')}`;
    else if (l.date > jour) statut = 'Date future';
    else if (compte.get(cleDoublon(l)) > 1) statut = 'Doublon possible';
    statuts.set(l.id, statut);
  }
  return statuts;
}

/** Contrôle d'un geste, comme la colonne « Contrôle » de « 02 Gestes techniques ». */
export function controlerGeste({ geste, ligne }) {
  const manque = [];
  if (!geste.interventionId && !geste.lienTexte) manque.push('intervention');
  if (!geste.geste) manque.push('geste');
  if (!geste.niveau) manque.push('niveau');
  if (manque.length) return `À compléter : ${manque.join(', ')}`;
  if (!ligne) return 'Intervention introuvable';
  return 'OK';
}

/** Tous les points à corriger, pour l'accueil. */
export function pointsACorriger(vue, jour) {
  const statuts = controlerLignes(vue.lignes, jour);
  const interventions = [];
  for (const l of vue.lignes) {
    const statut = statuts.get(l.id);
    if (statut !== 'OK') interventions.push({ ligne: l, statut });
  }
  const gestes = [];
  for (const g of vue.gestes) {
    const statut = controlerGeste(g);
    if (statut !== 'OK') gestes.push({ ...g, statut });
  }
  const resume = {
    aCompleter: interventions.filter((p) => p.statut.startsWith('À compléter')).length,
    dateFuture: interventions.filter((p) => p.statut === 'Date future').length,
    doublons: interventions.filter((p) => p.statut === 'Doublon possible').length,
    gestes: gestes.length,
  };
  return { interventions, gestes, resume, total: interventions.length + gestes.length, statuts };
}

/** Vrai si une ligne passe les filtres du journal ou de l'inventaire. */
export function passeFiltres(ligne, f = {}) {
  if (f.debut && (!ligne.date || ligne.date < f.debut)) return false;
  if (f.fin && (!ligne.date || ligne.date > f.fin)) return false;
  if (f.annee && (!ligne.date || Number(ligne.date.slice(0, 4)) !== Number(f.annee))) return false;
  if (f.mois && (!ligne.date || Number(ligne.date.slice(5, 7)) !== Number(f.mois))) return false;
  if (f.specialite && ligne.specialite !== f.specialite) return false;
  if (f.intervention && ligne.nom !== f.intervention) return false;
  if (f.niveau && ligne.niveau !== f.niveau) return false;
  if (f.etablissement && ligne.etablissement !== f.etablissement) return false;
  if (f.commune && ligne.commune !== f.commune) return false;
  if (f.service && ligne.service !== f.service) return false;
  // Stage : identifiant du stage, ou « hors » pour les interventions hors stage.
  if (f.stage === 'hors' && ligne.stage) return false;
  if (f.stage && f.stage !== 'hors' && (!ligne.stage || ligne.stage.id !== f.stage)) return false;
  if (f.recherche) {
    const op = ligne.operation;
    const itv = ligne.intervention;
    const texte = [
      ligne.nom, ligne.niveau, ligne.specialite, ligne.diagnostic, itv.difficultes, itv.resultat,
      itv.traitementPer, itv.traitementPost, op.etablissement, ligne.commune, op.service, op.encadreur, op.urgence, op.typeIntervention, op.anesthesie,
      versFr(ligne.date), formaterNumero('INT', ligne.numero),
    ].filter(Boolean).join(' ');
    if (!correspond(texte, f.recherche)) return false;
  }
  return true;
}

/**
 * Inventaire : chaque intervention compte une fois, quel que soit le nombre de gestes.
 * Renvoie des lignes { nom, specialite, parNiveau[6], sansNiveau, total, realisees, objectif, progression }.
 */
export function inventaire(lignes, index) {
  const groupes = new Map();
  for (const l of lignes) {
    if (!l.nom) continue;
    const k = `${l.nom}|${l.specialite}`;
    let g = groupes.get(k);
    if (!g) {
      const el = index.get(cle(l.nom));
      const objectif = el && Number(el.objectif) > 0 ? Number(el.objectif) : null;
      g = { nom: l.nom, specialite: l.specialite, parNiveau: NIVEAUX_PARTICIPATION.map(() => 0), sansNiveau: 0, total: 0, realisees: 0, objectif, progression: null };
      groupes.set(k, g);
    }
    const i = NIVEAUX_PARTICIPATION.indexOf(l.niveau);
    if (i >= 0) g.parNiveau[i] += 1;
    else g.sansNiveau += 1;
    g.total += 1;
    if (estRealisee(l.niveau)) g.realisees += 1;
  }
  const resultat = [...groupes.values()];
  for (const g of resultat) g.progression = g.objectif ? g.realisees / g.objectif : null;
  resultat.sort((a, b) => b.total - a.total || comparerFr(a.nom, b.nom));
  return resultat;
}

/**
 * Ajoute à l'inventaire les interventions de la liste qui ont un objectif mais aucune ligne
 * (« pas encore faites »). garder(el, specialite) choisit celles qui passent les filtres.
 */
export function completerObjectifs(groupes, listeInterventions, garder = () => true) {
  const resultat = [...groupes];
  const presentes = new Set(resultat.map((g) => cle(g.nom)));
  for (const el of listeInterventions || []) {
    const objectif = Number(el.objectif);
    if (!(objectif > 0) || presentes.has(cle(el.valeur))) continue;
    const specialite = el.specialite || NON_CLASSEE;
    if (!garder(el, specialite)) continue;
    presentes.add(cle(el.valeur));
    resultat.push({
      nom: el.valeur, specialite, parNiveau: NIVEAUX_PARTICIPATION.map(() => 0),
      sansNiveau: 0, total: 0, realisees: 0, objectif, progression: 0,
    });
  }
  return resultat;
}

/** Résumé des objectifs d'un inventaire : combien en ont un, combien sont atteints. */
export function resumeObjectifs(groupes) {
  const avecObjectif = groupes.filter((g) => g.objectif);
  return { total: avecObjectif.length, atteints: avecObjectif.filter((g) => g.realisees >= g.objectif).length };
}

/**
 * Écran « Inventaire et objectifs » (comme « 07 Inventaire chirurgical ») : les interventions qui
 * passent les filtres (spécialité, intervention, année, mois, établissement, commune, service), et, si
 * avecObjectifs, celles qui ont un objectif mais pas encore de ligne.
 */
export function inventaireFiltre(vue, filtres = {}, { avecObjectifs = true } = {}) {
  const lignes = vue.lignes.filter((l) => l.nom && passeFiltres(l, filtres));
  let groupes = inventaire(lignes, vue.index);
  if (avecObjectifs) {
    groupes = completerObjectifs(groupes, vue.listes.interventions, (el, specialite) =>
      (!filtres.specialite || specialite === filtres.specialite) && (!filtres.intervention || el.valeur === filtres.intervention));
  }
  const parNiveau = NIVEAUX_PARTICIPATION.map((niveau) => lignes.filter((l) => l.niveau === niveau).length);
  return {
    groupes,
    interventions: lignes.length,
    realisees: lignes.filter((l) => estRealisee(l.niveau)).length,
    parNiveau,
    sansNiveau: lignes.filter((l) => !l.niveau).length,
    objectifs: resumeObjectifs(groupes),
  };
}

// ---------------------------------------------------------------- périodes

export const TYPES_PERIODE = Object.freeze([
  ['mois', 'Mois'], ['trimestre', 'Trimestre'], ['annee', 'Année'],
  ['anneeFormation', 'Année de formation'], ['dates', 'Dates libres'], ['toute', 'Toute la formation'],
]);

/**
 * Bornes d'une période, comme « 08 Bilan et rapports » :
 * { type: 'mois', annee, mois } | { type: 'trimestre', annee, trimestre } | { type: 'annee', annee }
 * | { type: 'anneeFormation', numero } | { type: 'dates', du, au } | { type: 'toute' }.
 * Renvoie { debut, fin, libelle } ou null si la période est incomplète.
 */
export function bornesPeriode(choix, { debutFormation, lignes = [], jour }) {
  const a = Number(choix.annee);
  switch (choix.type) {
    case 'mois': {
      const m = Number(choix.mois);
      if (!a || !(m >= 1 && m <= 12)) return null;
      const debut = iso(a, m, 1);
      return { debut, fin: finDeMois(debut), libelle: `${MOIS[m - 1]} ${a}` };
    }
    case 'trimestre': {
      const t = Number(choix.trimestre);
      if (!a || !(t >= 1 && t <= 4)) return null;
      const debut = iso(a, 3 * t - 2, 1);
      return { debut, fin: finDeMois(ajouterMois(debut, 2)), libelle: `T${t} ${a}` };
    }
    case 'annee':
      if (!a) return null;
      return { debut: iso(a, 1, 1), fin: iso(a, 12, 31), libelle: `Année ${a}` };
    case 'anneeFormation': {
      const n = Number(choix.numero);
      if (!(n >= 1) || !estDateIso(debutFormation)) return null;
      const debut = ajouterMois(debutFormation, 12 * (n - 1));
      const fin = ajouterJours(ajouterMois(debutFormation, 12 * n), -1);
      return { debut, fin, libelle: `Année de formation A${n}` };
    }
    case 'dates':
      if (!estDateIso(choix.du) || !estDateIso(choix.au) || choix.au < choix.du) return null;
      return { debut: choix.du, fin: choix.au, libelle: `Du ${versFr(choix.du)} au ${versFr(choix.au)}` };
    case 'toute': {
      const dates = lignes.map((l) => l.date).filter(estDateIso).sort();
      let debut = estDateIso(debutFormation) ? debutFormation : dates[0] || jour;
      if (dates.length && dates[0] < debut) debut = dates[0];
      let fin = jour;
      if (dates.length && dates[dates.length - 1] > fin) fin = dates[dates.length - 1];
      return { debut, fin, libelle: 'Toute la formation' };
    }
    default:
      return null;
  }
}

/** Années disponibles dans les menus : année en cours et années des interventions. */
export function anneesConnues(lignes, jour) {
  const annees = new Set([Number(jour.slice(0, 4))]);
  for (const l of lignes) if (l.date) annees.add(Number(l.date.slice(0, 4)));
  return [...annees].sort((x, y) => x - y);
}

/** Liste des mois « aaaa-mm » couverts par une période. */
export function moisDeLaPeriode(debut, fin) {
  const liste = [];
  let { a, m } = decomposer(debut);
  const f = decomposer(fin);
  while (a < f.a || (a === f.a && m <= f.m)) {
    liste.push(`${a}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; a += 1; }
  }
  return liste;
}

const NON_RENSEIGNE = '(non renseigné)';
export const COMMUNE_NON_RENSEIGNEE = '(commune non renseignée)';

function repartition(lignes, cleDe, total) {
  const groupes = new Map();
  for (const l of lignes) {
    const k = cleDe(l);
    const g = groupes.get(k) || { cle: k, interventions: 0, realisees: 0, part: 0 };
    g.interventions += 1;
    if (estRealisee(l.niveau)) g.realisees += 1;
    groupes.set(k, g);
  }
  const res = [...groupes.values()];
  for (const g of res) g.part = total ? g.interventions / total : 0;
  res.sort((x, y) => y.interventions - x.interventions || comparerFr(x.cle, y.cle));
  return res;
}

/** Statistiques d'un bilan sur une période [debut, fin] (bornes incluses). */
export function statistiques(vue, debut, fin) {
  const dans = (d) => estDateIso(d) && d >= debut && d <= fin;
  const lignes = vue.lignes.filter((l) => l.nom && dans(l.date));
  const total = lignes.length;
  const realisees = lignes.filter((l) => estRealisee(l.niveau)).length;
  const operationsIds = new Set(lignes.map((l) => l.operation.id));
  const gestes = vue.gestes.filter((g) => g.geste.geste && g.ligne && dans(g.ligne.date));
  const repetitions = gestes.reduce((s, g) => s + (Number(g.geste.repetitions) > 0 ? Number(g.geste.repetitions) : 1), 0);
  let minutes = 0;
  for (const op of vue.operations.values()) {
    if (dans(op.date) && Number(op.duree) > 0) minutes += Number(op.duree);
  }
  const specialites = new Set(lignes.map((l) => l.specialite).filter((s) => s && s !== NON_CLASSEE));
  const etablissements = new Set(lignes.map((l) => l.etablissement).filter(Boolean));
  const communes = new Set(lignes.map((l) => l.commune).filter(Boolean));

  const parNiveau = NIVEAUX_PARTICIPATION.map((niveau) => {
    const n = lignes.filter((l) => l.niveau === niveau).length;
    const avecNiveau = lignes.filter((l) => l.niveau).length;
    return { niveau, interventions: n, part: avecNiveau ? n / avecNiveau : 0 };
  });
  const sansNiveau = lignes.filter((l) => !l.niveau).length;

  const parMois = moisDeLaPeriode(debut, fin).map((m) => {
    const lm = lignes.filter((l) => l.date.startsWith(m));
    return {
      cle: m,
      interventions: lm.length,
      realisees: lm.filter((l) => estRealisee(l.niveau)).length,
      gestes: gestes.filter((g) => g.ligne.date.startsWith(m)).length,
    };
  });

  return {
    debut, fin,
    interventions: total,
    realisees,
    operations: operationsIds.size,
    gestes: gestes.length,
    repetitions,
    specialites: specialites.size,
    etablissements: etablissements.size,
    communes: communes.size,
    heures: minutes / 60,
    parNiveau,
    sansNiveau,
    parMois,
    parSpecialite: repartition(lignes, (l) => l.specialite || NON_CLASSEE, total),
    parEtablissement: repartition(lignes, (l) => l.etablissement || NON_RENSEIGNE, total)
      .map((g) => ({ ...g, commune: g.cle === NON_RENSEIGNE ? null : communeDe(g.cle, vue.communes) })),
    // Version 1.7 : par commune (celle de l'établissement), seulement si au moins une commune est notée.
    parCommune: communes.size ? repartition(lignes, (l) => l.commune || COMMUNE_NON_RENSEIGNEE, total) : [],
    parService: repartition(lignes, (l) => l.service || '(non renseigné)', total),
    inventaire: inventaire(lignes, vue.index),
  };
}

/** Chiffres clés de l'accueil. */
export function chiffresCles(vue, jour) {
  const lignes = vue.lignes.filter((l) => l.nom);
  const mois = jour.slice(0, 7);
  return {
    interventions: lignes.length,
    realisees: lignes.filter((l) => estRealisee(l.niveau)).length,
    operations: new Set(lignes.map((l) => l.operation.id)).size,
    ceMois: lignes.filter((l) => l.date && l.date.startsWith(mois)).length,
    gestes: vue.gestes.filter((g) => g.geste.geste).length,
  };
}
