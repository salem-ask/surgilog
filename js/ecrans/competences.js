// Compétences (comme « 05 Compétences ») : niveau actuel de chaque compétence, validations,
// évaluations à compléter, puis la page d'une compétence avec l'historique de ses évaluations.
// La saisie d'une évaluation est dans evaluation.js.

import { surChangement } from '../donnees/depot.js';
import { NIVEAUX_COMPETENCE, formaterNumero } from '../donnees/modele.js';
import {
  etatCompetences, progressionCompetences, statutEvaluation, evaluationsActives, STATUTS_EVALUATION,
} from '../calculs/competences.js';
import { versFr } from '../calculs/dates.js';
import { correspond } from '../calculs/texte.js';
import { h, s, remplacer, idUnique, nombre, pluriel } from '../ui/dom.js';
import { vueActuelle, titre, badgeCompetence } from './commun.js';
import { COULEURS_NIVEAUX } from './rapport.js';

const AFFICHAGES = [
  ['toutes', 'Toutes'],
  ['a-valider', 'Non validées'],
  ['validees', 'Validées'],
  ['abordees', 'Abordées'],
  ['non-abordees', 'Non abordées'],
];

// Gardés tant que l'app est ouverte : on les retrouve en revenant d'une compétence.
let recherche = '';
let affichage = 'toutes';

/** Adresse de la page d'une compétence. */
export function lienCompetence(nom) {
  return `#/competence?${new URLSearchParams({ nom })}`;
}

/** Texte court de ce que dit une évaluation : « Validée par … », « Auto-évaluation »… */
function texteStatut(ev) {
  const statut = statutEvaluation(ev);
  if (statut === STATUTS_EVALUATION.validee) return `Validée par ${ev.encadreur}`;
  if (statut === STATUTS_EVALUATION.encadreur) return `Évaluée par ${ev.encadreur}`;
  return statut;
}

const aCorriger = (ev) => [STATUTS_EVALUATION.aCompleter, STATUTS_EVALUATION.incomplete].includes(statutEvaluation(ev));

/** Ce qu'il faut faire pour qu'une évaluation compte. */
function conseil(ev) {
  return statutEvaluation(ev) === STATUTS_EVALUATION.incomplete
    ? 'Ajoute l’encadreur qui a validé : sans lui, la validation ne compte pas.'
    : 'Il manque la compétence, le niveau ou la date.';
}

function ligneEvaluationACorriger(ev) {
  return h('li', {}, h('a', { class: 'ligne-lien', href: `#/evaluation/${ev.id}` },
    h('div', { class: 'ligne-lien-entete' },
      h('span', { class: 'ligne-lien-titre' }, ev.competence || 'Compétence à choisir'),
      h('span', { class: 'badge badge-alerte' }, statutEvaluation(ev))),
    h('div', { class: 'discret' }, [formaterNumero('EVA', ev.numero), ev.date ? versFr(ev.date) : 'date à compléter', ev.niveau].filter(Boolean).join(' · ')),
    h('div', { class: 'aide' }, conseil(ev))));
}

