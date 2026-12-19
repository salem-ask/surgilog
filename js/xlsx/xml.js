// Petit lecteur XML maison (DOMParser n'existe pas dans Node, où tournent les tests).
// Il suffit pour les fichiers d'un classeur : éléments, attributs, texte, entités, CDATA.
// Il ne lit jamais de définition externe (DOCTYPE refusé s'il en contient) : aucun risque d'entité piégée.
// Module sans dépendance au navigateur (testé dans Node).

export class ErreurXml extends Error {}

const ENTITES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** Remplace les entités (&amp; &lt; &#233; &#xE9;…) par leurs caractères. */
export function decoderEntites(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (tout, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : tout;
    }
    return ENTITES[e] ?? tout;
  });
}

/** Échappe un texte pour l'écrire dans du XML (contenu ou valeur d'attribut). */
export function echapperXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Nom sans préfixe d'espace de noms : « x:row » → « row ». */
export function nomLocal(nom) {
  const i = nom.indexOf(':');
  return i < 0 ? nom : nom.slice(i + 1);
}

const RE_ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function lireAttributs(s) {
  const attrs = {};
  RE_ATTR.lastIndex = 0;
  let m;
  while ((m = RE_ATTR.exec(s))) attrs[m[1]] = decoderEntites(m[2] ?? m[3]);
  return attrs;
}

/** Position du « > » qui ferme la balise ouverte en i, en sautant les valeurs entre guillemets. */
function finDeBalise(texte, i) {
  let guillemet = null;
  for (let j = i; j < texte.length; j++) {
    const c = texte[j];
    if (guillemet) {
      if (c === guillemet) guillemet = null;
    } else if (c === '"' || c === "'") guillemet = c;
    else if (c === '>') return j;
  }
  return -1;
}

/**
 * Lit un document XML et renvoie son élément racine :
 * { nom, local, attrs, enfants: [élément | texte] }.
 */
export function lireXml(texte) {
  if (texte.charCodeAt(0) === 0xfeff) texte = texte.slice(1);
  const racine = { nom: '#document', local: '#document', attrs: {}, enfants: [] };
  const pile = [racine];
  let pos = 0;
  const n = texte.length;
  while (pos < n) {
    const lt = texte.indexOf('<', pos);
    if (lt < 0) {
      ajouterTexte(pile, texte.slice(pos));
      break;
    }
    if (lt > pos) ajouterTexte(pile, texte.slice(pos, lt));
    if (texte.startsWith('<?', lt)) {
      const f = texte.indexOf('?>', lt + 2);
      if (f < 0) throw new ErreurXml('Instruction non terminée.');
      pos = f + 2;
    } else if (texte.startsWith('<!--', lt)) {
      const f = texte.indexOf('-->', lt + 4);
      if (f < 0) throw new ErreurXml('Commentaire non terminé.');
      pos = f + 3;
    } else if (texte.startsWith('<![CDATA[', lt)) {
      const f = texte.indexOf(']]>', lt + 9);
      if (f < 0) throw new ErreurXml('Section CDATA non terminée.');
      pile[pile.length - 1].enfants.push(texte.slice(lt + 9, f));
      pos = f + 3;
    } else if (texte.startsWith('<!', lt)) {
      const f = texte.indexOf('>', lt + 2);
      if (f < 0) throw new ErreurXml('Déclaration non terminée.');
      if (texte.slice(lt, f).includes('[')) throw new ErreurXml('Définition de document non acceptée.');
      pos = f + 1;
    } else if (texte[lt + 1] === '/') {
      const f = texte.indexOf('>', lt + 2);
      if (f < 0) throw new ErreurXml('Balise fermante non terminée.');
      const nom = texte.slice(lt + 2, f).trim();
      const courant = pile.pop();
      if (!courant || courant === racine || courant.nom !== nom) throw new ErreurXml(`Balise « ${nom} » mal fermée.`);
      pos = f + 1;
    } else {
      const f = finDeBalise(texte, lt + 1);
      if (f < 0) throw new ErreurXml('Balise non terminée.');
      const autoFermee = texte[f - 1] === '/';
      const interieur = texte.slice(lt + 1, autoFermee ? f - 1 : f);
      const m = /^[^\s/>]+/.exec(interieur);
      if (!m) throw new ErreurXml('Balise sans nom.');
      const el = { nom: m[0], local: nomLocal(m[0]), attrs: lireAttributs(interieur.slice(m[0].length)), enfants: [] };
      pile[pile.length - 1].enfants.push(el);
      if (!autoFermee) pile.push(el);
      pos = f + 1;
    }
  }
  if (pile.length !== 1) throw new ErreurXml(`Balise « ${pile[pile.length - 1].nom} » non fermée.`);
  const el = racine.enfants.find((e) => typeof e !== 'string');
  if (!el) throw new ErreurXml('Document vide.');
  return el;
}

function ajouterTexte(pile, brut) {
  if (pile.length === 1) return; // texte hors de l'élément racine : ignoré
  pile[pile.length - 1].enfants.push(decoderEntites(brut));
}

// ------------------------------------------------------------ parcours

/** Enfants éléments d'un nom local donné (ou tous si nom absent). */
export function enfants(el, nom) {
  return el.enfants.filter((e) => typeof e !== 'string' && (!nom || e.local === nom));
}

export function premier(el, nom) {
  if (!el) return null;
  for (const e of el.enfants) if (typeof e !== 'string' && e.local === nom) return e;
  return null;
}

/** Texte direct d'un élément (sans ses descendants). */
export function texteDirect(el) {
  if (!el) return '';
  let s = '';
  for (const e of el.enfants) if (typeof e === 'string') s += e;
  return s;
}
