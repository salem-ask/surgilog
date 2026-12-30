// Composants d'interface réutilisables : dialogues, messages, recherche, gros boutons.

import { h, remplacer, idUnique, annoncer } from './dom.js';
import { normaliser, correspond, comparerFr } from '../calculs/texte.js';

// ------------------------------------------------------------ dialogues

/**
 * Ouvre une boîte de dialogue. boutons : [{ libelle, valeur, classe }].
 * Renvoie une promesse tenue avec la valeur du bouton touché (null si fermée par « Échap »).
 * avantValider(valeur) peut renvoyer false pour garder le dialogue ouvert.
 */
export function dialogue({ titre, contenu = [], boutons, avantValider }) {
  return new Promise((resolve) => {
    const idTitre = idUnique('dlg');
    const d = h('dialog', { class: 'dialogue', 'aria-labelledby': idTitre });
    const pied = h('div', { class: 'dialogue-boutons' });
    for (const b of boutons) {
      pied.append(h('button', {
        type: 'button',
        class: `bouton ${b.classe || ''}`,
        onclick: () => {
          if (avantValider && b.valeur !== null && avantValider(b.valeur) === false) return;
          fermer(b.valeur);
        },
      }, b.libelle));
    }
    d.append(h('div', { class: 'dialogue-corps' }, h('h2', { id: idTitre }, titre), contenu), pied);
    let fini = false;
    function fermer(valeur) {
      if (fini) return;
      fini = true;
      d.close();
      d.remove();
      resolve(valeur);
    }
    d.addEventListener('cancel', (e) => { e.preventDefault(); fermer(null); });
    document.body.append(d);
    d.showModal();
    const premierChamp = d.querySelector('input, select, textarea');
    (premierChamp || pied.lastElementChild)?.focus();
  });
}

/** Demande une confirmation. Renvoie true si l'utilisateur confirme. */
export async function confirmer(titre, messages, { ok = 'Confirmer', annuler = 'Annuler', danger = false } = {}) {
  const lignes = [messages].flat().filter(Boolean);
  const contenu = lignes.length > 1
    ? h('ul', {}, lignes.map((m) => h('li', {}, m)))
    : h('p', {}, lignes[0] || '');
  const r = await dialogue({
    titre,
    contenu,
    boutons: [
      { libelle: annuler, valeur: false },
      { libelle: ok, valeur: true, classe: danger ? 'bouton-danger bouton-principal' : 'bouton-principal' },
    ],
  });
  return r === true;
}

/** Simple message d'information avec un bouton « OK ». */
export async function informer(titre, messages) {
  const lignes = [messages].flat().filter(Boolean);
  await dialogue({
    titre,
    contenu: lignes.map((m) => (m instanceof Node ? m : h('p', {}, m))),
    boutons: [{ libelle: 'OK', valeur: true, classe: 'bouton-principal' }],
  });
}

/**
 * Petit formulaire dans un dialogue. champs : [{ nom, etiquette, type: 'texte'|'select', options, valeur, aide, obligatoire }].
 * Un champ texte peut proposer des suggestions (suggestions: [textes], liste du navigateur, rien d'imposé).
 * Renvoie un objet { nom: valeur } ou null si annulé.
 */
