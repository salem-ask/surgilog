// Réglages des listes : établissements, services, encadreurs, interventions, gestes…

import { etat, ecrire, surChangement } from '../donnees/depot.js';
import { LISTES, NOMS_LISTES, NIVEAUX_PARTICIPATION, NIVEAUX_COMPETENCE } from '../donnees/modele.js';
import {
  elementsDe, verifierValeur, compterUtilisations, preparerModification, preparerRetrait, preparerDeplacement,
} from '../donnees/listes.js';
import { correspond } from '../calculs/texte.js';
import { h, remplacer, idUnique, pluriel, nombre } from '../ui/dom.js';
import { formulaire, confirmer, toast } from '../ui/composants.js';
import { ajouterDansListe, valeursListe, titre, champCommune } from './commun.js';

/** Vue d'ensemble des listes. */
export const ecranListes = {
  afficher(conteneur) {
    titre('Listes');
    function rendre() {
      remplacer(conteneur,
        h('p', {}, h('a', { href: '#/reglages' }, '‹ Réglages')),
        h('h1', {}, 'Listes'),
        h('p', { class: 'discret' }, 'Ces listes remplissent les menus de la saisie. Ce sont celles de l’onglet « 09 Paramètres » du classeur.'),
        h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' }, NOMS_LISTES.map((nom) => {
          const n = elementsDe(etat, nom).length;
          return h('li', {}, h('a', { class: 'operation', href: `#/reglages/liste/${nom}` },
            h('span', { class: 'operation-titre' }, LISTES[nom].titre),
            h('div', { class: 'discret' }, n ? pluriel(n, 'élément') : 'Vide : à remplir')));
        }))),
        h('section', { class: 'carte' },
          h('h2', {}, 'Listes fixes'),
          h('p', {}, 'Les niveaux de participation et les niveaux de compétence ne se modifient pas : les calculs du classeur dépendent de leur ordre.'),
          h('details', { class: 'repli' }, h('summary', {}, 'Niveaux de participation'),
            h('div', { class: 'repli-contenu' }, h('ol', {}, NIVEAUX_PARTICIPATION.map((n) => h('li', {}, n))),
              h('p', { class: 'discret' }, 'Les trois derniers comptent comme « réalisées ».'))),
          h('details', { class: 'repli' }, h('summary', {}, 'Niveaux de compétence'),
            h('div', { class: 'repli-contenu' }, h('ol', {}, NIVEAUX_COMPETENCE.map((n) => h('li', {}, n))),
              h('p', { class: 'discret' }, 'Une compétence n’est validée qu’avec le dernier niveau, le nom de l’encadreur et la date.')))));
    }
    rendre();
    return { detruire: surChangement(rendre) };
  },
};

async function modifierElement(element) {
  const def = LISTES[element.liste];
  const champs = [{
    nom: 'valeur', etiquette: 'Nom', valeur: element.valeur, obligatoire: true,
    verifier: (v) => verifierValeur(etat, element.liste, v, element.id),
  }];
  if (def.avecSpecialite) {
    champs.push({ nom: 'specialite', etiquette: 'Spécialité', type: 'select', options: valeursListe('specialites'), valeur: element.specialite, obligatoire: false });
  }
  if (def.avecObjectif) {
    champs.push({
      nom: 'objectif', etiquette: 'Objectif (nombre à réaliser)', type: 'nombre', valeur: element.objectif ?? '',
      aide: 'Interventions à réaliser sous supervision ou en autonomie. Laisse vide s’il n’y en a pas.',
      verifier: (v) => (v !== '' && !(Number.isInteger(Number(v)) && Number(v) >= 0) ? 'L’objectif doit être un nombre entier (0 ou plus).' : null),
    });
  }
  if (def.avecCategorie) champs.push({ nom: 'categorie', etiquette: 'Catégorie', valeur: element.categorie ?? '' });
  if (def.avecCommune) champs.push(champCommune(element.commune));
  const n = compterUtilisations(etat, element.liste, element.valeur);
  const r = await formulaire(`Modifier « ${element.valeur} »`, champs, {
    intro: n ? `Utilisé dans ${pluriel(n, 'enregistrement')}. Si tu changes le nom, ils seront mis à jour aussi.` : null,
    autres: [{ libelle: 'Retirer de la liste', valeur: 'retirer', classe: 'bouton-danger' }],
  });
  if (!r) return;
  if (r._action === 'retirer') {
    const ok = await confirmer(`Retirer « ${element.valeur} » ?`, [
      'Il n’apparaîtra plus dans les menus.',
      n ? `Les ${pluriel(n, 'enregistrement')} qui l’utilisent gardent ce nom.` : 'Il n’est utilisé nulle part.',
    ], { ok: 'Retirer', danger: true });
    if (!ok) return;
    await ecrire(preparerRetrait(element));
    toast(`« ${element.valeur} » a été retiré de la liste.`);
    return;
  }
  const champsModifies = { valeur: r.valeur };
  if (def.avecSpecialite) champsModifies.specialite = r.specialite || null;
  if (def.avecObjectif) champsModifies.objectif = r.objectif === '' ? null : Number(r.objectif);
  if (def.avecCategorie) champsModifies.categorie = r.categorie || null;
  if (def.avecCommune) champsModifies.commune = r.commune || null;
  const modifs = preparerModification(etat, element, champsModifies);
  await ecrire(modifs);
  const autres = Object.entries(modifs).filter(([t]) => t !== 'listes').reduce((s, [, l]) => s + l.length, 0)
    + modifs.listes.length - 1;
  toast(autres ? `Modifié, et mis à jour dans ${pluriel(autres, 'enregistrement')}.` : 'Modifié.');
}

