// Dépôt des données : garde en mémoire tout le carnet (quelques Mo au plus) et écrit
// chaque modification dans IndexedDB, en une seule transaction, avant de mettre l'écran à jour.

import { ouvrirBase, transaction, requete } from './db.js';
import { TABLES, compteursVides, reglagesParDefaut, compteursAJour, compteursMax } from './enregistrements.js';
import { horodatage } from '../outils/uuid.js';

export const etat = {
  pret: false,
  operations: new Map(),
  interventions: new Map(),
  gestes: new Map(),
  listes: new Map(),
  fiches: new Map(),
  notes: new Map(),
  evaluations: new Map(),
  stages: new Map(),
  finances: new Map(),
  reglages: reglagesParDefaut(),
  compteurs: compteursVides(),
  meta: {},
};

let base = null;
const abonnes = new Set();

/** Augmente à chaque modification : permet aux écrans de savoir si leurs calculs sont à refaire. */
export let versionEtat = 0;

/** Appelle fn après chaque modification des données. Renvoie une fonction de désabonnement. */
export function surChangement(fn) {
  abonnes.add(fn);
  return () => abonnes.delete(fn);
}

function prevenir() {
  versionEtat += 1;
  for (const fn of abonnes) {
    try { fn(); } catch (e) { console.error(e); }
  }
}

export async function demarrer() {
  base = await ouvrirBase();
  await recharger();
  etat.pret = true;
}

/** Relit toute la base en mémoire. */
export async function recharger() {
  const tables = [...TABLES, 'meta'];
  const contenus = await transaction(base, tables, 'readonly', (tx) =>
    Promise.all(tables.map((t) => requete(tx.objectStore(t).getAll()))));
  TABLES.forEach((t, i) => {
    etat[t] = new Map(contenus[i].map((r) => [r.id, r]));
  });
  etat.meta = Object.fromEntries(contenus[tables.length - 1].map((m) => [m.cle, m]));
  etat.reglages = sansCle(etat.meta.reglages) || reglagesParDefaut();
  etat.compteurs = { ...compteursVides(), ...sansCle(etat.meta.compteurs) };
}

function sansCle(m) {
  if (!m) return null;
  const { cle, ...reste } = m;
  return reste;
}

/**
 * Écrit un lot de modifications en une seule transaction :
 * modifs = { operations: [..], interventions: [..], …, meta: [{ cle, … }] }.
 * Après l'écriture, la mémoire est mise à jour et les écrans sont prévenus.
 */
export async function ecrire(modifs) {
  const tables = Object.keys(modifs).filter((t) => modifs[t] && modifs[t].length);
  if (!tables.length) return;
  await transaction(base, tables, 'readwrite', (tx) => {
    for (const t of tables) {
      const store = tx.objectStore(t);
      for (const r of modifs[t]) store.put(r);
    }
  });
  for (const t of tables) {
    if (t === 'meta') {
      for (const m of modifs.meta) etat.meta[m.cle] = m;
      if (etat.meta.reglages) etat.reglages = sansCle(etat.meta.reglages);
      if (etat.meta.compteurs) etat.compteurs = { ...compteursVides(), ...sansCle(etat.meta.compteurs) };
    } else {
      for (const r of modifs[t]) etat[t].set(r.id, r);
    }
  }
  prevenir();
}

/** Lot pour enregistrer les compteurs de numéros. */
export function metaCompteurs(compteurs) {
  return { cle: 'compteurs', ...compteurs };
}

export function metaReglages(reglages) {
  return { cle: 'reglages', ...reglages, modifieLe: horodatage() };
}

/** Valeur d'une information technique (dernière sauvegarde, dernière saisie…). */
export function lireMeta(cle) {
  return etat.meta[cle] ? sansCle(etat.meta[cle]) : null;
}

export function ecrireMeta(cle, valeur) {
  return ecrire({ meta: [{ cle, ...valeur }] });
}

/**
 * Remplace toutes les données par un jeu complet (import « Remplacer » ou restauration).
 * Les compteurs ne reculent jamais : un numéro déjà attribué n'est jamais réutilisé.
 */
export async function remplacerTout(jeu) {
  const compteurs = compteursAJour(jeu, compteursMax(etat.compteurs, jeu.compteurs));
  const tables = [...TABLES, 'meta'];
  await transaction(base, tables, 'readwrite', (tx) => {
    for (const t of TABLES) {
      const store = tx.objectStore(t);
      store.clear();
      for (const r of jeu[t] || []) store.put(r);
    }
    const meta = tx.objectStore('meta');
    meta.put({ cle: 'reglages', ...jeu.reglages });
    meta.put({ cle: 'compteurs', ...compteurs });
  });
  await recharger();
  prevenir();
}

/** Copie du jeu de données complet (pour la sauvegarde et l'export). */
export function jeuActuel() {
  const jeu = {};
  for (const t of TABLES) jeu[t] = [...etat[t].values()];
  jeu.reglages = { ...etat.reglages };
  jeu.compteurs = { ...etat.compteurs };
  return jeu;
}