export async function formulaire(titre, champs, { ok = 'Enregistrer', intro, autres = [] } = {}) {
  const entrees = {};
  const erreur = h('p', { class: 'message message-erreur', role: 'alert', hidden: true });
  const corps = [];
  if (intro) corps.push(h('p', {}, intro));
  for (const c of champs) {
    const id = idUnique('f');
    let entree;
    if (c.type === 'select') {
      entree = h('select', { id }, h('option', { value: '' }, c.vide || '— Choisir —'),
        (c.options || []).map((o) => h('option', { value: o, selected: o === c.valeur }, o)));
    } else if (c.type === 'nombre') {
      entree = h('input', { id, type: 'number', inputMode: 'numeric', min: c.min ?? 0, step: 1, value: c.valeur ?? '' });
    } else if (c.type === 'date') {
      entree = h('input', { id, type: 'date', value: c.valeur ?? '' });
    } else {
      entree = h('input', { id, type: 'text', value: c.valeur ?? '', autocomplete: 'off' });
    }
    let suggestions = null;
    if (c.suggestions && c.suggestions.length) {
      const idListe = idUnique('sugg');
      entree.setAttribute('list', idListe);
      suggestions = h('datalist', { id: idListe }, c.suggestions.map((v) => h('option', { value: v })));
    }
    entrees[c.nom] = entree;
    corps.push(h('div', { class: 'champ' },
      h('label', { for: id }, c.etiquette, c.obligatoire ? null : h('span', { class: 'facultatif' }, ' (facultatif)')),
      entree,
      suggestions,
      c.aide ? h('p', { class: 'aide' }, c.aide) : null));
  }
  corps.push(erreur);
  const lire = () => Object.fromEntries(Object.entries(entrees).map(([k, e]) => [k, e.value.trim()]));
  const r = await dialogue({
    titre,
    contenu: corps,
    boutons: [...autres, { libelle: 'Annuler', valeur: null }, { libelle: ok, valeur: 'ok', classe: 'bouton-principal' }],
    avantValider: (valeur) => {
      if (valeur !== 'ok') return true;
      const v = lire();
      const manquant = champs.find((c) => c.obligatoire && !v[c.nom]);
      if (manquant) {
        erreur.textContent = `Remplis le champ « ${manquant.etiquette} ».`;
        erreur.hidden = false;
        entrees[manquant.nom].focus();
        return false;
      }
      const msg = champs.map((c) => c.verifier && c.verifier(v[c.nom], v)).find(Boolean);
      if (msg) {
        erreur.textContent = msg;
        erreur.hidden = false;
        return false;
      }
      return true;
    },
  });
  if (r === 'ok') return lire();
  if (r) return { _action: r };
  return null;
}

/** Message bref en bas de l'écran. */
export function toast(texte, duree = 4000) {
  const zone = document.getElementById('toasts');
  if (!zone) return;
  const t = h('div', { class: 'toast', role: 'status' }, texte);
  zone.append(t);
  setTimeout(() => t.remove(), duree);
}

/** Bloc de message (erreur, alerte, info, succès) avec une liste éventuelle. */
export function message(type, titre, lignes = [], ...suite) {
  return h('div', { class: `message message-${type}`, role: type === 'erreur' ? 'alert' : null },
    titre ? h('strong', {}, titre) : null,
    lignes.length > 1 ? h('ul', {}, lignes.map((l) => h('li', {}, l))) : null,
    lignes.length === 1 ? h('p', {}, lignes[0]) : null,
    suite);
}

// ------------------------------------------------------------ recherche avec suggestions

/**
 * Champ de recherche : on tape quelques lettres et on choisit dans la liste.
 * elements() : [{ valeur, sousTexte }] ; recents() : valeurs les plus récentes d'abord.
 * surChoix(valeur | null) ; surAjout(texte) → promesse de la valeur ajoutée (ou null).
 */
