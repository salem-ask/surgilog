// Format du classeur SURGILOG : onglets, colonnes de saisie et leurs en-têtes.
// Source : outils/sheet/build.py, qui fait foi. Les colonnes calculées (formule en ligne 1)
// ne sont jamais lues ni écrites.
// Module sans dépendance au navigateur (testé dans Node).

import { normaliser } from '../calculs/texte.js';

/**
 * Chaque onglet de saisie : nom exact, type de numéro (colonne A) et colonnes de saisie.
 * type : 'date', 'texte', 'nombre', 'entier', 'lien' (étiquette « INT-000006 · 08/12/2026 · … »),
 * 'oui' (case « Oui » ou vide, lue comme vrai ou faux).
 * ajoute (onglet) : onglet ajouté après la première version ; absent d'un ancien classeur.
 * ajoutee : colonne ajoutée après la première version du classeur ; un ancien classeur ne l'a pas
 * (en-tête vide) et s'importe quand même, la colonne étant alors lue comme vide. depuis : version de l'app
 * qui l'a ajoutée (pour le message). champs : champs de l'app remplis par cette colonne, si ce n'est pas `champ`.
 * type 'liens' : plusieurs étiquettes d'interventions dans une case, une par ligne (version 1.6).
 */
export const ONGLETS = Object.freeze({
  registre: {
    nom: '01 Registre opératoire',
    numero: 'INT',
    entetes: { A: 'ID intervention' },
    colonnes: [
      { col: 'B', entete: 'Date', champ: 'date', type: 'date', niveau: 'operation' },
      { col: 'C', entete: "Nom de l'intervention", champ: 'nom', type: 'texte' },
      { col: 'D', entete: 'Niveau de participation', champ: 'niveau', type: 'texte' },
      { col: 'E', entete: 'Urgence ou programmée', champ: 'urgence', type: 'texte', niveau: 'operation' },
      { col: 'F', entete: "Type d'intervention", champ: 'typeIntervention', type: 'texte', niveau: 'operation' },
      { col: 'G', entete: 'Chirurgien encadreur', champ: 'encadreur', type: 'texte', niveau: 'operation' },
      { col: 'H', entete: 'Établissement', champ: 'etablissement', type: 'texte', niveau: 'operation' },
      { col: 'I', entete: 'Service', champ: 'service', type: 'texte', niveau: 'operation' },
      { col: 'J', entete: "Type d'anesthésie", champ: 'anesthesie', type: 'texte', niveau: 'operation' },
      { col: 'K', entete: 'Durée (min)', champ: 'duree', type: 'nombre', niveau: 'operation' },
      { col: 'L', entete: 'Diagnostic ou indication', champ: 'diagnostic', type: 'texte' },
      { col: 'M', entete: 'Difficultés rencontrées', champ: 'difficultes', type: 'texte' },
      { col: 'N', entete: 'Résultat et observations', champ: 'resultat', type: 'texte' },
      { col: 'O', entete: 'Même opération que (facultatif)', champ: 'lien', type: 'lien' },
      // Colonnes ajoutées en version 1.4, après les colonnes calculées P à T.
      { col: 'U', entete: 'Traitement peropératoire', champ: 'traitementPer', type: 'texte', ajoutee: true, depuis: '1.4' },
      { col: 'V', entete: 'Traitement postopératoire', champ: 'traitementPost', type: 'texte', ajoutee: true, depuis: '1.4' },
    ],
  },
  gestes: {
    nom: '02 Gestes techniques',
    numero: 'GES',
    entetes: { A: 'ID geste' },
    colonnes: [
      { col: 'B', entete: 'ID intervention', champ: 'lien', type: 'lien' },
      { col: 'C', entete: 'Geste technique', champ: 'geste', type: 'texte' },
      { col: 'D', entete: 'Niveau de participation', champ: 'niveau', type: 'texte' },
      { col: 'E', entete: 'Nombre de répétitions', champ: 'repetitions', type: 'entier' },
      { col: 'F', entete: 'Niveau de maîtrise', champ: 'maitrise', type: 'texte' },
      { col: 'G', entete: 'Encadreur', champ: 'encadreur', type: 'texte' },
      { col: 'H', entete: 'Commentaires', champ: 'commentaires', type: 'texte' },
    ],
  },
  fiches: {
    nom: '03 Fiches d’interventions',
    numero: 'FIC',
    entetes: { A: 'ID fiche' },
    colonnes: [
      { col: 'B', entete: "Nom de l'intervention", champ: 'intervention', type: 'texte' },
      ...['Définition', 'Indications', 'Contre-indications', 'Anatomie concernée', 'Bilan préopératoire',
        'Préparation du patient', 'Installation et positionnement', 'Matériel et instruments',
        'Étapes opératoires', 'Gestes techniques importants', 'Complications possibles',
        'Surveillance postopératoire', 'Points essentiels à retenir', 'Références bibliographiques',
      ].map((entete, i) => ({ col: String.fromCharCode(67 + i), entete, champ: 'rubriques', rang: i, type: 'texte' })),
      // Colonne ajoutée en version 1.4, après les colonnes calculées Q et R.
      { col: 'S', entete: 'Règles d’or', champ: 'reglesOr', type: 'texte', ajoutee: true, depuis: '1.4' },
    ],
  },
  notes: {
    nom: '04 Notes et apprentissages',
    numero: 'NOT',
    entetes: { A: 'ID note' },
    colonnes: [
      { col: 'B', entete: 'Date', champ: 'date', type: 'date' },
      { col: 'C', entete: 'Sujet', champ: 'sujet', type: 'texte' },
      { col: 'D', entete: 'Spécialité', champ: 'specialite', type: 'texte' },
      { col: 'E', entete: 'ID intervention (facultatif)', champ: 'lien', type: 'lien' },
      { col: 'F', entete: "Ce que j'ai appris", champ: 'appris', type: 'texte' },
      { col: 'G', entete: 'Questions à approfondir', champ: 'questions', type: 'texte' },
      { col: 'H', entete: 'Points à réviser', champ: 'aReviser', type: 'texte' },
      { col: 'I', entete: 'Références bibliographiques', champ: 'references', type: 'texte' },
      { col: 'J', entete: 'Statut', champ: 'statut', type: 'texte' },
    ],
  },
  evaluations: {
    nom: '05 Compétences',
    numero: 'EVA',
    entetes: { A: 'ID évaluation' },
    colonnes: [
      { col: 'B', entete: 'Compétence', champ: 'competence', type: 'texte' },
      { col: 'D', entete: 'Niveau', champ: 'niveau', type: 'texte' },
      { col: 'E', entete: "Date d'évaluation", champ: 'date', type: 'date' },
      { col: 'F', entete: 'Encadreur', champ: 'encadreur', type: 'texte' },
      { col: 'H', entete: 'Commentaires', champ: 'commentaires', type: 'texte' },
    ],
  },
  stages: {
    nom: '06 Stages et services',
    numero: 'STG',
    entetes: { A: 'ID stage' },
    colonnes: [
      { col: 'B', entete: 'Établissement', champ: 'etablissement', type: 'texte' },
      { col: 'C', entete: 'Service', champ: 'service', type: 'texte' },
      { col: 'D', entete: 'Spécialité', champ: 'specialite', type: 'texte' },
      { col: 'E', entete: 'Encadreur', champ: 'encadreur', type: 'texte' },
      { col: 'F', entete: 'Date de début', champ: 'debut', type: 'date' },
      { col: 'G', entete: 'Date de fin', champ: 'fin', type: 'date' },
      { col: 'H', entete: 'Objectifs du stage', champ: 'objectifs', type: 'texte' },
      { col: 'I', entete: 'Bilan personnel', champ: 'bilan', type: 'texte' },
    ],
  },
  // Onglet ajouté en version 1.5 : un classeur plus ancien ne l'a pas (l'app garde alors ses finances).
  finances: {
    nom: '10 Finances',
    numero: 'FIN',
    ajoute: true,
    entetes: { A: 'ID finance' },
    colonnes: [
      { col: 'B', entete: 'Date', champ: 'date', type: 'date' },
      { col: 'C', entete: 'Précision de la date', champ: 'precision', type: 'texte' },
      { col: 'D', entete: 'Jusqu’au (période)', champ: 'fin', type: 'date' },
      { col: 'E', entete: 'Sorte', champ: 'sorte', type: 'texte' },
      { col: 'F', entete: 'Montant', champ: 'montant', type: 'nombre' },
      { col: 'G', entete: 'Monnaie', champ: 'monnaie', type: 'texte' },
      { col: 'H', entete: 'Montant approximatif', champ: 'approximatif', type: 'oui' },
      { col: 'I', entete: 'Catégorie', champ: 'categorie', type: 'texte' },
      { col: 'J', entete: 'Personne', champ: 'personne', type: 'texte' },
      { col: 'K', entete: 'Intervention liée (facultatif)', champ: 'lien', type: 'lien' },
      { col: 'L', entete: 'Note', champ: 'note', type: 'texte' },
      // Colonne ajoutée en version 1.6 : les autres interventions de la ligne (le montant n'est compté qu'une fois).
      {
        col: 'M', entete: 'Autres interventions liées (une par ligne)', champ: 'autresLiens', type: 'liens',
        ajoutee: true, depuis: '1.6', champs: ['autresInterventionIds', 'autresLiensTexte'],
      },
      // Colonne ajoutée en version 1.7 : centres choisis (un par ligne, « : montant » facultatif).
      // Vide : le centre est trouvé d'après le registre (jour, mois, interventions liées, stage).
      {
        col: 'N', entete: 'Centres choisis (vide : d’après le registre)', champ: 'centresChoisis', type: 'centres',
        ajoutee: true, depuis: '1.7', champs: ['centres', 'partsCentres'],
      },
    ],
  },
});

