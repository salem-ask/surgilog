// Suivi : la page qui mène à tout ce qui se consulte (inventaire, bilans et rapport PDF)
// et aux carnets qui se remplissent de temps en temps (compétences, stages, puis notes et fiches).

import { inventaireFiltre } from '../calculs/calculs.js';
import { etatCompetences } from '../calculs/competences.js';
import { statutStage, nomStage, stagesDates } from '../calculs/stages.js';
import { aujourdhui } from '../calculs/dates.js';
import { h, remplacer, nombre, pluriel } from '../ui/dom.js';
import { vueActuelle, titre } from './commun.js';

/** Tuile qui ouvre un écran. */
function tuile(href, intitule, description, chiffre) {
  return h('li', {}, h('a', { class: 'tuile-suivi', href },
    h('span', { class: 'tuile-suivi-titre' }, intitule),
    h('span', { class: 'tuile-suivi-texte' }, description),
    chiffre ? h('span', { class: 'tuile-suivi-chiffre' }, chiffre) : null));
}

/** Tuile d'un écran qui n'existe pas encore : les données sont déjà gardées. */
function tuileBientot(intitule, description, version, deja) {
  return h('li', {}, h('div', { class: 'tuile-suivi tuile-bientot', 'aria-disabled': 'true' },
    h('span', { class: 'tuile-suivi-titre' }, intitule, ' ', h('span', { class: 'badge' }, 'Bientôt')),
    h('span', { class: 'tuile-suivi-texte' }, description),
    h('span', { class: 'tuile-suivi-chiffre' }, deja ? `Déjà dans l’app : ${deja}. Écran prévu en version ${version}.` : `Écran prévu en version ${version}.`)));
}

export function afficher(conteneur) {
  titre('Suivi');
  const vue = vueActuelle();
  const jour = aujourdhui();

  const inv = inventaireFiltre(vue, {});
  const differentes = inv.groupes.filter((g) => g.total > 0).length;
  const chiffreInventaire = inv.interventions
    ? [pluriel(differentes, 'intervention différente', 'interventions différentes'),
      inv.objectifs.total ? `objectifs atteints : ${nombre(inv.objectifs.atteints)} sur ${nombre(inv.objectifs.total)}` : null].filter(Boolean).join(' · ')
    : 'Aucune intervention pour l’instant.';

  const competences = etatCompetences(vue.listes.competences, vue.evaluations);
  const validees = competences.filter((c) => c.valideeLe).length;
  const evaluations = vue.evaluations.filter((e) => e.competence).length;
  const stagesEnCours = stagesDates(vue.stages).filter((st) => statutStage(st, jour) === 'En cours');
  const notes = vue.notes.length;
  const fiches = vue.fiches.filter((f) => f.intervention).length;

  remplacer(conteneur,
    h('h1', {}, 'Suivi'),
    h('p', { class: 'discret' }, 'Où tu en es, et tout ce qui se remplit de temps en temps.'),
    h('ul', { class: 'tuiles-suivi', 'aria-label': 'Écrans du suivi' },
      tuile('#/inventaire', 'Inventaire et objectifs',
        'Combien de fois tu as fait chaque intervention, à quel niveau, et où tu en es de tes objectifs.', chiffreInventaire),
      tuile('#/rapport', 'Bilans et rapport PDF',
        'Le bilan d’un mois, d’un trimestre, d’une année… à imprimer ou à enregistrer en PDF pour ton encadreur.', null),
      tuile('#/competences', 'Compétences',
        'Les évaluations de tes compétences et leur validation par un encadreur.',
        competences.length
          ? `${pluriel(validees, 'compétence validée', 'compétences validées')} sur ${nombre(competences.length)}${evaluations ? ` · ${pluriel(evaluations, 'évaluation')}` : ''}`
          : 'La liste des compétences est vide.'),
      tuile('#/stages', 'Stages',
        'Tes stages et leurs dates : chaque intervention est rattachée à son stage.',
        vue.stages.length
          ? `${pluriel(vue.stages.length, 'stage')}${stagesEnCours.length ? ` · en cours : ${nomStage(stagesEnCours[stagesEnCours.length - 1])}` : ''}`
          : 'Aucun stage pour l’instant.'),
      tuileBientot('Notes', 'Ce que tu as appris, les questions à approfondir, les points à réviser.', '1.3',
        notes ? pluriel(notes, 'note') : null),
      tuileBientot('Fiches d’interventions', 'Ta bibliothèque de fiches techniques, une par intervention.', '1.3',
        fiches ? pluriel(fiches, 'fiche') : null)));
  return {};
}