export function champRecherche({
  etiquette, facultatif = false, elements, recents = () => [], valeur = null, surChoix,
  surAjout = null, placeholder = 'Tape quelques lettres…', sousTexte = () => null, maxPuces = 6,
}) {
  const id = idUnique('rech');
  const idListe = `${id}-liste`;
  let choisi = valeur || null;
  let options = [];
  let actif = -1;

  const input = h('input', {
    type: 'search', id, autocomplete: 'off', placeholder, enterKeyHint: 'search', spellcheck: false,
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': idListe, 'aria-autocomplete': 'list',
  });
  const liste = h('ul', { id: idListe, role: 'listbox', class: 'suggestions', hidden: true, 'aria-label': etiquette });
  const zoneSaisie = h('div', {}, input, liste);
  const zonePuces = h('div');
  const zoneChoisi = h('div');
  const racine = h('div', { class: 'champ recherche' },
    h('label', { for: id }, etiquette, facultatif ? h('span', { class: 'facultatif' }, ' (facultatif)') : null),
    zoneChoisi, zoneSaisie, zonePuces);

  // Empêche le champ de perdre le focus quand on touche une suggestion.
  liste.addEventListener('mousedown', (e) => e.preventDefault());

  function rendre() {
    if (choisi) {
      zoneSaisie.hidden = true;
      zonePuces.hidden = true;
      const st = sousTexte(choisi);
      remplacer(zoneChoisi, h('div', { class: 'choisi' },
        h('div', {}, h('strong', {}, choisi), st ? h('span', { class: 'sous-texte' }, st) : null),
        h('button', { type: 'button', class: 'bouton-lien', onclick: changer, 'aria-label': `Changer ${etiquette.toLowerCase()} : ${choisi}` }, 'Changer')));
    } else {
      remplacer(zoneChoisi);
      zoneSaisie.hidden = false;
      zonePuces.hidden = false;
      const r = recents().slice(0, maxPuces);
      remplacer(zonePuces, r.length ? [
        h('p', { class: 'puces-titre' }, 'Récentes :'),
        h('div', { class: 'puces' }, r.map((v) => h('button', { type: 'button', class: 'puce', onclick: () => choisir(v) }, v))),
      ] : null);
    }
  }

  function changer() {
    choisi = null;
    rendre();
    surChoix(null);
    input.focus();
  }

  function choisir(v) {
    choisi = v;
    input.value = '';
    fermerListe();
    rendre();
    surChoix(v);
    annoncer(`${etiquette} : ${v}`);
  }

  function fermerListe() {
    liste.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    actif = -1;
  }

  function calculerOptions(q) {
    const rangRecent = new Map(recents().map((v, i) => [v, i]));
    const nq = normaliser(q);
    const trouves = elements().filter((e) => correspond(e.valeur, q));
    trouves.sort((a, b) => {
      const ra = rangRecent.has(a.valeur) ? rangRecent.get(a.valeur) : Infinity;
      const rb = rangRecent.has(b.valeur) ? rangRecent.get(b.valeur) : Infinity;
      if (ra !== rb) return ra - rb;
      const da = normaliser(a.valeur).startsWith(nq) ? 0 : 1;
      const db = normaliser(b.valeur).startsWith(nq) ? 0 : 1;
      return da - db || comparerFr(a.valeur, b.valeur);
    });
    const res = trouves.slice(0, 8).map((e) => ({ ...e, type: 'choix' }));
    const exact = elements().some((e) => normaliser(e.valeur) === nq);
    if (surAjout && !exact && q.trim()) res.push({ type: 'ajout', valeur: q.trim() });
    return res;
  }

  function afficherOptions() {
    const q = input.value;
    if (!q.trim()) { fermerListe(); return; }
    options = calculerOptions(q);
    actif = options.length ? 0 : -1;
    remplacer(liste, options.length ? options.map((o, i) => h('li', {
      id: `${id}-o${i}`,
      role: 'option',
      'aria-selected': String(i === actif),
      onclick: () => valider(o),
    }, o.type === 'ajout'
      ? h('span', { class: 'ajout' }, `＋ Ajouter « ${o.valeur} » à la liste`)
      : [h('span', {}, o.valeur), o.sousTexte ? h('span', { class: 'sous-texte' }, o.sousTexte) : null]))
      : h('li', { role: 'option', 'aria-disabled': 'true', class: 'sous-texte' }, 'Aucun résultat.'));
    liste.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    majActif();
  }

  function majActif() {
    [...liste.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === actif)));
    if (actif >= 0 && liste.children[actif]) {
      input.setAttribute('aria-activedescendant', liste.children[actif].id);
      liste.children[actif].scrollIntoView({ block: 'nearest' });
    }
  }

  async function valider(o) {
    if (!o) return;
    if (o.type === 'ajout') {
      fermerListe();
      const ajoutee = await surAjout(o.valeur);
      if (ajoutee) choisir(ajoutee);
      else input.focus();
    } else {
      choisir(o.valeur);
    }
  }

  input.addEventListener('input', afficherOptions);
  input.addEventListener('focus', () => { if (input.value.trim()) afficherOptions(); });
  input.addEventListener('blur', () => setTimeout(fermerListe, 150));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && options.length) { e.preventDefault(); actif = Math.min(actif + 1, options.length - 1); majActif(); }
    else if (e.key === 'ArrowUp' && options.length) { e.preventDefault(); actif = Math.max(actif - 1, 0); majActif(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!liste.hidden && actif >= 0) valider(options[actif]); }
    else if (e.key === 'Escape') fermerListe();
  });

  rendre();
  return {
    element: racine,
    valeur: () => choisi,
    definir(v) { choisi = v || null; input.value = ''; rendre(); },
    focus() { (choisi ? zoneChoisi.querySelector('button') : input)?.focus(); },
    actualiser: rendre,
  };
}

