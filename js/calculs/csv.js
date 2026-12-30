// Export CSV du journal : une ligne par intervention, comme le registre du classeur,
// à ouvrir dans Excel ou Google Sheets. Fonctions pures, testées avec node --test.
//
// Format choisi pour Excel en français : séparateur « ; », encodage UTF-8 avec BOM (pour les accents),
// fins de ligne CRLF, dates jj/mm/aaaa.

import { formaterNumero } from '../donnees/modele.js';
import { versFr } from './dates.js';
import { nomStage, HORS_STAGE } from './stages.js';

export const SEPARATEUR_CSV = ';';
const BOM = '\uFEFF';

/** En-têtes du fichier, dans l'ordre des colonnes. */
export const COLONNES_JOURNAL = Object.freeze([
  'N°', 'Date', 'Intervention', 'Spécialité', 'Niveau de participation', 'Urgence ou programmée',
  "Type d'intervention", 'Chirurgien encadreur', 'Établissement', 'Commune', 'Service', "Type d'anesthésie",
  'Durée (min)', 'Diagnostic ou indication', 'Difficultés rencontrées', 'Résultat et observations',
  'Traitement peropératoire', 'Traitement postopératoire', 'Même opération que', 'Stage', 'Année de formation', 'Gestes techniques',
]);

/**
 * Une case du fichier. Un texte qui commence par = + - @ (ou une tabulation) serait lu comme une
 * formule par Excel ou Sheets : il est précédé d'une apostrophe, qui le garde en texte.
 * Les textes avec « ; », guillemet ou retour à la ligne sont mis entre guillemets.
 */
export function celluleCsv(v) {
  if (v === null || v === undefined) return '';
  let t = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  if (/[;"\r\n]/.test(t) || /^\s|\s$/.test(t)) t = `"${t.replace(/"/g, '""')}"`;
  return t;
}

/** Tableau de lignes (tableaux de valeurs) → texte du fichier CSV, BOM compris. */
export function versCsv(lignes) {
  return BOM + lignes.map((l) => l.map(celluleCsv).join(SEPARATEUR_CSV)).join('\r\n') + '\r\n';
}

/** « INT-000006 · 08/12/2026 · Appendicectomie » (comme la colonne O du registre). */
function etiquette(ligne) {
  return [formaterNumero('INT', ligne.numero), versFr(ligne.date), ligne.nom || ''].join(' · ');
}

/**
 * Lignes du fichier pour les interventions choisies (filtres du journal appliqués), dans l'ordre reçu.
 * vue : construireVue (pour retrouver la 1re intervention de chaque opération et les gestes).
 * La durée n'est écrite que sur la 1re intervention de l'opération (comme le classeur) ;
 * les suivantes indiquent « Même opération que ».
 */
export function lignesCsvJournal(lignes, vue) {
  const premieres = new Map();
  for (const l of vue.lignes) {
    const p = premieres.get(l.operation.id);
    const ordre = (x) => x.intervention.ordre ?? 0;
    if (!p || ordre(l) < ordre(p) || (ordre(l) === ordre(p) && (l.numero || 0) < (p.numero || 0))) premieres.set(l.operation.id, l);
  }
  const gestes = new Map();
  for (const { geste, ligne } of vue.gestes) {
    if (!ligne || !geste.geste) continue;
    if (!gestes.has(ligne.id)) gestes.set(ligne.id, []);
    const fois = Number.isInteger(geste.repetitions) && geste.repetitions > 1 ? ` (×${geste.repetitions})` : '';
    gestes.get(ligne.id).push({ ordre: geste.ordre ?? 0, texte: `${geste.geste}${fois}` });
  }

  const resultat = [[...COLONNES_JOURNAL]];
  for (const l of lignes) {
    const op = l.operation;
    const itv = l.intervention;
    const premiere = premieres.get(op.id);
    const estPremiere = !premiere || premiere.id === l.id;
    resultat.push([
      formaterNumero('INT', l.numero),
      l.date ? versFr(l.date) : null,
      l.nom,
      l.nom ? l.specialite : null,
      l.niveau,
      op.urgence,
      op.typeIntervention,
      op.encadreur,
      op.etablissement,
      l.commune,
      op.service,
      op.anesthesie,
      estPremiere && typeof op.duree === 'number' ? op.duree : null,
      itv.diagnostic,
      itv.difficultes,
      itv.resultat,
      itv.traitementPer,
      itv.traitementPost,
      estPremiere ? null : etiquette(premiere),
      l.date ? (l.stage ? nomStage(l.stage) : HORS_STAGE) : null,
      l.annee,
      (gestes.get(l.id) || []).sort((a, b) => a.ordre - b.ordre).map((g) => g.texte).join(' · ') || null,
    ]);
  }
  return resultat;
}

/** Texte complet du fichier CSV du journal. */
export function csvJournal(lignes, vue) {
  return versCsv(lignesCsvJournal(lignes, vue));
}

/** Nom du fichier : surgilog-journal-AAAA-MM-JJ.csv */
export function nomFichierCsv(jour) {
  return `surgilog-journal-${jour}.csv`;
}
