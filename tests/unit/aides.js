// Outils communs aux tests : fabrication rapide de données fictives (marquées TEST).

import { jeuVide } from '../../js/donnees/enregistrements.js';
import { normaliserBrouillon, preparerEnregistrement } from '../../js/donnees/operations.js';

/** État en mémoire minimal, comme celui du dépôt, à partir d'un jeu de données. */
export function etatDepuisJeu(jeu) {
  const etat = {};
  for (const t of ['operations', 'interventions', 'gestes', 'listes', 'fiches', 'notes', 'evaluations', 'stages']) {
    etat[t] = new Map((jeu[t] || []).map((r) => [r.id, r]));
  }
  etat.reglages = { ...jeu.reglages };
  etat.compteurs = { ...jeu.compteurs };
  return etat;
}

/** Applique un lot de modifications à l'état (comme depot.ecrire). */
export function appliquer(etat, modifs) {
  for (const t of ['operations', 'interventions', 'gestes']) {
    for (const r of modifs[t] || []) etat[t].set(r.id, r);
  }
  if (modifs.compteurs) etat.compteurs = { ...modifs.compteurs };
}

export function etatVide() {
  return etatDepuisJeu(jeuVide('2026-01-01T00:00:00.000Z'));
}

/** Enregistre une opération dans l'état et renvoie le résultat de la préparation. */
export function saisir(etat, brouillon, maintenant = '2026-12-01T10:00:00.000Z') {
  const b = normaliserBrouillon({
    etablissement: 'TEST Hôpital A', service: 'TEST Service 1', encadreur: 'TEST Dr Encadreur', ...brouillon,
  });
  const res = preparerEnregistrement(b, etat, maintenant);
  appliquer(etat, res);
  return res;
}
