// Règles des stages, reprises du classeur : stage de chaque intervention (colonne Q du registre)
// et statut de chaque stage (colonne K de « 06 Stages et services »).
// Fonctions pures, testées avec node --test.

import { formaterNumero } from '../donnees/modele.js';
import { estDateIso, versFr } from './dates.js';

const actif = (r) => r && !r.supprimeLe;
const valeurs = (collection) => (collection instanceof Map ? [...collection.values()] : [...(collection || [])]);

export const HORS_STAGE = 'Hors stage';
const FIN_SANS_DATE = '2999-12-31';

/** Stages actifs qui ont une date de début, triés par date de début (puis par numéro). */
export function stagesDates(stages) {
  return valeurs(stages).filter((s) => actif(s) && estDateIso(s.debut))
    .sort((a, b) => a.debut.localeCompare(b.debut) || (a.numero || 0) - (b.numero || 0));
}

/**
 * Stage d'une date, comme le classeur : le stage qui a commencé le plus récemment à cette date
 * (à début égal, le dernier saisi), s'il n'est pas encore fini ; sinon null (« Hors stage »).
 * Un stage sans date de fin est toujours en cours. `tries` vient de stagesDates().
 */
export function stageDe(date, tries) {
  if (!estDateIso(date)) return null;
  let trouve = null;
  for (const s of tries) {
    if (s.debut <= date) trouve = s;
    else break;
  }
  if (!trouve) return null;
  const fin = estDateIso(trouve.fin) ? trouve.fin : FIN_SANS_DATE;
  return fin >= date ? trouve : null;
}

/** Statut d'un stage au jour donné : « Dates à vérifier », « À venir », « Terminé » ou « En cours ». */
export function statutStage(stage, jour) {
  if (!estDateIso(stage.debut)) return '';
  if (estDateIso(stage.fin) && stage.fin < stage.debut) return 'Dates à vérifier';
  if (stage.debut > jour) return 'À venir';
  if (estDateIso(stage.fin) && stage.fin < jour) return 'Terminé';
  return 'En cours';
}

/** Nom court d'un stage : « STG-001 · Hôpital · Service ». */
export function nomStage(stage) {
  return [formaterNumero('STG', stage.numero), stage.etablissement, stage.service].filter(Boolean).join(' · ');
}

/** Dates d'un stage : « du 01/11/2026 au 31/12/2026 », « depuis le 01/11/2026 »… */
export function datesStage(stage) {
  const debut = estDateIso(stage.debut) ? versFr(stage.debut) : null;
  const fin = estDateIso(stage.fin) ? versFr(stage.fin) : null;
  if (debut && fin) return `du ${debut} au ${fin}`;
  if (debut) return `depuis le ${debut}`;
  if (fin) return `jusqu’au ${fin}`;
  return 'dates à compléter';
}

/**
 * Stages qui touchent une période (bornes incluses), avec le nombre d'interventions de la période
 * rattachées à chacun. `lignes` : lignes de la vue (avec ligne.stage). Les interventions de la période
 * hors stage sont comptées à part.
 */
export function stagesDeLaPeriode(stages, lignes, debut, fin, jour) {
  const dans = (d) => estDateIso(d) && d >= debut && d <= fin;
  const lignesPeriode = lignes.filter((l) => l.nom && dans(l.date));
  const resultat = stagesDates(stages)
    .filter((s) => s.debut <= fin && (!estDateIso(s.fin) || s.fin >= debut))
    .map((s) => ({
      // Seulement ce que montre le bilan : jamais les objectifs ni le bilan personnel (textes libres).
      stage: {
        id: s.id, numero: s.numero, etablissement: s.etablissement || null, service: s.service || null,
        specialite: s.specialite || null, debut: s.debut, fin: s.fin || null,
      },
      statut: statutStage(s, jour),
      interventions: lignesPeriode.filter((l) => l.stage && l.stage.id === s.id).length,
    }));
  return { stages: resultat, horsStage: lignesPeriode.filter((l) => !l.stage).length };
}
