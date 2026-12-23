// Contenu du rapport PDF : le bilan d'une période, comme « 08 Bilan et rapports » du classeur,
// complété par l'inventaire et ses objectifs, les compétences évaluées, les stages et, si on le
// demande, le détail des interventions.
// Textes libres : seuls ceux des interventions (diagnostic, difficultés, résultat, traitements), et
// seulement dans « Détail des interventions » (choix de l'utilisateur le 23/12/2026 : ces textes sont
// anonymes ; une case permet de les retirer). Jamais : commentaires des gestes et des évaluations,
// contenu des notes et des fiches, objectifs et bilans de stage.
// Fonctions pures, testées avec node --test.

import { NON_CLASSEE } from '../donnees/modele.js';
import {
  TYPES_PERIODE, bornesPeriode, statistiques, anneeFormation, completerObjectifs, resumeObjectifs,
} from './calculs.js';
import { evaluationsDeLaPeriode, STATUTS_EVALUATION } from './competences.js';
import { stagesDeLaPeriode } from './stages.js';
import { estDateIso } from './dates.js';
import { comparerFr, nettoyer } from './texte.js';

/** Au-delà de ce nombre de mois, l'évolution est montrée année par année. */
export const MOIS_MAX_DETAIL = 24;

const TYPES = new Set(TYPES_PERIODE.map(([t]) => t));

/** Choix de période proposé au départ : toute la formation, avec les autres cases déjà remplies. */
export function choixParDefaut(jour, debutFormation) {
  const a = Number(jour.slice(0, 4));
  const m = Number(jour.slice(5, 7));
  const annee = anneeFormation(jour, debutFormation);
  return {
    type: 'toute',
    annee: a,
    mois: m,
    trimestre: Math.ceil(m / 3),
    numero: /^A\d+$/.test(annee) ? Number(annee.slice(1)) : 1,
    du: estDateIso(debutFormation) && debutFormation <= jour ? debutFormation : `${a}-01-01`,
    au: jour,
    detail: true,
  };
}

/** Choix lu dans l'adresse (#/rapport?periode=mois&annee=2026&mois=12) ; ce qui manque vient de base. */
export function lireChoix(parametres, base) {
  const choix = { ...base };
  const entier = (k, min, max) => {
    const n = Number(parametres.get(k));
    if (parametres.has(k) && Number.isInteger(n) && n >= min && n <= max) choix[k] = n;
  };
  const type = parametres.get('periode');
  if (TYPES.has(type)) choix.type = type;
  entier('annee', 1900, 2999);
  entier('mois', 1, 12);
  entier('trimestre', 1, 4);
  entier('numero', 1, 99);
  for (const k of ['du', 'au']) if (estDateIso(parametres.get(k))) choix[k] = parametres.get(k);
  if (parametres.get('detail') === 'non') choix.detail = false;
  if (parametres.get('detail') === 'oui') choix.detail = true;
  return choix;
}

/** Paramètres de l'adresse pour un choix (seulement ceux qui servent à sa période). */
export function parametresChoix(choix) {
  const utiles = {
    mois: ['annee', 'mois'], trimestre: ['annee', 'trimestre'], annee: ['annee'],
    anneeFormation: ['numero'], dates: ['du', 'au'], toute: [],
  }[choix.type] || [];
  const p = new URLSearchParams({ periode: choix.type });
  for (const k of utiles) p.set(k, String(choix[k]));
  if (choix.detail === false) p.set('detail', 'non');
  return p.toString();
}

/** Textes d'une intervention repris dans « Détail des interventions », dans l'ordre du registre. */
export const TEXTES_DETAIL = Object.freeze([
  ['diagnostic', 'Diagnostic ou indication'],
  ['difficultes', 'Difficultés rencontrées'],
  ['resultat', 'Résultat et observations'],
  ['traitementPer', 'Traitement peropératoire'],
  ['traitementPost', 'Traitement postopératoire'],
]);

/**
 * Interventions de la période, de la plus ancienne à la plus récente :
 * [{ numero, date, nom, niveau, specialite, gestes: ['Incision cutanée (×2)', …], textes: [[libellé, texte]] }].
 * Seules les cases remplies sont reprises ; jamais les commentaires des gestes.
 */