// ------------------------------------------------------------ gros boutons de choix

/** Gros boutons pour les niveaux de participation (un seul choix possible). */
export function boutonsNiveaux({ etiquette, niveaux, valeur = null, surChoix }) {
  let courant = valeur;
  const idEt = idUnique('niv');
  const groupe = h('div', { class: 'niveaux', role: 'group', 'aria-labelledby': idEt });
  const boutons = niveaux.map((n, i) => h('button', {
    type: 'button',
    class: 'niveau',
    dataset: { n: String(i + 1) },
    'aria-pressed': String(n === courant),
    onclick: () => { courant = n; maj(); surChoix(n); },
  }, h('span', {}, n), h('span', { class: 'coche', 'aria-hidden': 'true' })));
  function maj() {
    boutons.forEach((b, i) => {
      const oui = niveaux[i] === courant;
      b.setAttribute('aria-pressed', String(oui));
      b.querySelector('.coche').textContent = oui ? '✓' : '';
    });
  }
  groupe.append(...boutons);
  maj();
  return {
    element: h('div', { class: 'champ' }, h('span', { class: 'etiquette', id: idEt }, etiquette), groupe),
    valeur: () => courant,
    definir(v) { courant = v; maj(); },
  };
}

/** Boutons côte à côte (ex. Programmée / Urgence). Toucher le bouton choisi le désélectionne. */
export function segment({ etiquette, options, valeur = null, surChoix, facultatif = true }) {
  let courant = valeur;
  const idEt = idUnique('seg');
  const boutons = options.map((o) => h('button', {
    type: 'button',
    'aria-pressed': String(o === courant),
    onclick: () => { courant = courant === o ? null : o; maj(); surChoix(courant); },
  }, o));
  function maj() { boutons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i] === courant))); }
  return {
    element: h('div', { class: 'champ' },
      h('span', { class: 'etiquette', id: idEt }, etiquette, facultatif ? h('span', { class: 'facultatif' }, ' (facultatif)') : null),
      h('div', { class: 'segment', role: 'group', 'aria-labelledby': idEt }, boutons)),
    valeur: () => courant,
  };
}

/**
 * Menu déroulant d'une liste des réglages, avec « ＋ Ajouter… » en dernier choix.
 * surAjout() → promesse de la valeur ajoutée (ou null). libelle(v) : texte affiché pour une valeur
 * (« Hôpital A (Commune) ») ; la valeur enregistrée reste v.
 */
export function menuListe({ etiquette, valeurs, valeur = null, surChoix, surAjout, facultatif = true, aide, libelle = (v) => v }) {
  const id = idUnique('menu');
  const AJOUT = '\u0000ajout';
  const select = h('select', { id });
  function remplir(courante) {
    const liste = [...valeurs()];
    if (courante && !liste.includes(courante)) liste.unshift(courante);
    remplacer(select,
      h('option', { value: '' }, '— Choisir —'),
      liste.map((v) => h('option', { value: v, selected: v === courante }, libelle(v))),
      surAjout ? h('option', { value: AJOUT }, '＋ Ajouter à la liste…') : null);
    select.value = courante || '';
  }
  let courant = valeur;
  remplir(courant);
  select.addEventListener('change', async () => {
    if (select.value === AJOUT) {
      const ajoutee = await surAjout();
      if (ajoutee) courant = ajoutee;
      remplir(courant);
    } else {
      courant = select.value || null;
    }
    surChoix(courant);
  });
  return {
    element: h('div', { class: 'champ' },
      h('label', { for: id }, etiquette, facultatif ? h('span', { class: 'facultatif' }, ' (facultatif)') : null),
      select,
      aide ? h('p', { class: 'aide' }, aide) : null),
    valeur: () => courant,
    definir(v) { courant = v; remplir(v); },
    select,
  };
}
