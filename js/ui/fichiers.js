// Fichiers : téléchargement d'un fichier produit par l'app, choix d'un fichier sur l'appareil.
// Rien n'est envoyé sur internet : le fichier est fabriqué et enregistré sur l'appareil.

import { h } from './dom.js';

/** Enregistre un fichier sur l'appareil (dossier « Téléchargements » sur Android). */
export function telecharger(nom, donnees, type = 'application/octet-stream') {
  const blob = donnees instanceof Blob ? donnees : new Blob([donnees], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nom, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  // Laisse au navigateur le temps de lire le fichier avant de libérer la mémoire.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Bouton qui ouvre le choix d'un fichier. surChoix(file) est appelé avec le fichier choisi.
 * accept : types acceptés, par exemple '.json,application/json'.
 */
export function boutonFichier({ libelle, accept, surChoix, classe = 'bouton bouton-plein' }) {
  const entree = h('input', { type: 'file', accept, class: 'visuellement-cache', tabIndex: -1, 'aria-hidden': 'true' });
  entree.addEventListener('change', () => {
    const f = entree.files && entree.files[0];
    entree.value = '';
    if (f) surChoix(f);
  });
  const bouton = h('button', { type: 'button', class: classe, onclick: () => entree.click() }, libelle);
  return h('div', { class: 'bouton-fichier' }, bouton, entree);
}
