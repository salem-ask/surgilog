// Saisie des évaluations de compétences et des stages : vérification puis préparation
// des enregistrements à écrire (avec leurs numéros EVA / STG, jamais réutilisés).
// Fonctions pures, testées avec node --test.

import { NIVEAUX_COMPETENCE, NIVEAU_COMPETENCE_VALIDE, NUMEROS, formaterNumero } from './modele.js';
import { nouvelEnregistrement, memeContenu } from './enregistrements.js';
import { nettoyer } from '../calculs/texte.js';
import { estDateIso, versFr } from '../calculs/dates.js';
import { datesStage, nomStage } from '../calculs/stages.js';
import { horodatage } from '../outils/uuid.js';

const valeurs = (c) => (c instanceof Map ? [...c.values()] : [...(c || [])]);
const actif = (r) => r && !r.supprimeLe;

/** Plus long texte qu'une case du classeur peut garder (pour que l'export reste possible). */
export const TEXTE_MAX = 32767;

function texteTropLong(nomChamp, texte, erreurs) {
  if (texte && texte.length > TEXTE_MAX) {
    erreurs.push(`${nomChamp} : texte trop long (${texte.length} caractères, ${TEXTE_MAX} au plus).`);
  }
}

/** Message d’erreur si le classeur n’a plus de ligne libre pour un nouveau numéro (EVA, STG…), sinon null. */
function capaciteAtteinte(type, compteurs) {
  const def = NUMEROS[type];
  return (compteurs?.[type] || 0) + 1 > def.capacite
    ? `Le classeur ne peut pas garder plus de ${def.capacite} ${def.libelle}.`
    : null;
}

/**
 * Enregistrement complet : met à jour une fiche existante (même id, même numéro) ou en crée une
 * avec le numéro suivant. Renvoie { enregistrement, compteurs, change }.
 */
function preparer(table, type, champs, id, etat, maintenant) {
  const compteurs = { ...etat.compteurs };
  const ancien = id ? valeurs(etat[table]).find((r) => r.id === id) : null;
  if (ancien) {
    const enregistrement = { ...ancien, ...champs };
    const change = !memeContenu(table, ancien, enregistrement) || Boolean(ancien.supprimeLe);
    if (change) { enregistrement.modifieLe = maintenant; enregistrement.supprimeLe = null; }
    return { enregistrement, compteurs, change };
  }
  compteurs[type] = (compteurs[type] || 0) + 1;
  return { enregistrement: nouvelEnregistrement({ numero: compteurs[type], ...champs }, maintenant), compteurs, change: true };
}

/** Suppression douce d'un enregistrement (évaluation, stage…). Son numéro n'est jamais réutilisé. */
export function preparerSuppressionSimple(table, id, etat, maintenant = horodatage()) {
  const r = valeurs(etat[table]).find((x) => x.id === id);
  if (!r || r.supprimeLe) return [];
  return [{ ...r, supprimeLe: maintenant, modifieLe: maintenant }];
}

// ---------------------------------------------------------------- évaluations

export function normaliserEvaluation(b) {
  return {
    id: b.id || null,
    competence: nettoyer(b.competence),
    niveau: nettoyer(b.niveau),
    date: nettoyer(b.date),
    encadreur: nettoyer(b.encadreur),
    commentaires: nettoyer(b.commentaires),
  };
}

/**
 * Vérifie une évaluation normalisée.
 * erreurs : bloquent l'enregistrement. avertissements : demandent une confirmation.
 */
export function verifierEvaluation(b, etat, jour) {
  const erreurs = [];
  const avertissements = [];
  if (!b.competence) erreurs.push('Choisis la compétence.');
  if (!b.niveau) erreurs.push('Choisis le niveau.');
  else if (!NIVEAUX_COMPETENCE.includes(b.niveau)) erreurs.push('Niveau inconnu.');
  if (!b.date) erreurs.push('La date est obligatoire.');
  else if (!estDateIso(b.date)) erreurs.push("La date n'est pas valide.");
  texteTropLong('Commentaires', b.commentaires, erreurs);
  if (!b.id) {
    const plein = capaciteAtteinte('EVA', etat.compteurs);
    if (plein) erreurs.push(plein);
  }
  if (erreurs.length) return { erreurs, avertissements };

  if (b.date > jour) avertissements.push(`La date (${versFr(b.date)}) est dans le futur.`);
  if (b.niveau === NIVEAU_COMPETENCE_VALIDE && !b.encadreur) {
    avertissements.push('Sans encadreur, la validation reste « incomplète » : elle ne compte pas encore comme validée.');
  }
  return { erreurs, avertissements };
}

