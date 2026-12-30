// Gestion des listes des Réglages : ajout, modification, renommage, retrait, ordre.
// Fonctions pures : elles préparent les enregistrements à écrire, le dépôt les écrit.

import { LISTES, SORTE_RECU } from './modele.js';
import { nouvelEnregistrement, elementListe } from './enregistrements.js';
import { actif } from '../calculs/calculs.js';
import { normaliser } from '../calculs/texte.js';
import { horodatage } from '../outils/uuid.js';

const valeurs = (c) => (c instanceof Map ? [...c.values()] : [...(c || [])]);

// Les deux listes de catégories des finances remplissent le même champ : chacune ne concerne que ses lignes.
const estRecu = (r) => r.sorte === SORTE_RECU;
const estDepense = (r) => r.sorte !== SORTE_RECU;
const estIntervention = (r) => r.liste === 'interventions';

/**
 * Champs des autres enregistrements qui contiennent une valeur de chaque liste :
 * [table, champ, filtre facultatif (seuls les enregistrements pour lesquels il est vrai comptent)].
 * Un champ peut être un tableau de valeurs (centres choisis d'une ligne d'argent, version 1.7).
 */
export const UTILISATIONS = Object.freeze({
  etablissements: [['operations', 'etablissement'], ['stages', 'etablissement'], ['finances', 'centres']],
  services: [['operations', 'service'], ['stages', 'service']],
  encadreurs: [['operations', 'encadreur'], ['gestes', 'encadreur'], ['evaluations', 'encadreur'], ['stages', 'encadreur'],
    ['finances', 'personne']],
  specialites: [['listes', 'specialite', estIntervention], ['notes', 'specialite'], ['stages', 'specialite']],
  interventions: [['interventions', 'nom'], ['fiches', 'intervention']],
  gestes: [['gestes', 'geste']],
  competences: [['evaluations', 'competence']],
  typesIntervention: [['operations', 'typeIntervention']],
  urgences: [['operations', 'urgence']],
  maitrises: [['gestes', 'maitrise']],
  anesthesies: [['operations', 'anesthesie']],
  statutsNotes: [['notes', 'statut']],
  categoriesDepenses: [['finances', 'categorie', estDepense]],
  categoriesRecus: [['finances', 'categorie', estRecu]],
});

/** Éléments actifs d'une liste, dans l'ordre. */
export function elementsDe(etat, liste) {
  return valeurs(etat.listes).filter((e) => actif(e) && e.liste === liste).sort((a, b) => a.ordre - b.ordre);
}

/** Élément existant de même valeur (sans tenir compte des majuscules ni des accents). */
export function trouverElement(etat, liste, valeur) {
  const n = normaliser(valeur);
  return elementsDe(etat, liste).find((e) => normaliser(e.valeur) === n) || null;
}

/** Vérifie qu'une valeur peut être ajoutée ou renommée. Renvoie un message d'erreur ou null. */
export function verifierValeur(etat, liste, valeur, saufId = null) {
  const v = String(valeur ?? '').trim();
  if (!v) return 'Le nom ne peut pas être vide.';
  if (v.length > 200) return 'Le nom est trop long (200 caractères au plus).';
  const existant = trouverElement(etat, liste, v);
  if (existant && existant.id !== saufId) return `« ${existant.valeur} » est déjà dans la liste.`;
  const def = LISTES[liste];
  if (!saufId && elementsDe(etat, liste).length >= def.capacite) {
    return `La liste « ${def.titre} » est pleine (${def.capacite} éléments au plus, comme dans le classeur).`;
  }
  return null;
}

/** Prépare l'ajout d'un élément en fin de liste. */
export function preparerAjout(etat, liste, champs, maintenant = horodatage()) {
  const elements = elementsDe(etat, liste);
  const ordre = elements.length ? Math.max(...elements.map((e) => e.ordre)) + 1 : 0;
  return nouvelEnregistrement(elementListe(liste, { ...champs, valeur: String(champs.valeur).trim() }, ordre), maintenant);
}

/** Vrai si le champ contient la valeur (champ simple, ou tableau de valeurs). */
const utilise = (v, valeur) => (Array.isArray(v) ? v.includes(valeur) : v === valeur);

/** Nombre d'enregistrements qui utilisent une valeur. */
export function compterUtilisations(etat, liste, valeur) {
  let n = 0;
  for (const [table, champ, filtre] of UTILISATIONS[liste] || []) {
    for (const r of valeurs(etat[table])) {
      if (!actif(r)) continue;
      if (filtre && !filtre(r)) continue;
      if (utilise(r[champ], valeur)) n += 1;
    }
  }
  return n;
}

/**
 * Prépare la modification d'un élément (nom, spécialité, objectif, catégorie, commune).
 * Si le nom change, les enregistrements qui l'utilisent sont mis à jour aussi.
 * Renvoie { listes: [...], operations: [...], ... } prêt pour depot.ecrire.
 */
export function preparerModification(etat, element, champs, maintenant = horodatage()) {
  const modifs = { listes: [] };
  const nouveau = { ...element, ...champs, valeur: String(champs.valeur ?? element.valeur).trim(), modifieLe: maintenant };
  modifs.listes.push(nouveau);
  if (nouveau.valeur !== element.valeur) {
    for (const [table, champ, filtre] of UTILISATIONS[element.liste] || []) {
      for (const r of valeurs(etat[table])) {
        if (!actif(r) || !utilise(r[champ], element.valeur)) continue;
        if (filtre && !filtre(r)) continue;
        if (!modifs[table]) modifs[table] = [];
        const deja = modifs[table].find((x) => x.id === r.id);
        const base = deja || r;
        const v = Array.isArray(base[champ])
          ? base[champ].map((x) => (x === element.valeur ? nouveau.valeur : x))
          : nouveau.valeur;
        const maj = { ...base, [champ]: v, modifieLe: maintenant };
        if (deja) modifs[table][modifs[table].indexOf(deja)] = maj;
        else modifs[table].push(maj);
      }
    }
  }
  return modifs;
}

/** Retrait (suppression douce) d'un élément. Les enregistrements gardent leur texte. */
export function preparerRetrait(element, maintenant = horodatage()) {
  return { listes: [{ ...element, supprimeLe: maintenant, modifieLe: maintenant }] };
}

/** Échange la place d'un élément avec son voisin (sens : -1 vers le haut, +1 vers le bas). */
export function preparerDeplacement(etat, element, sens, maintenant = horodatage()) {
  const elements = elementsDe(etat, element.liste);
  const i = elements.findIndex((e) => e.id === element.id);
  const j = i + sens;
  if (i < 0 || j < 0 || j >= elements.length) return { listes: [] };
  const ordonnes = [...elements];
  [ordonnes[i], ordonnes[j]] = [ordonnes[j], ordonnes[i]];
  // On renumérote toute la liste pour garder un ordre propre (0, 1, 2…).
  const listes = [];
  ordonnes.forEach((e, ordre) => {
    if (e.ordre !== ordre) listes.push({ ...e, ordre, modifieLe: maintenant });
  });
  return { listes };
}
