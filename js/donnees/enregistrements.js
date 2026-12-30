// Fabrication des enregistrements et du jeu de données vide.
// Un « jeu de données » est la forme commune à la base, aux sauvegardes JSON et à l'import :
// { operations, interventions, gestes, listes, fiches, notes, evaluations, stages, finances : tableaux,
//   reglages : { dateDebut, nomInterne, modifieLe }, compteurs : { INT, GES, FIC, NOT, EVA, STG, FIN } }

import { NUMEROS, DATE_DEBUT_DEFAUT, CHAMPS, NOMS_LISTES } from './modele.js';
import { elementsParDefaut } from './listes-defaut.js';
import { uuid, horodatage } from '../outils/uuid.js';

/** Tables de données, dans l'ordre où elles sont écrites et sauvegardées. */
export const TABLES = Object.freeze(['operations', 'interventions', 'gestes', 'listes', 'fiches', 'notes', 'evaluations', 'stages', 'finances']);

/** Nouvel enregistrement avec ses champs techniques (identifiant, dates, suppression douce). */
export function nouvelEnregistrement(champs, maintenant = horodatage()) {
  return { id: uuid(), ...champs, creeLe: maintenant, modifieLe: maintenant, supprimeLe: null };
}

export function compteursVides() {
  return Object.fromEntries(Object.keys(NUMEROS).map((t) => [t, 0]));
}

export function reglagesParDefaut(maintenant = horodatage()) {
  return { dateDebut: DATE_DEBUT_DEFAUT, nomInterne: null, modifieLe: maintenant };
}

/** Éléments de listes par défaut, prêts à être enregistrés. */
export function listesParDefaut(maintenant = horodatage()) {
  const defaut = elementsParDefaut();
  const elements = [];
  for (const liste of NOMS_LISTES) {
    defaut[liste].forEach((el, ordre) => {
      elements.push(nouvelEnregistrement(elementListe(liste, el, ordre), maintenant));
    });
  }
  return elements;
}

/** Champs d'un élément de liste, avec null pour les attributs absents. */
export function elementListe(liste, el, ordre) {
  return {
    liste,
    valeur: el.valeur,
    ordre,
    specialite: el.specialite ?? null,
    objectif: el.objectif ?? null,
    categorie: el.categorie ?? null,
    commune: el.commune ?? null,
  };
}

/** Jeu de données vide, avec les listes par défaut. */
export function jeuVide(maintenant = horodatage()) {
  const jeu = Object.fromEntries(TABLES.map((t) => [t, []]));
  jeu.listes = listesParDefaut(maintenant);
  jeu.reglages = reglagesParDefaut(maintenant);
  jeu.compteurs = compteursVides();
  return jeu;
}

/** Plus grand numéro utilisé dans une table, pour ne jamais réattribuer un numéro. */
export function plusGrandNumero(enregistrements) {
  let max = 0;
  for (const r of enregistrements) if (Number.isInteger(r.numero) && r.numero > max) max = r.numero;
  return max;
}

const TABLE_DU_TYPE = {
  INT: 'interventions', GES: 'gestes', FIC: 'fiches', NOT: 'notes', EVA: 'evaluations', STG: 'stages', FIN: 'finances',
};

/** Compteurs = maximum entre les compteurs connus et les numéros présents dans le jeu. */
export function compteursAJour(jeu, compteursConnus = compteursVides()) {
  const c = { ...compteursVides(), ...compteursConnus };
  for (const [type, table] of Object.entries(TABLE_DU_TYPE)) {
    c[type] = Math.max(c[type] || 0, plusGrandNumero(jeu[table] || []));
  }
  return c;
}

/** Pour chaque type de numéro, le plus haut des deux compteurs : un compteur ne recule jamais. */
export function compteursMax(a = {}, b = {}) {
  const c = compteursVides();
  for (const k of Object.keys(c)) c[k] = Math.max(a[k] || 0, b[k] || 0);
  return c;
}

/** Contenu métier d'un enregistrement (sans les champs techniques), pour comparer deux versions. */
export function contenu(table, r) {
  const res = {};
  for (const champ of CHAMPS[table]) res[champ] = r[champ] ?? null;
  return res;
}

export function memeContenu(table, a, b) {
  return JSON.stringify(contenu(table, a)) === JSON.stringify(contenu(table, b));
}

/**
 * Ce qu'un fichier plus ancien (classeur ou sauvegarde) ne contient pas : `tables` (ex. ['finances'])
 * et `listes` (ex. ['categoriesDepenses']). Pour « Remplacer tout » ou une restauration, l'app garde
 * alors ce qu'elle a : rien n'est perdu parce que le fichier date d'avant ces données.
 * `communes` (version 1.7) : le fichier n'a pas la commune des établissements ; un établissement de
 * même nom garde celle de l'app.
 */
export function garderAbsents(actuel, jeu, { tables = [], listes = [], communes = false } = {}) {
  const res = { ...jeu };
  for (const t of tables) res[t] = [...(actuel[t] || [])];
  if (listes.length) {
    const gardees = new Set(listes);
    res.listes = [
      ...(jeu.listes || []).filter((e) => !gardees.has(e.liste)),
      ...(actuel.listes || []).filter((e) => gardees.has(e.liste)),
    ];
  }
  if (communes) {
    const connues = new Map();
    for (const e of actuel.listes || []) {
      if (e.liste === 'etablissements' && !e.supprimeLe && e.commune && !connues.has(e.valeur)) connues.set(e.valeur, e.commune);
    }
    res.listes = (res.listes || []).map((e) => (e.liste === 'etablissements' && !e.commune && connues.has(e.valeur)
      ? { ...e, commune: connues.get(e.valeur) }
      : e));
  }
  return res;
}
