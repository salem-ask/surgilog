// Construction de l'interface sans innerHTML : tout texte est inséré comme du texte,
// jamais interprété comme du code. C'est ce qui « échappe » tout texte affiché.

const PROPRIETES = new Set(['value', 'checked', 'disabled', 'selected', 'hidden', 'open', 'type', 'name', 'id',
  'className', 'htmlFor', 'placeholder', 'min', 'max', 'step', 'rows', 'multiple', 'required', 'readOnly',
  'autocomplete', 'inputMode', 'enterKeyHint', 'href', 'download', 'tabIndex', 'title', 'lang', 'spellcheck',
  'maxLength', 'accept', 'pattern']);

/**
 * h('button', { class: 'bouton', onclick: fn, 'aria-pressed': 'true' }, 'Texte', autreElement)
 * Les enfants texte sont toujours insérés comme du texte brut.
 */
export function h(tag, props, ...enfants) {
  const el = document.createElement(tag);
  appliquerProps(el, props);
  ajouter(el, enfants);
  return el;
}

function appliquerProps(el, props) {
  if (!props) return;
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'for') el.htmlFor = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (PROPRIETES.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}

export function ajouter(el, enfants) {
  for (const e of [enfants].flat(Infinity)) {
    if (e === null || e === undefined || e === false || e === '') continue;
    el.append(e instanceof Node ? e : document.createTextNode(String(e)));
  }
  return el;
}

/** Vide un élément et y place de nouveaux enfants. */
export function remplacer(el, ...enfants) {
  el.replaceChildren();
  return ajouter(el, enfants);
}

const SVG = 'http://www.w3.org/2000/svg';

/** Élément SVG (graphiques, icônes). */
export function s(tag, attrs, ...enfants) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v !== null && v !== undefined && v !== false) el.setAttribute(k, String(v));
  }
  for (const e of enfants.flat(Infinity)) {
    if (e === null || e === undefined || e === false) continue;
    el.append(e instanceof Node ? e : document.createTextNode(String(e)));
  }
  return el;
}

let compteurId = 0;
/** Identifiant unique pour relier une étiquette à son champ. */
export function idUnique(prefixe = 'c') {
  compteurId += 1;
  return `${prefixe}-${compteurId}`;
}

/** Message lu par les lecteurs d'écran. */
export function annoncer(texte) {
  const zone = document.getElementById('annonces');
  if (!zone) return;
  zone.textContent = '';
  setTimeout(() => { zone.textContent = texte; }, 50);
}

/** Nombre au format français : 1 234 ; 12,5. */
export function nombre(n, decimales = 0) {
  return Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

export function pourcentage(x) {
  return `${Math.round((x || 0) * 100)} %`;
}

/** « 1 intervention », « 2 interventions ». */
export function pluriel(n, singulier, plurielForme = `${singulier}s`) {
  return `${nombre(n)} ${Math.abs(n) > 1 ? plurielForme : singulier}`;
}