/** Barre empilée : combien de compétences à chaque niveau actuel. */
function barreProgression(progression) {
  const total = progression.reduce((t, p) => t + p.competences, 0);
  if (!total) return null;
  let x = 0;
  const contour = { stroke: '#5E9384', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' };
  const morceaux = [];
  progression.forEach((p, i) => {
    if (!p.competences) return;
    const l = (p.competences / total) * 100;
    morceaux.push(s('rect', { x, y: 0, width: l, height: 10, fill: COULEURS_NIVEAUX[i], ...contour }));
    x += l;
  });
  return s('svg', { class: 'barre-niveaux barre-competences', viewBox: '0 0 100 10', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, morceaux);
}

function ligneCompetence(c) {
  let detail;
  if (c.valideeLe && c.derniere === c.valideeLe) detail = null;
  else if (c.derniere) detail = `Dernière évaluation le ${versFr(c.derniere)} · ${c.evaluePar}`;
  else if (c.evaluations.length) detail = 'Évaluation à compléter';
  else detail = 'Pas encore évaluée';
  return h('li', {}, h('a', { class: 'ligne-lien', href: lienCompetence(c.competence) },
    h('div', { class: 'ligne-lien-entete' },
      h('span', { class: 'ligne-lien-titre' }, c.competence),
      badgeCompetence(c.niveau, Boolean(c.valideeLe))),
    c.valideeLe ? h('div', { class: 'mention-validee' }, `Validée le ${versFr(c.valideeLe)}${c.derniere === c.valideeLe ? ` · ${c.evaluePar}` : ''}`) : null,
    detail ? h('div', { class: 'discret' }, detail) : null));
}

function garder(c) {
  if (recherche && !correspond(`${c.competence} ${c.categorie}`, recherche)) return false;
  if (affichage === 'a-valider') return !c.valideeLe;
  if (affichage === 'validees') return Boolean(c.valideeLe);
  if (affichage === 'abordees') return c.niveau !== NIVEAUX_COMPETENCE[0];
  if (affichage === 'non-abordees') return c.niveau === NIVEAUX_COMPETENCE[0];
  return true;
}

/** Liste des compétences, regroupées par catégorie (dans l'ordre de la liste). */
function blocsCompetences(etats) {
  const avecCategories = etats.some((c) => c.categorie);
  const groupes = new Map();
  for (const c of etats) {
    const nom = c.horsListe ? 'Plus dans la liste des compétences' : (c.categorie || (avecCategories ? 'Autres compétences' : ''));
    if (!groupes.has(nom)) groupes.set(nom, []);
    groupes.get(nom).push(c);
  }
  const blocs = [];
  for (const [nom, liste] of groupes) {
    if (nom) blocs.push(h('h2', { class: 'titre-mois' }, nom));
    blocs.push(h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' }, liste.map(ligneCompetence))));
  }
  return blocs;
}

/** Écran « Compétences » (#/competences). */
export const ecranCompetences = {
  afficher(conteneur) {
    titre('Compétences');
    const zoneResultats = h('div', { 'aria-live': 'polite' });
    const zoneHaut = h('div');
    const idRecherche = idUnique('recherche');
    const champRecherche = h('input', {
      type: 'search', id: idRecherche, value: recherche, autocomplete: 'off', enterKeyHint: 'search', placeholder: 'Nom ou catégorie',
    });
    let minuteur = null;
    champRecherche.addEventListener('input', () => {
      clearTimeout(minuteur);
      minuteur = setTimeout(() => { recherche = champRecherche.value; rendreResultats(); }, 200);
    });
    const idAffichage = idUnique('affichage');
    const menuAffichage = h('select', { id: idAffichage },
      AFFICHAGES.map(([v, l]) => h('option', { value: v, selected: v === affichage }, l)));
    menuAffichage.addEventListener('change', () => { affichage = menuAffichage.value; rendreResultats(); });

    function rendreHaut() {
      const vue = vueActuelle();
      const etats = etatCompetences(vue.listes.competences, vue.evaluations);
      const validees = etats.filter((c) => c.valideeLe).length;
      const abordees = etats.filter((c) => c.niveau !== NIVEAUX_COMPETENCE[0]).length;
      const evaluations = evaluationsActives(vue.evaluations);
      const progression = progressionCompetences(etats);
      const corriger = evaluations.filter(aCorriger);
      remplacer(zoneHaut,
        h('div', { class: 'tuiles tuiles-inventaire' },
          h('div', { class: 'tuile' }, h('span', { class: 'tuile-valeur' }, `${nombre(validees)}/${nombre(etats.length)}`),
            h('span', { class: 'tuile-libelle' }, validees > 1 ? 'validées' : 'validée')),
          h('div', { class: 'tuile' }, h('span', { class: 'tuile-valeur' }, nombre(abordees)),
            h('span', { class: 'tuile-libelle' }, abordees > 1 ? 'abordées' : 'abordée')),
          h('div', { class: 'tuile' }, h('span', { class: 'tuile-valeur' }, nombre(evaluations.length)),
            h('span', { class: 'tuile-libelle' }, evaluations.length > 1 ? 'évaluations' : 'évaluation'))),
        etats.length ? h('section', { class: 'carte' },
          h('h2', {}, 'Niveau actuel de tes compétences'),
          barreProgression(progression),
          h('ul', { class: 'legende-competences' }, progression.map((p, i) => h('li', {},
            h('span', { class: 'pastille', dataset: { n: String(i + 1) } }),
            h('span', {}, p.niveau),
            h('strong', {}, nombre(p.competences)))))) : null,
        corriger.length ? h('section', { class: 'carte carte-alerte', 'aria-label': 'Évaluations à compléter' },
          h('h2', {}, `À compléter (${nombre(corriger.length)})`),
          h('ul', { class: 'liste-simple' }, corriger.map(ligneEvaluationACorriger))) : null);
    }

    function rendreResultats() {
      const vue = vueActuelle();
      const etats = etatCompetences(vue.listes.competences, vue.evaluations);
      const gardees = etats.filter(garder);
      if (!etats.length) {
        remplacer(zoneResultats, h('div', { class: 'carte vide' },
          h('p', {}, 'La liste des compétences est vide.'),
          h('a', { class: 'bouton', href: '#/reglages/liste/competences' }, 'Remplir la liste des compétences')));
        return;
      }
      remplacer(zoneResultats,
        h('p', { class: 'discret' }, gardees.length === etats.length
          ? pluriel(etats.length, 'compétence')
          : `${nombre(gardees.length)} sur ${pluriel(etats.length, 'compétence')}`),
        gardees.length ? blocsCompetences(gardees) : h('div', { class: 'carte vide' }, h('p', {}, 'Aucune compétence ne correspond.')));
    }

    function rendre() { rendreHaut(); rendreResultats(); }
    rendre();
    remplacer(conteneur,
      h('p', {}, h('a', { href: '#/suivi' }, '‹ Suivi')),
      h('h1', {}, 'Compétences'),
      h('p', { class: 'discret' }, 'Le niveau actuel d’une compétence est celui de sa dernière évaluation. Elle est validée quand un encadreur la valide (dernier niveau, avec son nom).'),
      h('a', { class: 'bouton bouton-principal bouton-geant bouton-haut', href: '#/evaluation' }, '＋ Nouvelle évaluation'),
      zoneHaut,
      h('div', { class: 'ligne-champs filtres-competences' },
        h('div', { class: 'champ' }, h('label', { for: idRecherche }, 'Rechercher'), champRecherche),
        h('div', { class: 'champ' }, h('label', { for: idAffichage }, 'Afficher'), menuAffichage)),
      zoneResultats);
    const desabonner = surChangement(rendre);
    return { detruire: () => { desabonner(); clearTimeout(minuteur); } };
  },
};

function ligneHistorique(ev) {
  const statut = statutEvaluation(ev);
  const alerte = aCorriger(ev);
  return h('li', {}, h('a', { class: 'ligne-lien', href: `#/evaluation/${ev.id}`, 'aria-label': `Modifier l’évaluation ${formaterNumero('EVA', ev.numero)}` },
    h('div', { class: 'ligne-lien-entete' },
      h('span', { class: 'ligne-lien-titre' }, ev.date ? versFr(ev.date) : 'Date à compléter'),
      h('span', { class: 'discret' }, formaterNumero('EVA', ev.numero))),
    h('div', { class: 'puces' }, badgeCompetence(ev.niveau, statut === STATUTS_EVALUATION.validee),
      alerte ? h('span', { class: 'badge badge-alerte' }, statut) : null),
    h('div', { class: statut === STATUTS_EVALUATION.validee ? 'mention-validee' : 'discret' }, alerte ? conseil(ev) : texteStatut(ev)),
    ev.commentaires ? h('p', { class: 'apercu' }, ev.commentaires) : null));
}

/** Page d'une compétence (#/competence?nom=…) : niveau actuel et historique de ses évaluations. */
export const ecranCompetence = {
  afficher(conteneur, { requete }) {
    const nom = requete ? requete.get('nom') : null;
    function rendre() {
      const vue = vueActuelle();
      const c = nom ? etatCompetences(vue.listes.competences, vue.evaluations).find((x) => x.competence === nom) : null;
      if (!c) {
        titre('Compétence introuvable');
        remplacer(conteneur, h('div', { class: 'carte' },
          h('h1', {}, 'Compétence introuvable'),
          h('p', {}, 'Elle a peut-être été renommée ou retirée de la liste.'),
          h('a', { class: 'bouton', href: '#/competences' }, 'Retour aux compétences')));
        return;
      }
      titre(c.competence);
      const historique = [...c.evaluations].reverse();
      remplacer(conteneur,
        h('p', {}, h('a', { href: '#/competences' }, '‹ Compétences')),
        h('h1', {}, c.competence),
        c.categorie ? h('p', { class: 'discret' }, c.categorie) : null,
        c.horsListe ? h('div', { class: 'message message-info' },
          h('p', {}, 'Cette compétence n’est plus dans la liste des compétences (Réglages → Listes). Ses évaluations sont gardées.')) : null,
        h('section', { class: 'carte' },
          h('span', { class: 'etiquette' }, 'Niveau actuel'),
          h('div', { class: 'puces' }, badgeCompetence(c.niveau, Boolean(c.valideeLe))),
          c.valideeLe ? h('p', { class: 'mention-validee' }, `Validée le ${versFr(c.valideeLe)}`) : null,
          h('p', { class: 'discret' }, c.derniere
            ? `Dernière évaluation complète le ${versFr(c.derniere)} · ${c.evaluePar}`
            : 'Pas encore d’évaluation complète.')),
        h('a', { class: 'bouton bouton-principal bouton-plein', href: `#/evaluation?${new URLSearchParams({ competence: c.competence })}` }, '＋ Évaluer cette compétence'),
        h('h2', { class: 'titre-mois' }, historique.length ? `Évaluations (${nombre(historique.length)})` : 'Évaluations'),
        historique.length
          ? h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' }, historique.map(ligneHistorique)))
          : h('div', { class: 'carte vide' }, h('p', {}, 'Aucune évaluation pour l’instant.')));
    }
    rendre();
    return { detruire: surChangement(rendre) };
  },
};
