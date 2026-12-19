// Outils sur le texte : normalisation pour la recherche, nettoyage des saisies.

/** Minuscules sans accents : « Cœlioscopie » → « coelioscopie ». */
export function normaliser(texte) {
  return String(texte ?? '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Vrai si tous les mots de la recherche se trouvent dans le texte (dans n'importe quel ordre). */
export function correspond(texte, recherche) {
  const r = normaliser(recherche);
  if (!r) return true;
  const t = normaliser(texte);
  return r.split(' ').every((mot) => t.includes(mot));
}

/**
 * Nettoie une saisie : espaces superflus en début et fin, retours à la ligne normalisés.
 * Renvoie null pour un texte vide, pour ne stocker qu'une seule forme de « vide ».
 */
export function nettoyer(valeur) {
  if (valeur === null || valeur === undefined) return null;
  const t = String(valeur).replace(/\r\n?/g, '\n').trim();
  return t === '' ? null : t;
}

/** Comparaison alphabétique française, sans tenir compte des accents ni de la casse. */
export function comparerFr(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), 'fr', { sensitivity: 'base' });
}