export function detailInterventions(vue, debut, fin) {
  const gestes = new Map();
  for (const { geste, ligne } of vue.gestes || []) {
    if (!ligne || !geste.geste) continue;
    if (!gestes.has(ligne.id)) gestes.set(ligne.id, []);
    const fois = Number.isInteger(geste.repetitions) && geste.repetitions > 1 ? ` (×${geste.repetitions})` : '';
    gestes.get(ligne.id).push({ ordre: geste.ordre ?? 0, texte: `${geste.geste}${fois}` });
  }
  return vue.lignes
    .filter((l) => l.nom && estDateIso(l.date) && l.date >= debut && l.date <= fin)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.numero || 0) - (b.numero || 0)))
    .map((l) => ({
      numero: l.numero,
      date: l.date,
      nom: l.nom,
      niveau: l.niveau,
      specialite: l.specialite,
      gestes: (gestes.get(l.id) || []).sort((a, b) => a.ordre - b.ordre).map((g) => g.texte),
      textes: TEXTES_DETAIL.map(([champ, libelle]) => [libelle, nettoyer(l.intervention[champ])]).filter(([, t]) => t),
    }));
}

/** Ordre de l'inventaire : par spécialité (« Non classée » à la fin), puis les plus fréquentes. */
function comparerInventaire(a, b) {
  const na = a.specialite === NON_CLASSEE;
  const nb = b.specialite === NON_CLASSEE;
  if (na !== nb) return na ? 1 : -1;
  return comparerFr(a.specialite, b.specialite) || b.total - a.total || comparerFr(a.nom, b.nom);
}

/**
 * Tout ce que montre le rapport pour une période.
 * Renvoie null si la période est incomplète, sinon
 * { periode: { debut, fin, libelle }, stats, evolution, parAnnee, inventaire, objectifs: { total, atteints },
 *   evaluations, competences: { evaluations, validees }, notes, fiches, stages, horsStage,
 *   detail (null si choix.detail vaut false, sinon detailInterventions), vide }.
 */
export function contenuRapport(vue, choix, { jour }) {
  const periode = bornesPeriode(choix, { debutFormation: vue.debut, lignes: vue.lignes, jour });
  if (!periode) return null;
  const { debut, fin } = periode;
  const stats = statistiques(vue, debut, fin);

  // Évolution : mois par mois, ou année par année si la période est longue.
  const parAnnee = stats.parMois.length > MOIS_MAX_DETAIL;
  let evolution = stats.parMois;
  if (parAnnee) {
    const annees = new Map();
    for (const m of stats.parMois) {
      const a = m.cle.slice(0, 4);
      const g = annees.get(a) || { cle: a, interventions: 0, realisees: 0, gestes: 0 };
      g.interventions += m.interventions;
      g.realisees += m.realisees;
      g.gestes += m.gestes;
      annees.set(a, g);
    }
    evolution = [...annees.values()];
  }

  // Inventaire : les interventions de la période, puis celles qui ont un objectif mais pas encore de ligne.
  const inventaire = completerObjectifs(stats.inventaire, vue.listes.interventions);
  inventaire.sort(comparerInventaire);

  // Compétences évaluées pendant la période (sans les commentaires), notes, fiches et stages.
  const dans = (d) => estDateIso(d) && d >= debut && d <= fin;
  const evaluations = evaluationsDeLaPeriode(vue.evaluations || [], debut, fin);
  const validees = new Set(evaluations.filter((e) => e.statut === STATUTS_EVALUATION.validee).map((e) => e.competence));
  const notes = (vue.notes || []).filter((n) => dans(n.date)).length;
  const fiches = (vue.fiches || []).filter((f) => f.intervention).length;
  const { stages, horsStage } = stagesDeLaPeriode(vue.stages || [], vue.lignes, debut, fin, jour);

  return {
    periode,
    stats,
    evolution,
    parAnnee,
    inventaire,
    objectifs: resumeObjectifs(inventaire),
    evaluations,
    competences: { evaluations: evaluations.length, validees: validees.size },
    notes,
    fiches,
    stages,
    horsStage,
    detail: choix.detail === false ? null : detailInterventions(vue, debut, fin),
    vide: !stats.interventions && !evaluations.length && !notes && !stages.length,
  };
}