/** Table du jeu de données remplie par chaque onglet de saisie. */
export const TABLE_ONGLET = Object.freeze({
  registre: 'interventions', gestes: 'gestes', fiches: 'fiches', notes: 'notes', evaluations: 'evaluations',
  stages: 'stages', finances: 'finances',
});

/**
 * Onglet « 09 Paramètres » : listes A à R, date de début en U2.
 * Les listes ajoutées depuis (LISTES[…].ajoutee, colonnes Y et Z en version 1.5) ne sont pas dans `entetes` :
 * leur en-tête est le titre de la liste, et un classeur plus ancien sans elles s'importe quand même.
 */
export const PARAMETRES = Object.freeze({
  nom: '09 Paramètres',
  entetes: {
    A: 'Établissements', B: 'Services', C: 'Encadreurs', D: 'Spécialités', E: 'Interventions',
    F: "Spécialité de l'intervention", G: 'Objectif (nombre à réaliser)', H: 'Gestes techniques',
    I: 'Compétences', J: 'Catégorie de compétence', K: "Types d'intervention", L: 'Urgence ou programmée',
    M: 'Niveaux de participation', N: 'Niveaux de maîtrise', O: "Types d'anesthésie",
    P: 'Niveaux de compétence', Q: 'Statuts des notes', R: 'Mois',
  },
  specialiteIntervention: 'F',
  objectifIntervention: 'G',
  categorieCompetence: 'J',
  // Version 1.7 : commune de chaque établissement, sur la même ligne que lui (colonne A).
  // Absente d'un classeur plus ancien : l'app garde alors les communes qu'elle a.
  communeEtablissement: 'AA',
  enteteCommune: "Commune de l'établissement",
  niveauxParticipation: 'M',
  niveauxCompetence: 'P',
  dateDebut: 'U2',
  derniereLigne: 5001,
});

/** Pour comparer des noms d'onglet ou des en-têtes : sans accents, casse, apostrophes ni espaces en trop. */
export function cleTexte(s) {
  return normaliser(String(s ?? '').replace(/[’'`]/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Trouve l'onglet attendu dans la liste des onglets du fichier (nom exact, puis approché, puis numéro « 03 »). */
export function trouverOnglet(noms, attendu) {
  if (noms.includes(attendu)) return attendu;
  const cle = cleTexte(attendu);
  const approche = noms.find((n) => cleTexte(n) === cle);
  if (approche) return approche;
  const prefixe = attendu.slice(0, 3);
  const parNumero = noms.filter((n) => n.trim().startsWith(prefixe));
  return parNumero.length === 1 ? parNumero[0] : null;
}

/** Étiquette d'une intervention dans les menus du classeur : « INT-000006 · 08/12/2026 · Laparotomie… ». */
export const SEPARATEUR_ETIQUETTE = ' · ';
