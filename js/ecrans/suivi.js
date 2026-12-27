// Suivi : la page qui mène à tout ce qui se consulte (inventaire, bilans et rapport PDF)
// et aux carnets qui se remplissent de temps en temps (compétences, stages, notes, fiches et finances).

import { inventaireFiltre } from '../calculs/calculs.js';
import { etatCompetences } from '../calculs/competences.js';
import { statutStage, nomStage, stagesDates } from '../calculs/stages.js';
import { aujourdhui } from '../calculs/dates.js';
import { normaliser } from '../calculs/texte.js';
import { resumeDuMois, texteSomme } from '../calculs/finances.js';
import { etat } from '../donnees/depot.js';
import { h, remplacer, nombre, pluriel } from '../ui/dom.js';
import { vueActuelle, titre } from './commun.js';

/** Tuile qui ouvre un écran. */
function tuile(href, intitule, description, chiffre) {
  return h('li', {}, h('a', { class: 'tuile-suivi', href },
    h('span', { class: 'tuile-suivi-titre' }, intitule),
    h('span', { class: 'tuile-suivi-texte' }, description),
    chiffre ? h('span', { class: 'tuile-suivi-chiffre' }, chiffre) : null));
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
  const aReviser = vue.notes.filter((n) => normaliser(n.statut || '') === normaliser('À réviser')).length;
  const fiches = vue.fiches.filter((f) => f.intervention);
  const avecFiche = new Set(fiches.map((f) => normaliser(f.intervention)));
  const argent = resumeDuMois(etat.finances, vue.stages, jour);
  const sansFiche = new Set(vue.lignes.filter((l) => l.nom && !avecFiche.has(normaliser(l.nom))).map((l) => normaliser(l.nom))).size;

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
      tuile('#/notes', 'Notes',
        'Ce que tu as appris, les questions à approfondir, les points à réviser.',
        notes ? `${pluriel(notes, 'note')}${aReviser ? ` · ${nombre(aReviser)} à réviser` : ''}` : 'Aucune note pour l’instant.'),
      tuile('#/fiches', 'Fiches d’interventions',
        'Ta bibliothèque de fiches techniques, une par intervention, en 14 rubriques.',
        [fiches.length ? pluriel(fiches.length, 'fiche') : 'Aucune fiche pour l’instant',
          sansFiche ? `${pluriel(sansFiche, 'intervention faite', 'interventions faites')} sans fiche` : null].filter(Boolean).join(' · ')),
      tuile('#/finances', 'Finances',
        'Ce que tu dépenses (transport, repas…), l’argent reçu, et ce qu’un encadreur paie pour toi. Reste sur ton téléphone.',
        argent.total ? `Ce mois-ci : dépensé ${texteSomme(argent.depense)} · reçu ${texteSomme(argent.recu)}` : 'Aucune ligne pour l’instant.')));
  return {};
}
