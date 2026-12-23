// Constantes partagées par toute l'application : niveaux, numéros lisibles, listes.
// Ce fichier ne dépend ni du navigateur ni de Node : il est utilisé partout, y compris dans les tests.

/** Niveaux de participation, dans l'ordre du classeur (09 Paramètres, colonne M). Ne jamais les renommer. */
export const NIVEAUX_PARTICIPATION = Object.freeze([
  'Observation',
  'Assistance',
  'Participation à certains gestes',
  'Réalisation sous supervision directe',
  'Réalisation sous supervision indirecte',
  "Autonomie validée par l'encadreur",
]);

/** Les trois derniers niveaux comptent comme « réalisées ». */
export const NIVEAUX_REALISES = Object.freeze(NIVEAUX_PARTICIPATION.slice(3));

/** Libellés courts pour les gros boutons de saisie. */
export const NIVEAUX_COURTS = Object.freeze({
  Observation: 'Observation',
  Assistance: 'Assistance',
  'Participation à certains gestes': 'Certains gestes',
  'Réalisation sous supervision directe': 'Supervision directe',
  'Réalisation sous supervision indirecte': 'Supervision indirecte',
  "Autonomie validée par l'encadreur": 'Autonomie validée',
});

/** Niveaux de compétence (09 Paramètres, colonne P). Ne jamais les renommer. */
export const NIVEAUX_COMPETENCE = Object.freeze([
  'Non abordé',
  'Connaissance théorique',
  'Observé',
  'Réalisé avec assistance',
  'Réalisé sous supervision',
  "Validé par l'encadreur",
]);

export const NIVEAU_COMPETENCE_VALIDE = "Validé par l'encadreur";

export const MOIS = Object.freeze([
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
]);

/** Spécialité affichée quand une intervention n'est pas dans la liste. */
export const NON_CLASSEE = 'Non classée';

/** Date de début de formation par défaut. */
export const DATE_DEBUT_DEFAUT = '2026-01-01';

/**
 * Numéros lisibles du classeur. Permanents, jamais réutilisés.
 * capacite : nombre de lignes du modèle (le numéro N est écrit en ligne N + 1).
 */
export const NUMEROS = Object.freeze({
  INT: Object.freeze({ prefixe: 'INT-', chiffres: 6, capacite: 5000, libelle: 'interventions' }),
  GES: Object.freeze({ prefixe: 'GES-', chiffres: 6, capacite: 20000, libelle: 'gestes' }),
  FIC: Object.freeze({ prefixe: 'FIC-', chiffres: 3, capacite: 500, libelle: 'fiches' }),
  NOT: Object.freeze({ prefixe: 'NOT-', chiffres: 5, capacite: 5000, libelle: 'notes' }),
  EVA: Object.freeze({ prefixe: 'EVA-', chiffres: 5, capacite: 2000, libelle: 'évaluations' }),
  STG: Object.freeze({ prefixe: 'STG-', chiffres: 3, capacite: 100, libelle: 'stages' }),
});

/** INT + 6 → « INT-000006 ». */
export function formaterNumero(type, n) {
  const def = NUMEROS[type];
  if (!def || !Number.isInteger(n) || n < 1) return '';
  return def.prefixe + String(n).padStart(def.chiffres, '0');
}

/** « INT-000006 » → 6 ; renvoie null si le texte n'a pas exactement le bon format. */
export function lireNumero(type, texte) {
  const def = NUMEROS[type];
  if (!def || typeof texte !== 'string') return null;
  const m = texte.trim().match(new RegExp(`^${def.prefixe}(\\d{${def.chiffres}})$`));
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 ? n : null;
}

/**
 * Listes modifiables dans les Réglages, avec leur colonne dans « 09 Paramètres »
 * et leur capacité (taille des menus déroulants du classeur, ligne 1 exclue).
 */
export const LISTES = Object.freeze({
  etablissements: Object.freeze({ titre: 'Établissements', colonne: 'A', capacite: 499 }),
  services: Object.freeze({ titre: 'Services', colonne: 'B', capacite: 499 }),
  encadreurs: Object.freeze({ titre: 'Encadreurs', colonne: 'C', capacite: 499 }),
  specialites: Object.freeze({ titre: 'Spécialités', colonne: 'D', capacite: 99 }),
  interventions: Object.freeze({ titre: 'Interventions', colonne: 'E', capacite: 999, avecSpecialite: true, avecObjectif: true }),
  gestes: Object.freeze({ titre: 'Gestes techniques', colonne: 'H', capacite: 999 }),
  competences: Object.freeze({ titre: 'Compétences', colonne: 'I', capacite: 499, avecCategorie: true }),
  typesIntervention: Object.freeze({ titre: "Types d'intervention", colonne: 'K', capacite: 49 }),
  urgences: Object.freeze({ titre: 'Urgence ou programmée', colonne: 'L', capacite: 19 }),
  maitrises: Object.freeze({ titre: 'Niveaux de maîtrise', colonne: 'N', capacite: 29 }),
  anesthesies: Object.freeze({ titre: "Types d'anesthésie", colonne: 'O', capacite: 49 }),
  statutsNotes: Object.freeze({ titre: 'Statuts des notes', colonne: 'Q', capacite: 19 }),
});

export const NOMS_LISTES = Object.freeze(Object.keys(LISTES));

/** Champs métier de chaque type d'enregistrement (sans les champs techniques). */
export const CHAMPS = Object.freeze({
  operations: ['date', 'etablissement', 'service', 'encadreur', 'urgence', 'typeIntervention', 'anesthesie', 'duree'],
  interventions: ['numero', 'operationId', 'ordre', 'nom', 'niveau', 'diagnostic', 'difficultes', 'resultat',
    'traitementPer', 'traitementPost'],
  gestes: ['numero', 'interventionId', 'lienTexte', 'ordre', 'geste', 'niveau', 'repetitions', 'maitrise', 'encadreur', 'commentaires'],
  listes: ['liste', 'valeur', 'ordre', 'specialite', 'objectif', 'categorie'],
  fiches: ['numero', 'intervention', 'rubriques', 'reglesOr'],
  notes: ['numero', 'date', 'sujet', 'specialite', 'interventionId', 'lienTexte', 'appris', 'questions', 'aReviser', 'references', 'statut'],
  evaluations: ['numero', 'competence', 'niveau', 'date', 'encadreur', 'commentaires'],
  stages: ['numero', 'etablissement', 'service', 'specialite', 'encadreur', 'debut', 'fin', 'objectifs', 'bilan'],
});

/** Champs techniques présents sur chaque enregistrement (pour la future synchronisation). */
export const CHAMPS_TECHNIQUES = Object.freeze(['id', 'creeLe', 'modifieLe', 'supprimeLe']);

/** Les 14 rubriques d'une fiche d'intervention (colonnes C à P de « 03 Fiches d’interventions »). */
export const RUBRIQUES_FICHE = Object.freeze([
  'Définition', 'Indications', 'Contre-indications', 'Anatomie concernée', 'Bilan préopératoire',
  'Préparation du patient', 'Installation et positionnement', 'Matériel et instruments',
  'Étapes opératoires', 'Gestes techniques importants', 'Complications possibles',
  'Surveillance postopératoire', 'Points essentiels à retenir', 'Références bibliographiques',
]);

/** Plus long texte qu'une case du classeur peut garder (pour que l'export reste possible). */
export const TEXTE_MAX = 32767;

/** Rappel affiché à côté des textes libres. */
export const RAPPEL_CONFIDENTIALITE = 'Pas de nom ni de numéro de patient';
