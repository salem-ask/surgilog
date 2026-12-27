// Écran d'accueil : gros bouton « Nouvelle opération », chiffres clés, dernières opérations,
// points à corriger et rappel de sauvegarde.

import { etat, lireMeta, surChangement } from '../donnees/depot.js';
import { chiffresCles, pointsACorriger } from '../calculs/calculs.js';
import { aujourdhui, ecartJours, versFr } from '../calculs/dates.js';
import { h, remplacer, nombre, pluriel } from '../ui/dom.js';
import { message } from '../ui/composants.js';
import { resumeDuMois, texteSomme } from '../calculs/finances.js';
import { vueActuelle, operationsDepuisLignes, carteOperation, titre } from './commun.js';

/** Nombre de jours après lequel on rappelle de faire une sauvegarde. */
export const DELAI_RAPPEL_SAUVEGARDE = 7;

function tuile(valeur, libelle, detail) {
  return h('div', { class: 'tuile' },
    h('span', { class: 'tuile-valeur' }, nombre(valeur)),
    h('span', { class: 'tuile-libelle' }, libelle),
    detail ? h('span', { class: 'tuile-detail' }, detail) : null);
}

/** Ligne « Ce mois-ci : dépensé … · reçu … », seulement si des finances ont été notées. */
function ligneFinances(vue, jour) {
  const r = resumeDuMois(etat.finances, vue.stages, jour);
  if (!r.total) return null;
  return h('a', { class: 'ligne-finances', href: '#/finances' },
    h('span', { class: 'ligne-finances-titre' }, 'Finances ce mois-ci'),
    h('span', {}, `Dépensé : ${texteSomme(r.depense)} · Reçu : ${texteSomme(r.recu)}`),
    r.payePourMoi.n ? h('span', { class: 'discret' }, `Payé pour moi : ${texteSomme(r.payePourMoi)}`) : null);
}

function rappelSauvegarde(vue, jour) {
  if (!vue.lignes.length) return null;
  const derniere = lireMeta('sauvegarde');
  const le = derniere && derniere.le ? aujourdhui(new Date(derniere.le)) : null;
  const jours = le ? ecartJours(le, jour) : null;
  if (jours !== null && jours < DELAI_RAPPEL_SAUVEGARDE) return null;
  return message('alerte',
    le ? `Dernière sauvegarde le ${versFr(le)}, il y a ${pluriel(jours, 'jour')}.` : 'Tu n’as encore jamais fait de sauvegarde.',
    ['Une sauvegarde par semaine protège ton carnet si le téléphone est perdu ou réinitialisé.'],
    h('div', { class: 'boutons' }, h('a', { class: 'bouton', href: '#/reglages/sauvegarde' }, 'Sauvegarder maintenant')));
}

export function afficher(conteneur) {
  titre('');
  function rendre() {
    const jour = aujourdhui();
    const vue = vueActuelle();
    const c = chiffresCles(vue, jour);
    const points = pointsACorriger(vue, jour);
    const dernieres = operationsDepuisLignes(vue.lignes).slice(0, 5);

    const lignesPoints = [
      [points.resume.aCompleter, 'à compléter'],
      [points.resume.doublons, 'doublons possibles'],
      [points.resume.dateFuture, 'dates dans le futur'],
      [points.resume.gestes, 'gestes à compléter ou sans intervention'],
    ].filter(([n]) => n > 0);

    remplacer(conteneur,
      h('h1', { class: 'visuellement-cache' }, 'Accueil'),
      h('a', { class: 'bouton bouton-principal bouton-geant', href: '#/nouvelle' }, '＋ Nouvelle opération'),
      h('div', { class: 'titre-section' }, h('h2', {}, 'En chiffres')),
      h('div', { class: 'tuiles' },
        tuile(c.interventions, c.interventions > 1 ? 'interventions' : 'intervention', `dont ${nombre(c.realisees)} réalisée${c.realisees > 1 ? 's' : ''}`),
        tuile(c.operations, c.operations > 1 ? 'opérations' : 'opération'),
        tuile(c.ceMois, 'ce mois-ci', c.ceMois > 1 ? 'interventions' : 'intervention'),
        tuile(c.gestes, c.gestes > 1 ? 'gestes techniques' : 'geste technique')),
      ligneFinances(vue, jour),
      rappelSauvegarde(vue, jour),
      lignesPoints.length ? h('section', { class: 'carte', 'aria-labelledby': 'titre-points' },
        h('h2', { id: 'titre-points' }, 'Points à corriger'),
        h('ul', { class: 'points' }, lignesPoints.map(([n, texte]) => h('li', {}, h('span', {}, texte), h('span', { class: 'compteur' }, nombre(n))))),
        h('div', { class: 'boutons' }, h('a', { class: 'bouton', href: '#/corriger' }, 'Voir et corriger'))) : null,
      h('div', { class: 'titre-section' },
        h('h2', {}, 'Dernières opérations'),
        dernieres.length ? h('a', { href: '#/journal' }, 'Tout le journal') : null),
      h('section', { class: 'carte' }, dernieres.length
        ? h('ul', { class: 'liste-simple' }, dernieres.map((o) => h('li', {}, carteOperation(o, points.statuts))))
        : h('div', { class: 'vide' },
          h('p', {}, 'Aucune opération pour l’instant.'),
          h('p', {}, 'Touche « Nouvelle opération » après ta prochaine intervention, ou importe ton classeur SURGILOG depuis les Réglages.'),
          h('a', { class: 'bouton', href: '#/reglages/classeur' }, 'Importer mon classeur'))));
  }
  rendre();
  const desabonner = surChangement(rendre);
  return { detruire: desabonner };
}