/** Une liste en détail. */
export const ecranListe = {
  afficher(conteneur, { params }) {
    const nom = params[0];
    const def = LISTES[nom];
    if (!def) { location.replace('#/reglages/listes'); return {}; }
    titre(def.titre);
    let filtre = '';
    const idRecherche = idUnique('rl');
    const recherche = h('input', { type: 'search', id: idRecherche, autocomplete: 'off', placeholder: 'Filtrer la liste…' });
    const zone = h('div');
    recherche.addEventListener('input', () => { filtre = recherche.value; rendreListe(); });

    function rendreListe() {
      const elements = elementsDe(etat, nom);
      const visibles = filtre ? elements.filter((e) => correspond(`${e.valeur} ${e.specialite || ''} ${e.categorie || ''} ${e.commune || ''}`, filtre)) : elements;
      remplacer(zone,
        h('p', { class: 'discret' }, `${pluriel(elements.length, 'élément')} sur ${nombre(def.capacite)} possibles.`),
        visibles.length ? h('section', { class: 'carte' }, h('ul', { class: 'liste-simple liste-reglages' }, visibles.map((e) => {
          const i = elements.indexOf(e);
          const details = [def.avecCommune ? (e.commune || 'Commune non notée') : null, e.specialite, e.categorie,
            e.objectif ? `objectif ${e.objectif}` : null].filter(Boolean).join(' · ');
          return h('li', { class: 'element-liste' },
            h('div', { class: 'element-liste-texte' }, h('span', {}, e.valeur), details ? h('span', { class: 'discret' }, details) : null),
            filtre ? null : h('button', { type: 'button', class: 'bouton-icone', disabled: i === 0, 'aria-label': `Monter ${e.valeur}`, onclick: () => ecrire(preparerDeplacement(etat, e, -1)) }, '▲'),
            filtre ? null : h('button', { type: 'button', class: 'bouton-icone', disabled: i === elements.length - 1, 'aria-label': `Descendre ${e.valeur}`, onclick: () => ecrire(preparerDeplacement(etat, e, 1)) }, '▼'),
            h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Modifier ${e.valeur}`, onclick: () => modifierElement(e) }, '✎'));
        }))) : h('div', { class: 'carte vide' }, filtre ? 'Aucun élément ne correspond.' : 'Cette liste est vide.'));
    }

    rendreListe();
    remplacer(conteneur,
      h('p', {}, h('a', { href: '#/reglages/listes' }, '‹ Listes')),
      h('h1', {}, def.titre),
      def.avecCommune ? h('p', { class: 'discret' }, 'Appuie sur ✎ pour noter la commune de chaque hôpital : elle s’affiche à côté de son nom et dans les bilans (par commune).') : null,
      h('button', { type: 'button', class: 'bouton bouton-principal bouton-plein', onclick: () => ajouterDansListe(nom) }, '＋ Ajouter'),
      h('div', { class: 'champ champ-filtre' }, h('label', { for: idRecherche, class: 'visuellement-cache' }, 'Filtrer la liste'), recherche),
      zone);
    return { detruire: surChangement(rendreListe) };
  },
};
