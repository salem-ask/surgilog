// Lecture d'un classeur .xlsx : onglets, textes partagés, valeurs des cellules.
// On lit les VALEURS (le résultat en cache), jamais les formules : l'export de Google
// enveloppe ses formules dans __xludf.DUMMYFUNCTION, mais garde le résultat dans <v>.
// Module sans dépendance au navigateur (testé dans Node).

import { lireZip, extraireTexte, ErreurZip } from './zip.js';
import { lireXml, enfants, premier, texteDirect, ErreurXml } from './xml.js';

export class ErreurClasseur extends Error {}

/** « AB12 » → { colonne: 'AB', ligne: 12 } */
export function decouperReference(ref) {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref || '');
  return m ? { colonne: m[1], ligne: Number(m[2]) } : null;
}

/** 'A' → 1, 'AB' → 28 */
export function numeroColonne(lettres) {
  let n = 0;
  for (const c of lettres) n = n * 26 + (c.charCodeAt(0) - 64);
  return n;
}

/** 1 → 'A', 28 → 'AB' */
export function lettreColonne(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Chemin d'un fichier de l'archive à partir de la cible d'une relation. */
function resoudreChemin(base, cible) {
  if (cible.startsWith('/')) return cible.slice(1);
  const parties = base.split('/').slice(0, -1);
  for (const p of cible.split('/')) {
    if (p === '..') parties.pop();
    else if (p && p !== '.') parties.push(p);
  }
  return parties.join('/');
}

/** Texte d'un <si> ou d'un <is> : les <t> directs et ceux des morceaux <r>, sans la phonétique <rPh>. */
function texteRiche(el) {
  let s = '';
  for (const e of el.enfants) {
    if (typeof e === 'string') continue;
    if (e.local === 't') s += texteDirect(e);
    else if (e.local === 'r') s += texteDirect(premier(e, 't'));
  }
  return s;
}

/**
 * Ouvre un classeur. Renvoie { onglets: [nom], date1904, lireOnglet(nom), entrees, cheminOnglet(nom) }.
 * entrees = contenu de l'archive (lireZip) ; cheminOnglet = fichier XML de l'onglet dans l'archive.
 * lireOnglet renvoie { cellules: Map('B2' → valeur), lignes: Map(n → Map(colonne → valeur)), derniereLigne }.
 * Une valeur est un nombre, un texte, un booléen ou { erreur: '#N/A' }.
 */
export async function ouvrirClasseur(octets) {
  let entrees;
  try {
    entrees = lireZip(octets);
  } catch (e) {
    if (e instanceof ErreurZip) throw new ErreurClasseur(e.message);
    throw e;
  }
  const parNom = new Map(entrees.map((e) => [e.nom, e]));
  const lire = async (chemin) => {
    const e = parNom.get(chemin);
    if (!e) return null;
    try {
      return lireXml(await extraireTexte(e));
    } catch (err) {
      if (err instanceof ErreurXml || err instanceof ErreurZip) throw new ErreurClasseur(`Le fichier « ${chemin} » du classeur est illisible.`);
      throw err;
    }
  };

  // Le classeur principal est désigné par _rels/.rels (en général xl/workbook.xml).
  let cheminClasseur = 'xl/workbook.xml';
  const relsRacine = await lire('_rels/.rels');
  if (relsRacine) {
    const r = enfants(relsRacine, 'Relationship').find((x) => /\/officeDocument$/.test(x.attrs.Type || ''));
    if (r && r.attrs.Target) cheminClasseur = resoudreChemin('', r.attrs.Target);
  }
  const classeur = await lire(cheminClasseur);
  if (!classeur || classeur.local !== 'workbook') throw new ErreurClasseur('Ce fichier n’est pas un classeur Excel (.xlsx).');
  const pr = premier(classeur, 'workbookPr');
  const date1904 = !!pr && ['1', 'true'].includes(String(pr.attrs.date1904 || '').toLowerCase());

  const cheminRels = resoudreChemin(cheminClasseur, `_rels/${cheminClasseur.split('/').pop()}.rels`);
  const rels = await lire(cheminRels);
  const cibles = new Map();
  let cheminTextes = null;
  for (const r of rels ? enfants(rels, 'Relationship') : []) {
    const chemin = resoudreChemin(cheminClasseur, r.attrs.Target || '');
    cibles.set(r.attrs.Id, chemin);
    if (/\/sharedStrings$/.test(r.attrs.Type || '')) cheminTextes = chemin;
  }

  const onglets = [];
  for (const s of enfants(premier(classeur, 'sheets') || { enfants: [] }, 'sheet')) {
    const rid = Object.entries(s.attrs).find(([k]) => k === 'r:id' || k.endsWith(':id'))?.[1];
    onglets.push({ nom: s.attrs.name, chemin: cibles.get(rid) || null });
  }

  const textes = [];
  const sst = cheminTextes ? await lire(cheminTextes) : null;
  if (sst) for (const si of enfants(sst, 'si')) textes.push(texteRiche(si));

  async function lireOnglet(nom) {
    const o = onglets.find((x) => x.nom === nom);
    if (!o || !o.chemin) return null;
    const feuille = await lire(o.chemin);
    if (!feuille) throw new ErreurClasseur(`L’onglet « ${nom} » est introuvable dans l’archive.`);
    return lireCellules(feuille, textes);
  }

  const cheminOnglet = (nom) => onglets.find((x) => x.nom === nom)?.chemin || null;
  return { onglets: onglets.map((o) => o.nom), date1904, lireOnglet, entrees, cheminOnglet };
}

function lireCellules(feuille, textes) {
  const cellules = new Map();
  const lignes = new Map();
  let derniereLigne = 0;
  const donnees = premier(feuille, 'sheetData');
  let numLigne = 0;
  for (const row of donnees ? enfants(donnees, 'row') : []) {
    numLigne = row.attrs.r ? Number(row.attrs.r) : numLigne + 1;
    let numCol = 0;
    for (const c of enfants(row, 'c')) {
      const ref = decouperReference(c.attrs.r);
      numCol = ref ? numeroColonne(ref.colonne) : numCol + 1;
      const v = valeurCellule(c, textes);
      if (v === null) continue;
      const col = ref ? ref.colonne : lettreColonne(numCol);
      cellules.set(col + numLigne, v);
      if (!lignes.has(numLigne)) lignes.set(numLigne, new Map());
      lignes.get(numLigne).set(col, v);
      if (numLigne > derniereLigne) derniereLigne = numLigne;
    }
  }
  return { cellules, lignes, derniereLigne };
}

function valeurCellule(c, textes) {
  const t = c.attrs.t || 'n';
  if (t === 'inlineStr') {
    const is = premier(c, 'is');
    return is ? texteRiche(is) : null;
  }
  const v = premier(c, 'v');
  if (!v) return null;
  const brut = texteDirect(v);
  switch (t) {
    case 's': {
      const i = Number(brut);
      return Number.isInteger(i) && i >= 0 && i < textes.length ? textes[i] : null;
    }
    case 'str': return brut;
    case 'b': return brut === '1' || brut === 'true';
    case 'e': return { erreur: brut };
    case 'd': return brut;
    default: {
      if (brut.trim() === '') return null;
      const n = Number(brut);
      return Number.isFinite(n) ? n : brut;
    }
  }
}
