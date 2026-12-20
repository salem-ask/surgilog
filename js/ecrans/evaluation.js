// Saisie d'une évaluation de compétence (#/evaluation, #/evaluation?competence=…, #/evaluation/<id>).
// Comme une ligne de « 05 Compétences » : compétence, niveau, date, encadreur, commentaires.

import { etat, ecrire, metaCompteurs } from '../donnees/depot.js';
import { NIVEAUX_COMPETENCE, RAPPEL_CONFIDENTIALITE, formaterNumero } from '../donnees/modele.js';
import {
  normaliserEvaluation, verifierEvaluation, preparerEvaluation, preparerSuppressionSimple, brouillonDepuisEvaluation,
} from '../donnees/carnets.js';
import { statutEvaluation, etatCompetences, evaluationsActives, STATUTS_EVALUATION } from '../calculs/competences.js';
import { aujourdhui, ajouterJours, versFr } from '../calculs/dates.js';
import { h, remplacer, idUnique } from '../ui/dom.js';
import { champRecherche, boutonsNiveaux, menuListe, confirmer, toast, message } from '../ui/composants.js';
import { valeursListe, vueActuelle, ajouterDansListe, titre } from './commun.js';
import { lienCompetence } from './competences.js';

/** Compétences évaluées le plus récemment (sans doublon), la plus récente d'abord. */
function competencesRecentes() {
  const vus = new Set();
  const res = [];
  for (const ev of evaluationsActives(vueActuelle().evaluations).reverse()) {
    if (ev.competence && !vus.has(ev.competence)) { vus.add(ev.competence); res.push(ev.competence); }
    if (res.length >= 10) break;
  }
  return res;
}

/** Ce que deviendra l'évaluation une fois enregistrée, en clair. */
function explicationStatut(b) {
  const statut = statutEvaluation({ ...b, date: b.date || null });
  switch (statut) {
    case STATUTS_EVALUATION.validee: return ['succes', `La compétence sera validée par ${b.encadreur}.`];
    case STATUTS_EVALUATION.incomplete: return ['alerte', 'Pour valider, choisis l’encadreur qui valide la compétence.'];
    case STATUTS_EVALUATION.encadreur: return ['info', `Évaluation par l’encadreur (${b.encadreur}).`];
    case STATUTS_EVALUATION.auto: return ['info', 'Auto-évaluation (sans encadreur).'];
    default: return null;
  }
}

