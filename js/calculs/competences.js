// Règles des compétences, reprises de « 05 Compétences » du classeur :
// statut de chaque évaluation (colonne G), niveau actuel et date de validation (tableau J:O).
// Fonctions pures, testées avec node --test.

import { NIVEAUX_COMPETENCE, NIVEAU_COMPETENCE_VALIDE } from '../donnees/modele.js';
import { estDateIso } from './dates.js';
import { comparerFr } from './texte.js';

const actif = (r) => r && !r.supprimeLe;
const valeurs = (collection) => (collection instanceof Map ? [...collection.values()] : [...(collection || [])]);

export const STATUTS_EVALUATION = Object.freeze({
  validee: 'Validée',
  incomplete: 'Validation incomplète',
  aCompleter: 'À compléter',
  auto: 'Auto-évaluation',
  encadreur: 'Évaluation par l’encadreur',
});

/**
 * Statut d'une évaluation, comme la colonne « Validation » du classeur :
 * « À compléter » s'il manque la compétence, le niveau ou la date ;
 * « Validée » (dernier niveau, encadreur et date) ou « Validation incomplète » (sans encadreur) ;
 * sinon « Auto-évaluation » (sans encadreur) ou « Évaluation par l’encadreur ».
 */
export function statutEvaluation(ev) {
  if (!ev.competence && !ev.niveau && !ev.date && !ev.encadreur) return '';
  if (!ev.competence || !ev.niveau || !estDateIso(ev.date)) return STATUTS_EVALUATION.aCompleter;
  if (ev.niveau === NIVEAU_COMPETENCE_VALIDE) {
    return ev.encadreur ? STATUTS_EVALUATION.validee : STATUTS_EVALUATION.incomplete;
  }
  return ev.encadreur ? STATUTS_EVALUATION.encadreur : STATUTS_EVALUATION.auto;
}

/** Une évaluation complète compte pour le niveau actuel (une validation incomplète ne compte pas). */
export function evaluationComplete(ev) {
  const statut = statutEvaluation(ev);
  return statut !== '' && statut !== STATUTS_EVALUATION.aCompleter && statut !== STATUTS_EVALUATION.incomplete;
}

/** Évaluations actives, triées par date puis par numéro. */
export function evaluationsActives(evaluations) {
  return valeurs(evaluations).filter(actif)
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.numero || 0) - (b.numero || 0));
}

/**
 * Niveau actuel de chaque compétence (tableau J:O du classeur) :
 * niveau de la dernière évaluation complète (à date égale, la première saisie, comme le classeur),
 * « Non abordé » sans évaluation, et date de la première validation.
 * Les compétences de la liste viennent d'abord, dans leur ordre ; celles qui n'y sont plus suivent.
 * Renvoie [{ competence, categorie, niveau, derniere, evaluePar, valideeLe, evaluations, horsListe }].
 */
export function etatCompetences(listeCompetences, evaluations) {
  const evs = evaluationsActives(evaluations);
  const resultat = new Map();
  for (const el of listeCompetences || []) {
    if (!resultat.has(el.valeur)) {
      resultat.set(el.valeur, { competence: el.valeur, categorie: el.categorie || '', horsListe: false });
    }
  }
  for (const ev of evs) {
    if (ev.competence && !resultat.has(ev.competence)) {
      resultat.set(ev.competence, { competence: ev.competence, categorie: '', horsListe: true });
    }
  }
  for (const c of resultat.values()) {
    const siennes = evs.filter((ev) => ev.competence === c.competence);
    const completes = siennes.filter(evaluationComplete);
    let derniere = null;
    for (const ev of completes) if (!derniere || ev.date > derniere.date) derniere = ev;
    const validations = siennes.filter((ev) => statutEvaluation(ev) === STATUTS_EVALUATION.validee);
    c.niveau = derniere ? derniere.niveau : NIVEAUX_COMPETENCE[0];
    c.derniere = derniere ? derniere.date : null;
    c.evaluePar = derniere ? (derniere.encadreur || STATUTS_EVALUATION.auto) : null;
    c.valideeLe = validations.length ? validations[0].date : null;
    c.evaluations = siennes;
  }
  const liste = [...resultat.values()];
  const horsListe = liste.filter((c) => c.horsListe).sort((a, b) => comparerFr(a.competence, b.competence));
  return [...liste.filter((c) => !c.horsListe), ...horsListe];
}

/** Nombre de compétences à chaque niveau actuel (tableau de bord du classeur). */
export function progressionCompetences(etats) {
  return NIVEAUX_COMPETENCE.map((niveau) => ({ niveau, competences: etats.filter((c) => c.niveau === niveau).length }));
}

/**
 * Évaluations d'une période (bornes incluses), comme la section 7 de « 08 Bilan et rapports » :
 * celles qui ont une compétence et une date, triées par date. Sans les commentaires.
 */
export function evaluationsDeLaPeriode(evaluations, debut, fin) {
  return evaluationsActives(evaluations)
    .filter((ev) => ev.competence && estDateIso(ev.date) && ev.date >= debut && ev.date <= fin)
    .map((ev) => ({
      numero: ev.numero, competence: ev.competence, date: ev.date, niveau: ev.niveau || '',
      encadreur: ev.encadreur || '', statut: statutEvaluation(ev),
    }));
}