/** Prépare l'évaluation à écrire : { evaluations: [..], compteurs, evaluation }. */
export function preparerEvaluation(b, etat, maintenant = horodatage()) {
  const champs = {
    competence: b.competence, niveau: b.niveau, date: b.date, encadreur: b.encadreur, commentaires: b.commentaires,
  };
  const { enregistrement, compteurs, change } = preparer('evaluations', 'EVA', champs, b.id, etat, maintenant);
  return { evaluations: change ? [enregistrement] : [], compteurs, evaluation: enregistrement };
}

/** Brouillon de formulaire à partir d'une évaluation existante. */
export function brouillonDepuisEvaluation(id, etat) {
  const ev = valeurs(etat.evaluations).find((e) => e.id === id && actif(e));
  if (!ev) return null;
  return {
    id: ev.id, numero: ev.numero, competence: ev.competence ?? null, niveau: ev.niveau ?? null,
    date: ev.date ?? null, encadreur: ev.encadreur ?? null, commentaires: ev.commentaires ?? null,
  };
}

// ---------------------------------------------------------------- stages

export function normaliserStage(b) {
  return {
    id: b.id || null,
    etablissement: nettoyer(b.etablissement),
    service: nettoyer(b.service),
    specialite: nettoyer(b.specialite),
    encadreur: nettoyer(b.encadreur),
    debut: nettoyer(b.debut),
    fin: nettoyer(b.fin),
    objectifs: nettoyer(b.objectifs),
    bilan: nettoyer(b.bilan),
  };
}

/**
 * Vérifie un stage normalisé. Un chevauchement avec un autre stage n'est qu'un avertissement :
 * pour les jours communs, les interventions comptent dans le stage qui a commencé le plus récemment.
 */
export function verifierStage(b, etat) {
  const erreurs = [];
  const avertissements = [];
  if (!b.debut) erreurs.push('La date de début est obligatoire.');
  else if (!estDateIso(b.debut)) erreurs.push("La date de début n'est pas valide.");
  if (b.fin && !estDateIso(b.fin)) erreurs.push("La date de fin n'est pas valide.");
  else if (b.fin && estDateIso(b.debut) && b.fin < b.debut) erreurs.push('La date de fin est avant la date de début.');
  if (!b.etablissement && !b.service) erreurs.push('Choisis au moins l’établissement ou le service.');
  texteTropLong('Objectifs', b.objectifs, erreurs);
  texteTropLong('Bilan', b.bilan, erreurs);
  if (!b.id) {
    const plein = capaciteAtteinte('STG', etat.compteurs);
    if (plein) erreurs.push(plein);
  }
  if (erreurs.length) return { erreurs, avertissements };

  const fin = b.fin || '2999-12-31';
  for (const s of valeurs(etat.stages)) {
    if (!actif(s) || s.id === b.id || !estDateIso(s.debut)) continue;
    const finAutre = estDateIso(s.fin) ? s.fin : '2999-12-31';
    if (s.debut <= fin && finAutre >= b.debut) {
      avertissements.push(`Ce stage chevauche ${nomStage(s)} (${datesStage(s)}). Pour les jours communs, les interventions comptent dans le stage qui a commencé le plus tard.`);
    }
  }
  return { erreurs, avertissements };
}

/** Prépare le stage à écrire : { stages: [..], compteurs, stage }. */
export function preparerStage(b, etat, maintenant = horodatage()) {
  const champs = {
    etablissement: b.etablissement, service: b.service, specialite: b.specialite, encadreur: b.encadreur,
    debut: b.debut, fin: b.fin, objectifs: b.objectifs, bilan: b.bilan,
  };
  const { enregistrement, compteurs, change } = preparer('stages', 'STG', champs, b.id, etat, maintenant);
  return { stages: change ? [enregistrement] : [], compteurs, stage: enregistrement };
}

/** Brouillon de formulaire à partir d'un stage existant. */
export function brouillonDepuisStage(id, etat) {
  const s = valeurs(etat.stages).find((x) => x.id === id && actif(x));
  if (!s) return null;
  const champs = ['etablissement', 'service', 'specialite', 'encadreur', 'debut', 'fin', 'objectifs', 'bilan'];
  return { id: s.id, numero: s.numero, ...Object.fromEntries(champs.map((c) => [c, s[c] ?? null])) };
}

/** Numéro lisible d'un enregistrement déjà numéroté (« EVA-00012 »). */
export function numeroLisible(type, r) {
  return r && Number.isInteger(r.numero) ? formaterNumero(type, r.numero) : '';
}