export function afficher(conteneur, { params, requete }) {
  const id = params[0] || null;
  const enModification = Boolean(id);
  let brouillon;
  if (enModification) {
    brouillon = brouillonDepuisEvaluation(id, etat);
    if (!brouillon) {
      titre('Évaluation introuvable');
      remplacer(conteneur, h('div', { class: 'carte' },
        h('h1', {}, 'Évaluation introuvable'),
        h('p', {}, 'Elle a peut-être été supprimée.'),
        h('a', { class: 'bouton', href: '#/competences' }, 'Retour aux compétences')));
      return {};
    }
  } else {
    brouillon = {
      id: null, competence: (requete && requete.get('competence')) || null, niveau: null,
      date: aujourdhui(), encadreur: null, commentaires: null,
    };
  }
  // Où revenir : la page de la compétence si on en vient, sinon la liste.
  const retour = brouillon.competence ? lienCompetence(brouillon.competence) : '#/competences';

  titre(enModification ? 'Modifier l’évaluation' : 'Nouvelle évaluation');
  document.body.classList.add('mode-saisie');
  let modifie = false;
  const zoneMessages = h('div', { tabindex: '-1' });
  const zoneStatut = h('div', { 'aria-live': 'polite' });

  function changement() {
    modifie = true;
    majStatut();
  }

  function majStatut() {
    const e = explicationStatut(normaliserEvaluation(brouillon));
    remplacer(zoneStatut, e ? h('p', { class: `message message-${e[0]}` }, e[1]) : null);
  }

  const etatDe = (nom) => etatCompetences(vueActuelle().listes.competences, vueActuelle().evaluations).find((c) => c.competence === nom);
  const competence = champRecherche({
    etiquette: 'Compétence',
    elements: () => vueActuelle().listes.competences.map((e) => ({ valeur: e.valeur, sousTexte: e.categorie })),
    recents: competencesRecentes,
    valeur: brouillon.competence,
    sousTexte: (v) => {
      const c = etatDe(v);
      return c ? `Niveau actuel : ${c.niveau}` : null;
    },
    surChoix: (v) => { brouillon.competence = v; changement(); },
    surAjout: (texte) => ajouterDansListe('competences', texte),
  });

  const niveaux = boutonsNiveaux({
    etiquette: 'Niveau',
    niveaux: NIVEAUX_COMPETENCE,
    valeur: brouillon.niveau,
    surChoix: (v) => { brouillon.niveau = v; changement(); },
  });

  const champDate = h('input', {
    type: 'date', id: idUnique('date'), value: brouillon.date || '', max: '2999-12-31', required: true,
    oninput: () => { brouillon.date = champDate.value || null; majRaccourcis(); changement(); },
  });
  const raccourcis = [
    ['Aujourd’hui', () => aujourdhui()],
    ['Hier', () => ajouterJours(aujourdhui(), -1)],
  ].map(([libelle, valeur]) => h('button', {
    type: 'button', class: 'puce',
    onclick: () => { champDate.value = valeur(); brouillon.date = champDate.value; majRaccourcis(); changement(); },
  }, libelle));
  function majRaccourcis() {
    raccourcis[0].setAttribute('aria-pressed', String(brouillon.date === aujourdhui()));
    raccourcis[1].setAttribute('aria-pressed', String(brouillon.date === ajouterJours(aujourdhui(), -1)));
  }
  majRaccourcis();

  const encadreur = menuListe({
    etiquette: 'Encadreur',
    valeurs: () => valeursListe('encadreurs'),
    valeur: brouillon.encadreur,
    surChoix: (v) => { brouillon.encadreur = v; changement(); },
    surAjout: () => ajouterDansListe('encadreurs'),
    aide: 'Laisse vide pour une auto-évaluation. Pour valider la compétence, choisis l’encadreur qui la valide.',
  });

  const idCom = idUnique('com');
  const commentaires = h('textarea', { id: idCom, rows: 3, oninput: () => { brouillon.commentaires = commentaires.value; changement(); } });
  commentaires.value = brouillon.commentaires || '';

  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton bouton-principal', onclick: enregistrer }, 'Enregistrer');

  async function enregistrer() {
    const b = normaliserEvaluation(brouillon);
    const { erreurs, avertissements } = verifierEvaluation(b, etat, aujourdhui());
    if (erreurs.length) {
      remplacer(zoneMessages, message('erreur', 'Il manque des informations :', erreurs));
      zoneMessages.scrollIntoView({ block: 'start' });
      zoneMessages.focus();
      return;
    }
    remplacer(zoneMessages);
    if (avertissements.length && !(await confirmer('Vérifie avant d’enregistrer', avertissements, { ok: 'Enregistrer quand même' }))) return;
    boutonEnregistrer.disabled = true;
    try {
      const res = preparerEvaluation(b, etat);
      await ecrire({ evaluations: res.evaluations, meta: enModification ? [] : [metaCompteurs(res.compteurs)] });
      modifie = false;
      toast(enModification ? 'Évaluation enregistrée.' : `Évaluation enregistrée (${formaterNumero('EVA', res.evaluation.numero)}).`);
      location.hash = lienCompetence(b.competence);
    } catch (e) {
      console.error(e);
      remplacer(zoneMessages, message('erreur', "L'enregistrement a échoué.", [String(e.message || e), "Rien n'a été modifié. Réessaie."]));
      zoneMessages.focus();
    } finally {
      boutonEnregistrer.disabled = false;
    }
  }

  async function supprimer() {
    const ok = await confirmer('Supprimer cette évaluation ?', [
      `L’évaluation ${formaterNumero('EVA', brouillon.numero)}${brouillon.date ? ` du ${versFr(brouillon.date)}` : ''} sera supprimée.`,
      'Le niveau actuel de la compétence sera recalculé. Le numéro ne sera jamais réutilisé.',
    ], { ok: 'Supprimer', danger: true });
    if (!ok) return;
    await ecrire({ evaluations: preparerSuppressionSimple('evaluations', brouillon.id, etat) });
    modifie = false;
    toast('Évaluation supprimée.');
    location.hash = retour;
  }

  async function annuler() {
    if (modifie && !(await confirmer(
      enModification ? 'Abandonner les modifications ?' : 'Abandonner cette évaluation ?',
      'Ce que tu as saisi ne sera pas enregistré.',
      { ok: 'Abandonner', annuler: 'Continuer la saisie', danger: true },
    ))) return;
    modifie = false;
    location.hash = retour;
  }

  majStatut();
  remplacer(conteneur,
    h('h1', {}, enModification ? 'Modifier l’évaluation' : 'Nouvelle évaluation',
      brouillon.numero ? h('span', { class: 'facultatif' }, ` · ${formaterNumero('EVA', brouillon.numero)}`) : null),
    zoneMessages,
    h('section', { class: 'carte', 'aria-label': 'L’évaluation' },
      competence.element,
      niveaux.element,
      h('div', { class: 'champ' },
        h('label', { for: champDate.id }, 'Date de l’évaluation'),
        champDate,
        h('div', { class: 'raccourcis' }, raccourcis)),
      encadreur.element,
      zoneStatut,
      h('div', { class: 'champ' },
        h('label', { for: idCom }, 'Commentaires', h('span', { class: 'facultatif' }, ' (facultatif)')),
        commentaires,
        h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE))),
    enModification ? h('div', { class: 'boutons' },
      h('button', { type: 'button', class: 'bouton bouton-danger', onclick: supprimer }, 'Supprimer cette évaluation')) : null,
    h('div', { class: 'barre-actions' },
      h('button', { type: 'button', class: 'bouton', onclick: annuler }, 'Annuler'),
      boutonEnregistrer));

  return {
    nonEnregistre: () => modifie,
    quitter() {
      if (!modifie) return true;
      return confirmer('Abandonner cette saisie ?', 'Ce que tu as saisi ne sera pas enregistré.', { ok: 'Abandonner', danger: true });
    },
    detruire() { document.body.classList.remove('mode-saisie'); },
  };
}
