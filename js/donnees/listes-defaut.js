// Listes par défaut : exactement celles de l'onglet « 09 Paramètres » du modèle
// (outils/sheet/build.py). Un test vérifie qu'elles correspondent au modèle .xlsx.

export const SPECIALITES = [
  'Chirurgie générale', 'Chirurgie viscérale et digestive', 'Urologie',
  'Gynécologie et obstétrique', 'Orthopédie et traumatologie', 'Chirurgie pédiatrique',
  'Chirurgie thoracique', 'Chirurgie vasculaire', 'Neurochirurgie',
  'ORL et chirurgie cervico-faciale', 'Chirurgie plastique et brûlés',
];

/** Interventions par spécialité, dans l'ordre du classeur. */
export const INTERVENTIONS_PAR_SPECIALITE = {
  'Chirurgie générale': [
    'Cure de hernie inguinale', 'Cure de hernie ombilicale', 'Cure de hernie de la ligne blanche',
    "Cure d'éventration", 'Laparotomie exploratrice', 'Thyroïdectomie', 'Mastectomie',
    'Tumorectomie du sein', 'Exérèse de lipome', 'Exérèse de kyste sébacé',
    "Incision et drainage d'abcès", 'Parage et suture de plaie', 'Débridement et nécrosectomie',
    'Biopsie ganglionnaire',
  ],
  'Chirurgie viscérale et digestive': [
    'Appendicectomie', 'Laparotomie pour péritonite', "Suture d'ulcère perforé", 'Cholécystectomie',
    'Adhésiolyse pour occlusion', 'Résection intestinale avec anastomose', 'Colostomie', 'Iléostomie',
    'Rétablissement de la continuité digestive', 'Hémicolectomie droite', 'Intervention de Hartmann',
    'Gastrostomie', 'Gastro-entéro-anastomose', 'Splénectomie', 'Hémorroïdectomie', 'Cure de fistule anale',
  ],
  Urologie: [
    'Circoncision', "Cure d'hydrocèle", 'Adénomectomie prostatique', 'Cystostomie sus-pubienne',
    'Orchidopexie', 'Orchidectomie',
  ],
  'Gynécologie et obstétrique': [
    'Césarienne', 'Hystérectomie', 'Kystectomie ovarienne', 'Salpingectomie pour grossesse extra-utérine',
    'Myomectomie',
  ],
  'Orthopédie et traumatologie': [
    'Amputation de membre', 'Ostéosynthèse', 'Réduction de fracture sous anesthésie',
    'Pose de fixateur externe', 'Parage de fracture ouverte', 'Séquestrectomie',
  ],
  'Chirurgie pédiatrique': ['Pyloromyotomie', 'Désinvagination intestinale'],
  'Chirurgie thoracique': ['Drainage thoracique', 'Thoracotomie'],
  'Chirurgie vasculaire': ['Création de fistule artério-veineuse'],
  Neurochirurgie: ['Trépanation pour hématome', 'Dérivation ventriculo-péritonéale'],
  'ORL et chirurgie cervico-faciale': ['Trachéotomie', 'Amygdalectomie'],
  'Chirurgie plastique et brûlés': ['Greffe de peau mince', 'Pansement de brûlé sous anesthésie'],
};

export const GESTES = [
  'Lavage chirurgical des mains', 'Habillage et gantage stériles', 'Installation du patient',
  'Antisepsie du champ opératoire', 'Mise en place des champs stériles', 'Incision cutanée',
  'Ouverture pariétale', 'Exposition et écartement', 'Dissection', 'Hémostase (pince et ligature)',
  'Électrocoagulation', 'Ligature vasculaire', 'Exploration de la cavité abdominale', 'Résection',
  'Anastomose digestive', 'Confection de stomie', 'Lavage péritonéal', "Mise en place d'un drain",
  'Fermeture aponévrotique', 'Suture cutanée (points séparés)', 'Surjet intradermique',
  'Nœuds chirurgicaux', 'Pansement', 'Pose de trocarts (cœlioscopie)',
  'Tenue de la caméra (cœlioscopie)', 'Réduction de fracture', 'Immobilisation plâtrée',
];

/** [compétence, catégorie] */
export const COMPETENCES = [
  ['Asepsie et antisepsie', 'Bloc opératoire'], ['Préparation du patient', 'Préopératoire'],
  ['Installation opératoire', 'Préopératoire'], ['Manipulation des instruments', 'Gestes de base'],
  ['Incision', 'Gestes de base'], ['Dissection', 'Gestes de base'], ['Hémostase', 'Gestes de base'],
  ['Sutures', 'Gestes de base'], ['Fermeture pariétale', 'Gestes de base'],
  ['Nœuds chirurgicaux', 'Gestes de base'], ["Pose d'un drain", 'Gestes de base'],
  ['Surveillance postopératoire', 'Postopératoire'],
  ['Rédaction du compte rendu opératoire', 'Documentation'],
];

export const TYPES_INTERVENTION = ['Chirurgie ouverte', 'Cœlioscopie', 'Cœlioscopie convertie', 'Endoscopie', 'Petite chirurgie'];
export const URGENCES = ['Programmée', 'Urgence'];
export const MAITRISES = ['Découverte', 'En apprentissage', 'Réalisé avec aide', 'Réalisé seul sous supervision', 'Maîtrisé'];
export const ANESTHESIES = ['Générale', 'Rachianesthésie', 'Péridurale', 'Bloc locorégional', 'Locale', 'Sédation'];
export const STATUTS_NOTES = ['À réviser', 'En cours', 'Maîtrisé'];
// Version 1.5 : catégories des finances (colonnes Y et Z de « 09 Paramètres »).
export const CATEGORIES_DEPENSES = [
  'Transport', 'Repas', 'Logement', 'Matériel et tenue', 'Livres et cours', 'Frais académiques',
  'Téléphone et internet', 'Santé', 'Autre',
];
export const CATEGORIES_RECUS = [
  'Après une intervention', 'Indemnité de stage', 'Bourse', 'Salaire', 'Aide ou cadeau', 'Autre',
];

/**
 * Éléments par défaut de chaque liste, sous la forme { valeur, specialite?, objectif?, categorie? }.
 * Les établissements, services et encadreurs sont vides : c'est à l'interne de les remplir.
 */
export function elementsParDefaut() {
  const simple = (valeurs) => valeurs.map((valeur) => ({ valeur }));
  const interventions = [];
  for (const specialite of SPECIALITES) {
    for (const valeur of INTERVENTIONS_PAR_SPECIALITE[specialite] || []) {
      interventions.push({ valeur, specialite, objectif: null });
    }
  }
  return {
    etablissements: [],
    services: [],
    encadreurs: [],
    specialites: simple(SPECIALITES),
    interventions,
    gestes: simple(GESTES),
    competences: COMPETENCES.map(([valeur, categorie]) => ({ valeur, categorie })),
    typesIntervention: simple(TYPES_INTERVENTION),
    urgences: simple(URGENCES),
    maitrises: simple(MAITRISES),
    anesthesies: simple(ANESTHESIES),
    statutsNotes: simple(STATUTS_NOTES),
    categoriesDepenses: simple(CATEGORIES_DEPENSES),
    categoriesRecus: simple(CATEGORIES_RECUS),
  };
}
