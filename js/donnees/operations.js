// Enregistrement d'une opération saisie dans le formulaire : vérification puis préparation
// des enregistrements à écrire (opération, interventions, gestes, compteurs).
// Fonctions pures, testées avec node --test.

import { NIVEAUX_PARTICIPATION, TEXTE_MAX } from './modele.js';
import { nouvelEnregistrement, memeContenu } from './enregistrements.js';
import { nettoyer } from '../calculs/texte.js';
import { estDateIso, versFr } from '../calculs/dates.js';
import { actif, cleDoublon } from '../calculs/calculs.js';
import { horodatage } from '../outils/uuid.js';

const valeurs = (c) => (c instanceof Map ? [...c.values()] : [...(c || [])]);

function entier(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

/** Textes libres d'une intervention, avec leur nom dans les messages. */
const TEXTES_INTERVENTION = [
  ['diagnostic', 'diagnostic'],
  ['difficultes', 'difficultés'],
  ['resultat', 'résultat'],
  ['traitementPer', 'traitement peropératoire'],
  ['traitementPost', 'traitement postopératoire'],
];

/** Une case du classeur ne peut pas contenir plus de 32 767 caractères. */
function verifierLongueur(erreurs, texte, nom) {
  if (texte && texte.length > TEXTE_MAX) {
    erreurs.push(`${nom} : texte trop long (${texte.length} caractères, ${TEXTE_MAX} au plus).`);
  }
}

/** Normalise le brouillon du formulaire : textes nettoyés, nombres convertis. */
export function normaliserBrouillon(b) {
  return {
    id: b.id || null,
    date: nettoyer(b.date),
    etablissement: nettoyer(b.etablissement),
    service: nettoyer(b.service),
    encadreur: nettoyer(b.encadreur),
    urgence: nettoyer(b.urgence),
    typeIntervention: nettoyer(b.typeIntervention),
    anesthesie: nettoyer(b.anesthesie),
    duree: entier(b.duree),
    interventions: (b.interventions || []).map((i) => ({
      id: i.id || null,
      nom: nettoyer(i.nom),
      niveau: nettoyer(i.niveau),
      diagnostic: nettoyer(i.diagnostic),
      difficultes: nettoyer(i.difficultes),
      resultat: nettoyer(i.resultat),
      traitementPer: nettoyer(i.traitementPer),
      traitementPost: nettoyer(i.traitementPost),
      gestes: (i.gestes || []).map((g) => ({
        id: g.id || null,
        geste: nettoyer(g.geste),
        niveau: nettoyer(g.niveau),
        repetitions: entier(g.repetitions),
        maitrise: nettoyer(g.maitrise),
        encadreur: nettoyer(g.encadreur),
        commentaires: nettoyer(g.commentaires),
      })),
    })),
  };
}

/**
 * Vérifie un brouillon normalisé.
 * erreurs : bloquent l'enregistrement. avertissements : demandent une confirmation.
 * vue : vue de travail (calculs.construireVue), pour chercher les doublons.
 */
export function verifierBrouillon(b, vue, jour) {
  const erreurs = [];
  const avertissements = [];
  if (!b.date) erreurs.push('La date est obligatoire.');
  else if (!estDateIso(b.date)) erreurs.push("La date n'est pas valide.");
  if (Number.isNaN(b.duree) || (b.duree !== null && (b.duree < 0 || b.duree > 1440))) {
    erreurs.push('La durée doit être un nombre de minutes entre 0 et 1440.');
  }
  if (!b.interventions.length) erreurs.push('Ajoute au moins une intervention.');
  b.interventions.forEach((itv, i) => {
    const qui = b.interventions.length > 1 ? `Intervention ${i + 1} : ` : '';
    if (!itv.nom) erreurs.push(`${qui}choisis l'intervention.`);
    if (!itv.niveau) erreurs.push(`${qui}choisis le niveau de participation.`);
    else if (!NIVEAUX_PARTICIPATION.includes(itv.niveau)) erreurs.push(`${qui}niveau inconnu.`);
    for (const [champ, nom] of TEXTES_INTERVENTION) verifierLongueur(erreurs, itv[champ], `${qui}${nom}`);
    itv.gestes.forEach((g, j) => {
      const quoi = `${qui}geste ${j + 1} : `;
      if (!g.geste) erreurs.push(`${quoi}choisis le geste ou retire la ligne.`);
      if (!g.niveau) erreurs.push(`${quoi}choisis le niveau.`);
      if (Number.isNaN(g.repetitions) || (g.repetitions !== null && (g.repetitions < 1 || g.repetitions > 999))) {
        erreurs.push(`${quoi}le nombre de répétitions doit être entre 1 et 999.`);
      }
      verifierLongueur(erreurs, g.commentaires, `${quoi}commentaires`);
    });
  });
  if (erreurs.length) return { erreurs, avertissements };

  if (b.date > jour) avertissements.push(`La date (${versFr(b.date)}) est dans le futur.`);

  // Doublons : même date, même intervention, même niveau, même diagnostic.
  const autres = new Map();
  for (const l of vue ? vue.lignes : []) {
    if (b.id && l.operation.id === b.id) continue;
    if (!l.nom) continue;
    autres.set(cleDoublon(l), l);
  }
  const vues = new Set();
  for (const itv of b.interventions) {
    const k = cleDoublon({ date: b.date, nom: itv.nom, niveau: itv.niveau, diagnostic: itv.diagnostic });
    if (autres.has(k) || vues.has(k)) {
      avertissements.push(`Doublon possible : « ${itv.nom} » existe déjà le ${versFr(b.date)} avec le même niveau et le même diagnostic.`);
    }
    vues.add(k);
  }
  return { erreurs, avertissements };
}

/**
 * Prépare les enregistrements à écrire pour un brouillon vérifié.
 * etat : { operations, interventions, gestes : Map ou tableaux, compteurs }.
 * Renvoie { operations: [..], interventions: [..], gestes: [..], compteurs, operation }.
 * Les interventions et gestes retirés du formulaire reçoivent une suppression douce.
 */
export function preparerEnregistrement(brouillon, etat, maintenant = horodatage()) {
  const b = brouillon;
  const compteurs = { ...etat.compteurs };
  const operations = [];
  const interventions = [];
  const gestes = [];

  const ancienneOp = b.id ? valeurs(etat.operations).find((o) => o.id === b.id) : null;
  const champsOp = {
    date: b.date, etablissement: b.etablissement, service: b.service, encadreur: b.encadreur,
    urgence: b.urgence, typeIntervention: b.typeIntervention, anesthesie: b.anesthesie, duree: b.duree,
  };
  let operation;
  if (ancienneOp) {
    operation = { ...ancienneOp, ...champsOp };
    if (!memeContenu('operations', ancienneOp, operation) || ancienneOp.supprimeLe) {
      operation.modifieLe = maintenant;
      operation.supprimeLe = null;
      operations.push(operation);
    }
  } else {
    operation = nouvelEnregistrement(champsOp, maintenant);
    operations.push(operation);
  }

  const anciennesItv = valeurs(etat.interventions).filter((i) => i.operationId === operation.id && actif(i));
  const anciensGestes = valeurs(etat.gestes).filter((g) => actif(g));
  const gardees = new Set();

  b.interventions.forEach((itvB, ordre) => {
    const ancienne = itvB.id ? anciennesItv.find((i) => i.id === itvB.id) : null;
    const champs = {
      operationId: operation.id, ordre, nom: itvB.nom, niveau: itvB.niveau,
      diagnostic: itvB.diagnostic, difficultes: itvB.difficultes, resultat: itvB.resultat,
      traitementPer: itvB.traitementPer, traitementPost: itvB.traitementPost,
    };
    let itv;
    if (ancienne) {
      itv = { ...ancienne, ...champs };
      gardees.add(ancienne.id);
      if (!memeContenu('interventions', ancienne, itv)) {
        itv.modifieLe = maintenant;
        interventions.push(itv);
      }
    } else {
      compteurs.INT = (compteurs.INT || 0) + 1;
      itv = nouvelEnregistrement({ numero: compteurs.INT, ...champs }, maintenant);
      interventions.push(itv);
    }

    const anciensDeCelleCi = anciensGestes.filter((g) => g.interventionId === itv.id);
    const gestesGardes = new Set();
    itvB.gestes.forEach((gB, ordreG) => {
      const ancien = gB.id ? anciensDeCelleCi.find((g) => g.id === gB.id) : null;
      const champsG = {
        interventionId: itv.id, lienTexte: null, ordre: ordreG, geste: gB.geste, niveau: gB.niveau,
        repetitions: gB.repetitions, maitrise: gB.maitrise, encadreur: gB.encadreur, commentaires: gB.commentaires,
      };
      if (ancien) {
        gestesGardes.add(ancien.id);
        const g = { ...ancien, ...champsG };
        if (!memeContenu('gestes', ancien, g)) {
          g.modifieLe = maintenant;
          gestes.push(g);
        }
      } else {
        compteurs.GES = (compteurs.GES || 0) + 1;
        gestes.push(nouvelEnregistrement({ numero: compteurs.GES, ...champsG }, maintenant));
      }
    });
    for (const g of anciensDeCelleCi) {
      if (!gestesGardes.has(g.id)) gestes.push({ ...g, supprimeLe: maintenant, modifieLe: maintenant });
    }
  });

  for (const itv of anciennesItv) {
    if (gardees.has(itv.id)) continue;
    interventions.push({ ...itv, supprimeLe: maintenant, modifieLe: maintenant });
    for (const g of anciensGestes) {
      if (g.interventionId === itv.id) gestes.push({ ...g, supprimeLe: maintenant, modifieLe: maintenant });
    }
  }

  return { operations, interventions, gestes, compteurs, operation };
}

/** Suppression douce d'une opération, de ses interventions et de leurs gestes. */
export function preparerSuppression(operationId, etat, maintenant = horodatage()) {
  const op = valeurs(etat.operations).find((o) => o.id === operationId);
  if (!op) return { operations: [], interventions: [], gestes: [] };
  const itvs = valeurs(etat.interventions).filter((i) => i.operationId === op.id && actif(i));
  const ids = new Set(itvs.map((i) => i.id));
  return {
    operations: [{ ...op, supprimeLe: maintenant, modifieLe: maintenant }],
    interventions: itvs.map((i) => ({ ...i, supprimeLe: maintenant, modifieLe: maintenant })),
    gestes: valeurs(etat.gestes)
      .filter((g) => actif(g) && ids.has(g.interventionId))
      .map((g) => ({ ...g, supprimeLe: maintenant, modifieLe: maintenant })),
  };
}

/** Brouillon de formulaire à partir d'une opération existante. */
export function brouillonDepuisOperation(operationId, etat) {
  const op = valeurs(etat.operations).find((o) => o.id === operationId);
  if (!op) return null;
  const itvs = valeurs(etat.interventions)
    .filter((i) => i.operationId === op.id && actif(i))
    .sort((a, b) => a.ordre - b.ordre || a.numero - b.numero);
  const gestes = valeurs(etat.gestes).filter(actif);
  return {
    id: op.id,
    date: op.date, etablissement: op.etablissement, service: op.service, encadreur: op.encadreur,
    urgence: op.urgence, typeIntervention: op.typeIntervention, anesthesie: op.anesthesie,
    duree: op.duree,
    interventions: itvs.map((i) => ({
      id: i.id, numero: i.numero, nom: i.nom, niveau: i.niveau, diagnostic: i.diagnostic,
      difficultes: i.difficultes, resultat: i.resultat,
      traitementPer: i.traitementPer ?? null, traitementPost: i.traitementPost ?? null,
      gestes: gestes
        .filter((g) => g.interventionId === i.id)
        .sort((a, b) => a.ordre - b.ordre || a.numero - b.numero)
        .map((g) => ({
          id: g.id, numero: g.numero, geste: g.geste, niveau: g.niveau, repetitions: g.repetitions,
          maitrise: g.maitrise, encadreur: g.encadreur, commentaires: g.commentaires,
        })),
    })),
  };
}
